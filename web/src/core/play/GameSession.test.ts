// Port of Tests/ChessCoreTests/GameSessionTests.swift.
import { describe, expect, test } from 'vitest'
import type { Verdict } from '../analysis/Classifier'
import { PieceTracker } from '../display/PieceTracker'
import { cacheKey, type AnalysisRequest, type AnalysisResult } from '../engine/EngineTypes'
import type { GameSnapshot, PlayMode } from '../persistence/GameSnapshot'
import { Rules, START_FEN, type Color } from '../rules/Rules'
import { FakeEngine } from '../testing/FakeEngine'
import { Bot } from './Bots'
import { GameSession, type GamePhase } from './GameSession'
import { thinkTimeMs } from './Levels'
import { PlayerProfile } from './PlayerProfile'
import { ImmediateClock, ManualClock, type SessionClock } from './SessionClock'

const startFen = START_FEN
const pip = Bot.all[0] // Elo 600: thinkTimeMs(600, 0.5) == 450

function result(best: string, cp: number): AnalysisResult {
  return { bestMove: best, lines: [{ multipv: 1, depth: 16, score: { cp }, pv: best === '' ? [] : [best] }] }
}

function gradeRequest(moves: string[], fen: string = startFen): AnalysisRequest {
  return { startFen: fen, moves, depth: 16, multiPV: 2 }
}

function makeSession(
  engine: FakeEngine,
  o: { mode?: PlayMode; userColor?: Color; startFen?: string; clock?: SessionClock } = {},
): GameSession {
  return new GameSession({
    bot: pip,
    userColor: o.userColor ?? 'w',
    mode: o.mode ?? 'silent',
    engine,
    startFen: o.startFen ?? startFen,
    clock: o.clock ?? new ImmediateClock(),
    jitter: () => 0.5,
  })
}

const turn = () => new Promise<void>((r) => setImmediate(r))

/** Yields until `condition` holds or a wall-clock deadline passes. */
async function eventually(condition: () => boolean): Promise<boolean> {
  const deadline = Date.now() + 3000
  while (!condition()) {
    if (Date.now() >= deadline) return false
    await turn()
  }
  return true
}

/** Lets queued session and engine work run before a negative assertion. */
async function settle(): Promise<void> {
  for (let i = 0; i < 50; i++) await turn()
}

const is = (phase: GamePhase, kind: GamePhase['kind']) => phase.kind === kind
const sortedKeys = (m: ReadonlyMap<number, unknown>) => [...m.keys()].sort((a, b) => a - b)
const keySet = (rs: AnalysisRequest[]) => new Set(rs.map(cacheKey))
const mateOver: GamePhase = { kind: 'over', result: '1-0', reason: { kind: 'checkmate', winner: 'w' } }

describe('GameSessionTests', () => {
  // MARK: - Grading queue

  test('fastMovesAreGradedInOrderWithOwnHistory', async () => {
    const history = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5']
    const engine = new FakeEngine({ botMoves: ['e7e5', 'b8c6', 'g8f6', 'f8c5'] })
    engine.analysisGate.close()
    const session = makeSession(engine, { mode: 'silent' })
    session.start()

    for (let i = 0; i < history.length; i += 2) {
      expect(session.userMove(history[i])).toBe(true)
      expect(await eventually(() => is(session.phase, 'userTurn') && session.moves.length === i + 2)).toBe(true)
    }
    expect(session.moves).toEqual(history)
    // The engine is held on the first grade; the queue must not fire the others concurrently.
    // Besides it, only the prefetches of each next grade's "before" (one per bot move) ran.
    const prefetches = [2, 4, 6, 8].map((n) => gradeRequest(history.slice(0, n)))
    expect(await eventually(() => engine.requests.length === 5)).toBe(true)
    expect(keySet(engine.requests)).toEqual(keySet([gradeRequest([]), ...prefetches]))
    expect(session.verdicts.size).toBe(0)

    engine.analysisGate.open()
    expect(await eventually(() => session.verdicts.size === 4)).toBe(true)

    expect(sortedKeys(session.verdicts)).toEqual([1, 3, 5, 7])
    const expected = [1, 3, 5, 7].flatMap((ply) => [gradeRequest(history.slice(0, ply - 1)), gradeRequest(history.slice(0, ply))])
    expect(engine.requests.slice(5)).toEqual(expected.slice(1))
    for (const ply of [1, 3, 5, 7]) {
      const v = session.verdicts.get(ply)
      expect(v?.uci).toBe(history[ply - 1])
      expect(v?.facts.fenBefore).toBe(Rules.fen(startFen, history.slice(0, ply - 1)))
      expect(v?.facts.fenAfter).toBe(Rules.fen(startFen, history.slice(0, ply)))
    }
  })

  // MARK: - Take back

  test.each([true, false])('takeBackDiscardsInFlightGrade (engineHonorsCancellation: %s)', async (honors) => {
    const engine = new FakeEngine({ botMoves: ['d7d5'], honorsCancellation: honors })
    engine.analysisGate.close()
    const session = makeSession(engine, { mode: 'training' })
    session.start()

    expect(session.userMove('e2e4')).toBe(true)
    expect(session.phase).toEqual({ kind: 'grading' })
    expect(await eventually(() => engine.analysisGate.waiterCount === 1)).toBe(true)

    session.takeBack()
    expect(session.fen).toBe(startFen)
    expect(session.moves).toEqual([])
    expect(session.sans).toEqual([])
    expect(session.phase).toEqual({ kind: 'userTurn' })

    engine.analysisGate.open()
    await settle()
    expect(session.verdicts.size).toBe(0)
    expect(session.fen).toBe(startFen)
    expect(session.phase).toEqual({ kind: 'userTurn' })
    expect(engine.opponentCalls).toEqual([])

    // The queue is not wedged by the discarded job: a new move is graded under the new history.
    expect(session.userMove('d2d4')).toBe(true)
    expect(await eventually(() => session.moves.length === 2 && is(session.phase, 'userTurn'))).toBe(true)
    expect(sortedKeys(session.verdicts)).toEqual([1])
    expect(session.verdicts.get(1)?.uci).toBe('d2d4')
    expect(engine.opponentCalls.map((c) => c.moves)).toEqual([['d2d4']])
  })

  test('takeBackRemovesBotReplyAndItsVerdicts', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5', 'b8c6'] })
    const session = makeSession(engine, { mode: 'silent' })
    session.start()
    expect(session.userMove('e2e4')).toBe(true)
    expect(await eventually(() => is(session.phase, 'userTurn') && session.moves.length === 2)).toBe(true)
    expect(session.userMove('g1f3')).toBe(true)
    expect(await eventually(() => session.moves.length === 4 && session.verdicts.size === 2)).toBe(true)

    session.takeBack()
    expect(session.moves).toEqual(['e2e4', 'e7e5'])
    expect(session.sans).toEqual(['e4', 'e5'])
    expect(session.fen).toBe(Rules.fen(startFen, ['e2e4', 'e7e5']))
    expect(sortedKeys(session.verdicts)).toEqual([1])
    expect(session.lastMove).toEqual({ from: 'e7', to: 'e5' })
    const expectedTracker = PieceTracker.fromFen(startFen)
      .apply('e2e4', startFen)
      .apply('e7e5', Rules.fen(startFen, ['e2e4'])!)
    expect(session.tracker).toEqual(expectedTracker)
    expect(session.phase).toEqual({ kind: 'userTurn' })
  })

  // MARK: - Training interrupts

  test('trainingInterruptsOnMistakeNotInaccuracy', async () => {
    // Rating 800 thresholds: inaccuracy 120, mistake 250. Before +50 (White to move).
    // cpLoss 300: after = +250 for Black (side to move). cpLoss 130: after = +80 for Black.
    const mistakeEngine = new FakeEngine({ botMoves: ['e7e5'] })
    mistakeEngine.script(gradeRequest([]), result('d2d4', 50))
    mistakeEngine.script(gradeRequest(['e2e4']), result('d7d5', 250))
    const interrupted = makeSession(mistakeEngine, { mode: 'training' })
    interrupted.start()
    expect(interrupted.userMove('e2e4')).toBe(true)
    expect(await eventually(() => !is(interrupted.phase, 'grading'))).toBe(true)
    const phase = interrupted.phase
    if (phase.kind !== 'interrupted') throw new Error(`expected interrupted, got ${phase.kind}`)
    const verdict: Verdict = phase.verdict
    expect(verdict.cpLoss).toBe(300)
    expect(verdict.ply).toBe(1)
    expect(interrupted.verdicts.get(1)).toEqual(verdict)
    await settle()
    expect(mistakeEngine.opponentCalls).toEqual([])
    expect(interrupted.userMove('d2d4')).toBe(false)

    interrupted.showBest()
    expect(interrupted.bestArrow).toEqual({ from: 'd2', to: 'd4' })
    interrupted.continueAfterInterrupt()
    expect(
      await eventually(() => interrupted.moves.join() === 'e2e4,e7e5' && is(interrupted.phase, 'userTurn')),
    ).toBe(true)
    expect(interrupted.bestArrow).toBeUndefined()

    const inaccuracyEngine = new FakeEngine({ botMoves: ['e7e5'] })
    inaccuracyEngine.script(gradeRequest([]), result('d2d4', 50))
    inaccuracyEngine.script(gradeRequest(['e2e4']), result('d7d5', 80))
    const badgeOnly = makeSession(inaccuracyEngine, { mode: 'training' })
    badgeOnly.start()
    expect(badgeOnly.userMove('e2e4')).toBe(true)
    expect(await eventually(() => badgeOnly.moves.length === 2 && is(badgeOnly.phase, 'userTurn'))).toBe(true)
    expect(badgeOnly.verdicts.get(1)?.cpLoss).toBe(130)
    expect(inaccuracyEngine.opponentCalls.map((c) => c.moves)).toEqual([['e2e4']])
  })

  test('trainingBotWaitsForTheGrade', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5'] })
    engine.analysisGate.close()
    const session = makeSession(engine, { mode: 'training' })
    session.start()
    expect(session.userMove('e2e4')).toBe(true)
    expect(await eventually(() => engine.analysisGate.waiterCount === 1)).toBe(true)
    await settle()
    expect(session.phase).toEqual({ kind: 'grading' })
    expect(engine.opponentCalls).toEqual([])

    engine.analysisGate.open()
    expect(await eventually(() => session.moves.length === 2 && is(session.phase, 'userTurn'))).toBe(true)
    expect(session.verdicts.get(1)).toBeDefined()
  })

  test('silentModeNeverInterrupts', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5'] })
    engine.script(gradeRequest([]), result('d2d4', 50))
    engine.script(gradeRequest(['e2e4']), result('d7d5', 250))
    const session = makeSession(engine, { mode: 'silent' })
    session.start()
    expect(session.userMove('e2e4')).toBe(true)
    expect(await eventually(() => session.verdicts.has(1) && session.moves.length === 2)).toBe(true)
    await settle()
    expect(session.verdicts.get(1)?.cpLoss).toBe(300)
    expect(session.phase).toEqual({ kind: 'userTurn' })
    expect(is(session.phase, 'interrupted')).toBe(false)
  })

  // MARK: - Moves

  test('promotionUciReachesEngine', async () => {
    const fen = '4k3/P7/8/8/8/8/7P/4K3 w - - 0 1'
    const engine = new FakeEngine({ botMoves: ['e8d7'] })
    const session = makeSession(engine, { mode: 'silent', startFen: fen })
    session.start()
    expect(session.userMove('a7a8n')).toBe(true)
    expect(session.sans[session.sans.length - 1]).toBe('a8=N')
    // Silent mode grades the promotion while the bot replies, and the bot's reply prefetches the
    // next grade's "before" position: the grade's second request and the prefetch run
    // concurrently, so their order is not fixed. Wait for all three and compare them as a set.
    expect(await eventually(() => engine.requests.length === 3 && is(session.phase, 'userTurn'))).toBe(true)
    expect(keySet(engine.requests)).toEqual(
      keySet([
        gradeRequest([], fen), // grade: before the promotion
        gradeRequest(['a7a8n'], fen), // grade: after it (UCI with the piece)
        gradeRequest(['a7a8n', 'e8d7'], fen), // prefetch after the bot's reply
      ]),
    )
    expect(engine.opponentCalls[0]).toEqual({ startFen: fen, moves: ['a7a8n'], elo: 600 })
    expect(session.tracker.pieces.some((p) => p.square === 'a8' && p.piece.kind === 'n')).toBe(true)
  })

  test.each<PlayMode>(['training', 'silent'])('noBotRequestAfterCheckmate (%s)', async (mode) => {
    const fen = '7k/8/6K1/8/8/8/8/Q7 w - - 0 1' // Qa1-g7# (queen guarded by Kg6)
    const engine = new FakeEngine({ botMoves: ['h8g8'] })
    const session = makeSession(engine, { mode, startFen: fen })
    session.start()
    expect(session.userMove('a1g7')).toBe(true)
    expect(session.phase).toEqual(mateOver)
    expect(await eventually(() => session.verdicts.has(1))).toBe(true)
    await settle()
    expect(session.phase).toEqual(mateOver)
    expect(engine.opponentCalls).toEqual([])
    expect(session.userMove('h8g8')).toBe(false)
    expect(session.snapshot().result).toBe('1-0')
  })

  test('threefoldFromCustomStartEndsGame', async () => {
    // The start position recurs for the third time after the bot's 4th move.
    const fen = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1'
    const engine = new FakeEngine({ botMoves: ['e8e7', 'e7e8', 'e8e7', 'e7e8'] })
    const session = makeSession(engine, { mode: 'silent', startFen: fen })
    session.start()
    for (const uci of ['a1a2', 'a2a1', 'a1a2', 'a2a1']) {
      expect(await eventually(() => is(session.phase, 'userTurn'))).toBe(true)
      expect(session.userMove(uci)).toBe(true)
    }
    expect(await eventually(() => session.moves.length === 8)).toBe(true)
    expect(session.phase).toEqual({ kind: 'over', result: '1/2-1/2', reason: { kind: 'threefold' } })
    expect(engine.opponentCalls.length).toBe(4)
  })

  test('illegalOrOutOfTurnMoveRejected', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5'] })
    engine.opponentGate.close()
    const session = makeSession(engine, { mode: 'silent' })
    session.start()
    expect(session.userMove('e2e5')).toBe(false)
    expect(session.userMove('e7e5')).toBe(false) // Black's pawn, White to move
    expect(session.moves).toEqual([])

    expect(session.userMove('e2e4')).toBe(true)
    expect(session.phase).toEqual({ kind: 'botThinking' })
    expect(session.userMove('e7e5')).toBe(false) // legal for the side to move, but it's the bot's turn
    expect(session.moves).toEqual(['e2e4'])

    engine.opponentGate.open()
    expect(await eventually(() => is(session.phase, 'userTurn'))).toBe(true)
    expect(session.moves).toEqual(['e2e4', 'e7e5'])
  })

  // MARK: - Engine errors

  test('engineErrorIsRetryable', async () => {
    const engine = new FakeEngine({ botMoves: ['e2e4'] })
    engine.failNextOpponentMove()
    const session = makeSession(engine, { mode: 'silent', userColor: 'b' })
    session.start()
    expect(await eventually(() => is(session.phase, 'engineError'))).toBe(true)
    expect(session.moves).toEqual([])
    expect(session.userMove('e7e5')).toBe(false)

    session.retry()
    expect(await eventually(() => is(session.phase, 'userTurn'))).toBe(true)
    expect(session.moves).toEqual(['e2e4'])
    expect(session.lastMove).toEqual({ from: 'e2', to: 'e4' })
    expect(engine.opponentCalls.length).toBe(2)
  })

  test('emptyBotMoveIsAnEngineError', async () => {
    const engine = new FakeEngine({ botMoves: [] })
    const session = makeSession(engine, { mode: 'silent', userColor: 'b' })
    session.start()
    expect(await eventually(() => is(session.phase, 'engineError'))).toBe(true)
    expect(session.moves).toEqual([])
  })

  // MARK: - Hint

  test('hintShowsEngineBestMove', async () => {
    const engine = new FakeEngine()
    engine.script(gradeRequest([]), result('g1f3', 30))
    const training = makeSession(engine, { mode: 'training' })
    training.start()
    expect(await training.hint()).toBe(true)
    expect(training.bestArrow).toEqual({ from: 'g1', to: 'f3' })
    // The same request the next grade's "before" uses, so the two share the engine's cache entry.
    expect(engine.requests).toEqual([gradeRequest([])])

    const silentEngine = new FakeEngine()
    const silent = makeSession(silentEngine, { mode: 'silent' })
    silent.start()
    expect(await silent.hint()).toBe(false)
    expect(silent.bestArrow).toBeUndefined()
    expect(silentEngine.requests).toEqual([])
  })

  // MARK: - Prefetch

  // Only user moves are graded, so the "before" of the user's next move is never the "after" of
  // an earlier grade. The session analyses it as soon as the bot's move lands, while the user
  // thinks, with exactly the request the grade will make.
  test.each<PlayMode>(['training', 'silent'])('botMovePrefetchesNextGradeBefore (%s)', async (mode) => {
    const engine = new FakeEngine({ botMoves: ['e7e5', 'b8c6'] })
    const session = makeSession(engine, { mode })
    session.start()

    expect(session.userMove('e2e4')).toBe(true)
    expect(await eventually(() => is(session.phase, 'userTurn') && session.moves.join() === 'e2e4,e7e5')).toBe(true)
    const prefetch = gradeRequest(['e2e4', 'e7e5'])
    const same = (r: AnalysisRequest) => cacheKey(r) === cacheKey(prefetch)
    // Fired by the bot's move, before the user has moved again.
    expect(await eventually(() => engine.requests.some(same))).toBe(true)
    const loggedBeforeUserMove = engine.requests.length
    expect(engine.requests.filter(same).length).toBe(1)

    expect(session.userMove('g1f3')).toBe(true)
    expect(await eventually(() => session.verdicts.has(3))).toBe(true)
    // The grade's "before" is the very same request (same cache key), so the engine's cache answers it.
    const laterRequests = engine.requests.slice(loggedBeforeUserMove)
    const gradeBefore = laterRequests.find((r) => r.moves.join() === 'e2e4,e7e5')
    expect(gradeBefore).toEqual(prefetch)
    expect(gradeBefore && cacheKey(gradeBefore)).toBe(cacheKey(prefetch))
    expect(laterRequests.some((r) => cacheKey(r) === cacheKey(gradeRequest(['e2e4', 'e7e5', 'g1f3'])))).toBe(true)
  })

  test('hintAfterBotMoveRepeatsThePrefetchRequest', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5'] })
    const session = makeSession(engine, { mode: 'training' })
    session.start()
    expect(session.userMove('e2e4')).toBe(true)
    const prefetch = gradeRequest(['e2e4', 'e7e5'])
    const last = () => engine.requests[engine.requests.length - 1]
    expect(
      await eventually(() => is(session.phase, 'userTurn') && last() !== undefined && cacheKey(last()) === cacheKey(prefetch)),
    ).toBe(true)
    await session.hint()
    expect(engine.requests.slice(-2)).toEqual([prefetch, prefetch])
  })

  test('noPrefetchAfterTheBotMates', async () => {
    // 1.f3 e5 2.g4 Qh4#: the user (White) has no next move to grade.
    const engine = new FakeEngine({ botMoves: ['e7e5', 'd8h4'] })
    const session = makeSession(engine, { mode: 'silent' })
    session.start()
    expect(session.userMove('f2f3')).toBe(true)
    expect(await eventually(() => is(session.phase, 'userTurn') && session.moves.length === 2)).toBe(true)
    expect(session.userMove('g2g4')).toBe(true)
    expect(await eventually(() => is(session.phase, 'over'))).toBe(true)
    await settle()
    const mated = cacheKey(gradeRequest(['f2f3', 'e7e5', 'g2g4', 'd8h4']))
    expect(engine.requests.some((r) => cacheKey(r) === mated)).toBe(false)
  })

  test('takeBackCancelsInFlightPrefetch', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5'] })
    engine.analysisGate.close()
    const session = makeSession(engine, { mode: 'silent' })
    session.start()
    expect(session.userMove('e2e4')).toBe(true)
    // Silent mode: the bot replies while the grade waits; then the prefetch waits too.
    expect(await eventually(() => session.moves.length === 2 && engine.analysisGate.waiterCount === 2)).toBe(true)
    expect(engine.requests[engine.requests.length - 1]).toEqual(gradeRequest(['e2e4', 'e7e5']))

    session.takeBack()
    // Both the grade and the prefetch were cancelled, so nothing holds the engine.
    expect(await eventually(() => engine.analysisGate.waiterCount === 0)).toBe(true)
    engine.analysisGate.open()
  })

  test('hintReportsEngineFailure', async () => {
    const engine = new FakeEngine()
    engine.failNextAnalyze()
    const session = makeSession(engine, { mode: 'training' })
    session.start()
    expect(await session.hint()).toBe(false)
    expect(session.bestArrow).toBeUndefined()
    expect(session.phase).toEqual({ kind: 'userTurn' })
    expect(session.hasEngineError).toBe(false)
    expect(engine.requests.length).toBe(1)
  })

  // MARK: - Bot pacing

  test('botPacingPadsOnlyEarlySearches', async () => {
    expect(thinkTimeMs(600, 0.5)).toBe(450)

    // Search returns instantly: the move lands only once 450 ms have passed on the clock.
    const fastClock = new ManualClock()
    const fast = makeSession(new FakeEngine({ botMoves: ['e2e4'] }), { userColor: 'b', clock: fastClock })
    fast.start()
    expect(fast.phase).toEqual({ kind: 'botThinking' })
    expect(await eventually(() => fastClock.sleeperCount === 1)).toBe(true)
    expect(fastClock.sleepDurations).toEqual([450])
    fastClock.advance(449)
    await settle()
    expect(fast.moves).toEqual([])
    fastClock.advance(1)
    expect(await eventually(() => fast.moves.join() === 'e2e4')).toBe(true)
    expect(fast.phase).toEqual({ kind: 'userTurn' })

    // Search takes longer than the think time: no extra wait.
    const slowClock = new ManualClock()
    const slowEngine = new FakeEngine({ botMoves: ['e2e4'] })
    slowEngine.opponentGate.close()
    const slow = makeSession(slowEngine, { userColor: 'b', clock: slowClock })
    slow.start()
    expect(await eventually(() => slowEngine.opponentGate.waiterCount === 1)).toBe(true)
    slowClock.advance(600)
    slowEngine.opponentGate.open()
    expect(await eventually(() => slow.moves.join() === 'e2e4')).toBe(true)
    expect(slowClock.sleepDurations.every((d) => d <= 0)).toBe(true)
    expect(slow.phase).toEqual({ kind: 'userTurn' })
  })

  // MARK: - Resign and snapshot

  test('resignEndsGameAndSnapshotRecordsIt', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5'] })
    const session = makeSession(engine, { mode: 'training' })
    session.start()
    expect(session.userMove('e2e4')).toBe(true)
    expect(await eventually(() => is(session.phase, 'userTurn') && session.moves.length === 2)).toBe(true)

    session.resign()
    expect(session.phase).toEqual({ kind: 'over', result: '0-1' })
    expect(session.userMove('g1f3')).toBe(false)

    const snap = session.snapshot()
    expect(snap.botId).toBe('pip')
    expect(snap.userColor).toBe('w')
    expect(snap.mode).toBe('training')
    expect(snap.startFen).toBe(startFen)
    expect(snap.moves).toEqual(['e2e4', 'e7e5'])
    expect(snap.sans).toEqual(['e4', 'e5'])
    expect(snap.result).toBe('0-1')
    expect(snap.verdicts.map((v) => v.ply)).toEqual([1])
    expect(snap.analysisVersion).toBe(1)
    expect(snap.playerRatingUsed).toBe(PlayerProfile.defaultRating)
  })

  test('botMovesFirstWhenUserIsBlack', async () => {
    const engine = new FakeEngine({ botMoves: ['d2d4'] })
    const session = makeSession(engine, { mode: 'training', userColor: 'b' })
    expect(engine.opponentCalls).toEqual([])
    session.start()
    expect(await eventually(() => is(session.phase, 'userTurn'))).toBe(true)
    expect(session.moves).toEqual(['d2d4'])
    expect(session.sans).toEqual(['d4'])
    expect(engine.opponentCalls).toEqual([{ startFen, moves: [], elo: 600 }])
  })

  // MARK: - Final snapshot and late engine errors

  /** Qa1-b1 Kh8-g8 Qb1-b8#: two user plies (1 and 3), the game ends on the user's move. */
  const mateInTwoFen = '7k/8/6K1/8/8/8/8/Q7 w - - 0 1'

  test('finalSnapshotWaitsForQueuedGrades', async () => {
    const engine = new FakeEngine({ botMoves: ['h8g8'] })
    engine.analysisGate.close()
    const session = makeSession(engine, { mode: 'silent', startFen: mateInTwoFen })
    session.start()
    expect(session.userMove('a1b1')).toBe(true)
    expect(await eventually(() => is(session.phase, 'userTurn') && session.moves.length === 2)).toBe(true)
    expect(session.userMove('b1b8')).toBe(true)
    expect(session.phase).toEqual(mateOver)
    expect(session.pendingGradeCount).toBe(2)
    expect(session.snapshot().verdicts).toEqual([])

    const box: { snapshot?: GameSnapshot } = {}
    const waiter = session.finalSnapshot().then((s) => (box.snapshot = s))
    await settle()
    expect(box.snapshot).toBeUndefined() // still waiting: grades are held

    engine.analysisGate.open()
    await waiter
    expect(box.snapshot?.verdicts.map((v) => v.ply)).toEqual([1, 3])
    expect(box.snapshot?.result).toBe('1-0')
    expect(session.pendingGradeCount).toBe(0)
  })

  test('gradeFailingAfterGameOverIsRetryable', async () => {
    const engine = new FakeEngine()
    engine.failNextAnalyze()
    const session = makeSession(engine, { mode: 'silent', startFen: '7k/8/6K1/8/8/8/8/Q7 w - - 0 1' })
    session.start()
    expect(session.userMove('a1g7')).toBe(true)
    expect(await eventually(() => session.hasEngineError)).toBe(true)
    expect(session.phase).toEqual(mateOver)
    expect(session.verdicts.size).toBe(0)
    expect(session.pendingGradeCount).toBe(1)
    // With the queue stopped by an error, the final snapshot returns what exists instead of hanging.
    expect((await session.finalSnapshot()).verdicts).toEqual([])

    session.retry()
    expect(session.hasEngineError).toBe(false)
    const snap = await session.finalSnapshot()
    expect(snap.verdicts.map((v) => v.ply)).toEqual([1])
    expect(session.verdicts.get(1)?.uci).toBe('a1g7')
    expect(session.phase).toEqual(mateOver)
  })

  test('retryAfterFailedGradeMidGame', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5'] })
    engine.failNextAnalyze()
    const session = makeSession(engine, { mode: 'training' })
    session.start()
    expect(session.userMove('e2e4')).toBe(true)
    expect(await eventually(() => is(session.phase, 'engineError'))).toBe(true)
    expect(session.hasEngineError).toBe(true)
    expect(session.verdicts.size).toBe(0)
    expect(engine.opponentCalls).toEqual([])

    session.retry()
    expect(await eventually(() => session.moves.length === 2 && is(session.phase, 'userTurn'))).toBe(true)
    expect(session.verdicts.get(1)?.uci).toBe('e2e4')
    expect(session.hasEngineError).toBe(false)
    expect(engine.opponentCalls.map((c) => c.moves)).toEqual([['e2e4']])
  })

  // MARK: - Take back after the end

  test('takeBackIsNoOpAfterResignButAllowedAfterMate', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5'] })
    const resigned = makeSession(engine, { mode: 'silent' })
    resigned.start()
    expect(resigned.userMove('e2e4')).toBe(true)
    expect(await eventually(() => is(resigned.phase, 'userTurn') && resigned.moves.length === 2)).toBe(true)
    resigned.resign()
    resigned.takeBack()
    expect(resigned.moves).toEqual(['e2e4', 'e7e5'])
    expect(resigned.phase).toEqual({ kind: 'over', result: '0-1' })
    expect(resigned.snapshot().result).toBe('0-1')

    const mated = makeSession(new FakeEngine(), { mode: 'silent', startFen: '7k/8/6K1/8/8/8/8/Q7 w - - 0 1' })
    mated.start()
    expect(mated.userMove('a1g7')).toBe(true)
    expect(mated.phase).toEqual(mateOver)
    mated.takeBack()
    expect(mated.moves).toEqual([])
    expect(mated.phase).toEqual({ kind: 'userTurn' })
    expect(mated.snapshot().result).toBe('*')
  })

  // Web addition: the observable seam the UI uses instead of Swift's @Observable.
  test('subscribersHearStateChanges', async () => {
    const engine = new FakeEngine({ botMoves: ['e7e5'] })
    const session = makeSession(engine, { mode: 'silent' })
    let calls = 0
    const stop = session.subscribe(() => calls++)
    session.start()
    expect(session.userMove('e2e4')).toBe(true)
    expect(await eventually(() => session.moves.length === 2)).toBe(true)
    expect(calls).toBeGreaterThanOrEqual(3)
    stop()
    const before = calls
    session.resign()
    expect(calls).toBe(before)
  })
})
