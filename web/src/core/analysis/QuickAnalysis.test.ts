// Port of QuickAnalysisTests.swift: AnalysisPlanTests + AnalysisQueueTests.
// PlatformEvalTests (Lichess / chess.com evals through PGNImporter) belong with the Import port.
import { beforeAll, describe, expect, test } from 'vitest'
import { EngineYielded, cacheKey, type AnalysisRequest, type AnalysisResult, type ChessEngine } from '../engine/EngineTypes'
import { decodeSnapshot, encodeSnapshot, makeSnapshot, needsFullAnalysis, userAccuracy, type GameSnapshot } from '../persistence/GameSnapshot'
import { Rules, type Color } from '../rules/Rules'
import { FakeEngine } from '../testing/FakeEngine'
import { AnalysisQueue, type AnalysisQueueEvent } from './AnalysisQueue'
import { decodeGameAnalysis, isFullAnalysis, makeGameAnalysis } from './GameAnalysis'
import { AnalysisPlan } from './GameAnalyzer'
import { OpeningBook } from './OpeningBook'

beforeAll(async () => {
  await OpeningBook.load()
})

function game(moves: string[], id: string = crypto.randomUUID(), user: Color = 'w'): GameSnapshot {
  return makeSnapshot({
    id, date: new Date(), botId: 'lichess', userColor: user, mode: 'silent', startFen: Rules.startFen, moves, sans: [],
    result: '1-0', verdicts: [], analysisVersion: 1, playerRatingUsed: 900, source: 'lichess', opponentName: 'opp',
  })
}

const ruyThenOut = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'h2h4', 'g8f6']

function shuffle(plies: number): string[] {
  const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8']
  return Array.from({ length: plies }, (_, i) => cycle[i % 4])
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

describe('AnalysisPlanTests', () => {
  test('quickSkipsBookPliesAndUsesNodes', () => {
    const plan = new AnalysisPlan(Rules.startFen, ruyThenOut, { kind: 'quick', nodes: 30_000, maxPly: 120 })
    expect(plan.bookPlies).toBe(6)
    expect(plan.positions).toEqual([6, 7, 8])
    const request = plan.request(7)
    expect(request.nodes === 30_000 && request.multiPV === 1).toBe(true)
    expect(request.moves).toEqual(ruyThenOut.slice(0, 7))
    expect(cacheKey(request).startsWith('n30000|')).toBe(true)
  })

  test('quickStopsAtThePlyCap', () => {
    const plan = new AnalysisPlan(Rules.startFen, shuffle(130), { kind: 'quick', nodes: 1000, maxPly: 120 })
    expect(plan.plies).toBe(120)
    expect(plan.positions[plan.positions.length - 1]).toBe(120)
    const analysis = plan.assemble(
      new Map(plan.positions.map((p) => [p, { bestMove: '', lines: [{ multipv: 1, depth: 9, score: { cp: 0 }, pv: [] }] }])),
    )
    expect(analysis.verdicts.length).toBe(120)
    expect(analysis.whiteWin.length).toBe(121)
    expect(analysis.pass === 'quick' && analysis.nodes === 1000 && analysis.depth === 9).toBe(true)
    expect(isFullAnalysis(analysis)).toBe(false)
  })

  test('quickGradesBookPliesAsBookAndFindsTheBlunderAfter', () => {
    const plan = new AnalysisPlan(Rules.startFen, ruyThenOut, { kind: 'quick', nodes: 1000, maxPly: 120 })
    const results = new Map<number, AnalysisResult>([
      [6, { bestMove: 'e1g1', lines: [{ multipv: 1, depth: 8, score: { cp: 30 }, pv: ['e1g1'] }] }],
      [7, { bestMove: 'g8f6', lines: [{ multipv: 1, depth: 8, score: { cp: 400 }, pv: [] }] }],
      [8, { bestMove: '', lines: [{ multipv: 1, depth: 8, score: { cp: -400 }, pv: [] }] }],
    ])
    const a = plan.assemble(results)
    expect(a.verdicts.slice(0, 6).every((v) => v.classification === 'book')).toBe(true)
    expect(a.verdicts[6].classification).toBe('blunder')
    expect(Math.abs(a.whiteWin[0] - a.whiteWin[6]) < 0.01).toBe(true)
  })

  test('fullSearchesEveryPositionAtDepth14MultiPV2', () => {
    const plan = new AnalysisPlan(Rules.startFen, ruyThenOut, AnalysisPlan.full)
    expect(plan.bookPlies === 0).toBe(true)
    expect(plan.positions).toEqual(range(0, 8))
    const r = plan.request(3)
    expect(r.depth === 14 && r.multiPV === 2 && r.nodes === undefined).toBe(true)
    expect(plan.assemble(new Map()).pass).toBe('full')
  })

  test('storedAnalysisPassDecodesLeniently', () => {
    const a = makeGameAnalysis({ depth: 14, verdicts: [], whiteWin: [50], accuracyWhite: 90, accuracyBlack: 80 })
    const json = JSON.parse(JSON.stringify(a)) as Record<string, unknown>
    delete json.pass
    expect(decodeGameAnalysis(json).pass).toBe('full')
    json.pass = 'turbo'
    expect(decodeGameAnalysis(json).pass).toBe('quick')

    const g = game(['e2e4'])
    expect(needsFullAnalysis(g)).toBe(true)
    g.analysis = makeGameAnalysis({ depth: 0, verdicts: [], whiteWin: [50], accuracyWhite: 1, accuracyBlack: 1, pass: 'quick', nodes: 10 })
    expect(needsFullAnalysis(g)).toBe(true)
    g.platformAccuracy = { white: 77.5, black: undefined, source: 'chesscom' }
    const decoded = decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(g))))
    expect(decoded.analysis?.pass === 'quick' && decoded.analysis?.nodes === 10).toBe(true)
    expect(decoded.platformAccuracy).toEqual(g.platformAccuracy)
    expect(userAccuracy(decoded)).toBe(77.5)
    g.analysis.pass = 'full'
    expect(needsFullAnalysis(g)).toBe(false)
  })
})

function listen(queue: AnalysisQueue) {
  const all: AnalysisQueueEvent[] = []
  queue.onEvent((e) => all.push(e))
  return {
    all,
    get finished(): GameSnapshot[] {
      return all.flatMap((e) => (e.kind === 'finished' ? [e.game] : []))
    },
  }
}

async function eventually(condition: () => boolean, timeoutMs = 5000): Promise<boolean> {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (condition()) return true
    await new Promise((r) => setTimeout(r, 5))
  }
  return condition()
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Throws `EngineYielded` on chosen background calls. */
class YieldingEngine implements ChessEngine {
  private calls = 0
  readonly requests: AnalysisRequest[] = []
  readonly yieldOn: Set<number>
  constructor(yieldOn: number[]) {
    this.yieldOn = new Set(yieldOn)
  }
  async analyze(): Promise<AnalysisResult> {
    return { bestMove: '', lines: [{ multipv: 1, depth: 5, score: { cp: 0 }, pv: [] }] }
  }
  async opponentMove(): Promise<string> {
    return ''
  }
  async analyzeInBackground(request: AnalysisRequest): Promise<AnalysisResult> {
    this.calls += 1
    this.requests.push(request)
    if (this.yieldOn.has(this.calls)) throw new EngineYielded()
    return this.analyze()
  }
}

describe('AnalysisQueueTests', () => {
  test('quickJobsRunFirstAndAreMarkedQuickThenFullFollows', async () => {
    const engine = new FakeEngine()
    const queue = new AnalysisQueue(engine, { quick: { kind: 'quick', nodes: 500, maxPly: 120 }, full: { kind: 'full', depth: 14 }, idleDelayMs: 0 })
    const events = listen(queue)
    const a = game(['e2e4', 'e7e5', 'h2h4'])
    const b = game(['d2d4', 'h7h5'])
    const hold = queue.hold()
    queue.enqueue([a], 'full')
    queue.enqueue([b], 'quick')
    queue.release(hold)
    expect(await eventually(() => events.finished.length === 2)).toBe(true)
    const done = events.finished
    expect(done[0].id === b.id && done[0].analysis?.pass === 'quick' && done[0].analysis?.nodes === 500).toBe(true)
    expect(done[1].id === a.id && done[1].analysis?.pass === 'full' && done[1].analysis?.depth === 14).toBe(true)
    const quickRequests = engine.requests.filter((r) => r.nodes !== undefined)
    const fullRequests = engine.requests.filter((r) => r.nodes === undefined)
    expect(quickRequests.every((r) => r.nodes === 500 && r.multiPV === 1)).toBe(true)
    expect(fullRequests.length === 4 && fullRequests.every((r) => r.depth === 14 && r.multiPV === 2)).toBe(true)
    expect(await eventually(() => events.all[events.all.length - 1]?.kind === 'drained')).toBe(true)
  })

  test('alreadyAnalysedGamesAreSkipped', () => {
    const queue = new AnalysisQueue(new FakeEngine(), { idleDelayMs: 0 })
    const quickDone = game(['e2e4'])
    quickDone.analysis = makeGameAnalysis({ depth: 0, verdicts: [], whiteWin: [50], accuracyWhite: 1, accuracyBlack: 1, pass: 'quick' })
    queue.enqueue([quickDone], 'quick')
    expect(queue.isIdle).toBe(true)
    queue.enqueue([quickDone, quickDone], 'full')
    expect(queue.pending('full') <= 1).toBe(true)
  })

  test('holdStopsTheSearchInFlightAndPausesUntilReleased', async () => {
    const engine = new FakeEngine()
    engine.analysisGate.close()
    const queue = new AnalysisQueue(engine, { quick: { kind: 'quick', nodes: 500, maxPly: 120 }, idleDelayMs: 0 })
    const events = listen(queue)
    const g = game(['e2e4', 'e7e5', 'h2h4'])
    queue.enqueue([g], 'quick')
    expect(await eventually(() => engine.analysisGate.waiterCount === 1)).toBe(true)
    const asked = engine.requests.length

    const hold = queue.hold()
    expect(await eventually(() => engine.analysisGate.waiterCount === 0)).toBe(true)
    await sleep(100)
    expect(engine.requests.length).toBe(asked)
    expect(events.finished).toEqual([])

    engine.analysisGate.open()
    queue.release(hold)
    expect(await eventually(() => events.finished.length === 1)).toBe(true)
    const positions = engine.requests.map((r) => r.moves.length)
    expect(positions.filter((p) => p === positions[asked - 1]).length).toBe(2)
    expect(events.finished[0].analysis?.verdicts.length).toBe(3)
  })

  test('idleDelayKeepsTheQueueQuietAfterARelease', async () => {
    const engine = new FakeEngine()
    const queue = new AnalysisQueue(engine, { idleDelayMs: 300 })
    const hold = queue.hold()
    queue.enqueue([game(['e2e4'])], 'quick')
    await sleep(50)
    expect(engine.requests).toEqual([])
    queue.release(hold)
    await sleep(100)
    expect(engine.requests).toEqual([])
    expect(await eventually(() => engine.requests.length > 0)).toBe(true)
  })

  test('yieldedPositionsAreRetriedAndTheResultIsComplete', async () => {
    const engine = new YieldingEngine([1, 3])
    const queue = new AnalysisQueue(engine, { quick: { kind: 'quick', nodes: 500, maxPly: 120 }, idleDelayMs: 0 })
    const events = listen(queue)
    const g = game(['e2e4', 'e7e5', 'h2h4'])
    queue.enqueue([g], 'quick')
    expect(await eventually(() => events.finished.length === 1)).toBe(true)
    const plan = new AnalysisPlan(Rules.startFen, g.moves, { kind: 'quick', nodes: 500, maxPly: 120 })
    expect(engine.requests.length).toBe(plan.positions.length + 2)
    expect(events.finished[0].analysis?.verdicts.length).toBe(3)
  })

  test('illegalGameFailsWithoutStoppingTheQueue', async () => {
    const queue = new AnalysisQueue(new FakeEngine(), { idleDelayMs: 0 })
    const events = listen(queue)
    const bad = game(['e2e4', 'zz99'])
    const good = game(['d2d4'])
    queue.enqueue([bad, good], 'quick')
    expect(await eventually(() => events.finished.length === 1)).toBe(true)
    expect(events.all).toContainEqual({ kind: 'failed', id: bad.id, pass: 'quick' })
    expect(events.finished[0].id).toBe(good.id)
  })
})
