// Port of ChessCore/Play/GameSession.swift: one game against a bot. The authoritative board, an
// ordered grading queue for the user's moves, the bot's replies, Training-mode interrupts,
// take-backs and the end of the game.
//
// Board state lives only in the fields below and is changed synchronously. Async work never
// reads it from a captured copy: each grade job carries its own snapshot, and every async result
// is checked against `generation` before it touches state. Swift's @Observable becomes
// `subscribe(listener)`: listeners fire after every state change.
import { classifyPlayed, type Verdict } from '../analysis/Classifier'
import { PieceTracker } from '../display/PieceTracker'
import { EngineCancelled, type AnalysisRequest, type ChessEngine } from '../engine/EngineTypes'
import { makeSnapshot, type GameResult, type GameSnapshot, type PlayMode } from '../persistence/GameSnapshot'
import { Rules, START_FEN, opposite, type AppliedMove, type Color, type GameState, type Square } from '../rules/Rules'
import type { Bot } from './Bots'
import { compareSeverity, thinkTimeMs, trainingSeverity } from './Levels'
import { PlayerProfile } from './PlayerProfile'
import { realClock, type SessionClock } from './SessionClock'

export type GamePhase =
  | { kind: 'userTurn' }
  | { kind: 'botThinking' }
  | { kind: 'grading' }
  | { kind: 'interrupted'; verdict: Verdict }
  /** `reason` is undefined for a resignation. */
  | { kind: 'over'; result: GameResult; reason?: GameState }
  | { kind: 'engineError' }

export interface SquarePair {
  from: Square
  to: Square
}

interface GradeJob {
  startFen: string
  fenBefore: string
  fenAfter: string
  historyBefore: string[]
  historyAfter: string[]
  uci: string
  san: string
  mover: Color
  ply: number
  generation: number
}

interface RunningTask {
  controller: AbortController
}

export interface GameSessionOptions {
  bot: Bot
  userColor: Color
  mode: PlayMode
  engine: ChessEngine
  playerRating?: number
  analysisDepth?: number
  startFen?: string
  clock?: SessionClock
  /** 0..<1; Swift `Double.random(in: 0..<1)`. */
  jitter?: () => number
}

const ANALYSIS_VERSION = 1

const isCancellation = (e: unknown) => e instanceof EngineCancelled || (e instanceof Error && e.name === 'AbortError')

/** Swift `Task { }`: the body starts after the current synchronous work. */
const later = () => Promise.resolve()

export class GameSession {
  readonly bot: Bot
  readonly userColor: Color
  readonly mode: PlayMode
  readonly playerRating: number
  readonly analysisDepth: number
  readonly startFen: string

  private _fen: string
  private _moves: string[] = []
  private _sans: string[] = []
  private _tracker: PieceTracker
  private _verdicts = new Map<number, Verdict>()
  private _phase: GamePhase
  private _lastMove: SquarePair | undefined
  private _bestArrow: SquarePair | undefined
  private _hasEngineError = false

  private readonly engine: ChessEngine
  private readonly clock: SessionClock
  private readonly jitter: () => number
  private readonly id = crypto.randomUUID().toUpperCase()
  private readonly startedAt = new Date()

  /** Bumped by `takeBack()`; async results from an older generation are dropped. */
  private generation = 0
  private gradeQueue: GradeJob[] = []
  private drainTask: RunningTask | undefined
  private drainWaiters: (() => void)[] = []
  private botTask: RunningTask | undefined
  /**
   * Analysis of the position the bot's move left, warming the engine's cache for the user's next
   * grade (its "before") and for a hint.
   */
  private prefetchTask: RunningTask | undefined
  private interruptingVerdict: Verdict | undefined
  private ending: { result: GameResult; reason?: GameState } | undefined
  private listeners = new Set<() => void>()

  constructor(o: GameSessionOptions) {
    this.bot = o.bot
    this.userColor = o.userColor
    this.mode = o.mode
    this.engine = o.engine
    this.playerRating = o.playerRating ?? PlayerProfile.defaultRating
    this.analysisDepth = o.analysisDepth ?? 16
    this.startFen = o.startFen ?? START_FEN
    this.clock = o.clock ?? realClock
    this.jitter = o.jitter ?? Math.random
    this._fen = this.startFen
    this._tracker = PieceTracker.fromFen(this.startFen)
    this._phase = sideToMove(this.startFen) === this.userColor ? { kind: 'userTurn' } : { kind: 'botThinking' }
    this.endIfTerminal()
  }

  // MARK: Observed state

  get fen(): string {
    return this._fen
  }
  get moves(): readonly string[] {
    return this._moves
  }
  get sans(): readonly string[] {
    return this._sans
  }
  get tracker(): PieceTracker {
    return this._tracker
  }
  /** Grades of the user's moves, keyed by ply (1-based: the move's index in `moves` plus one). */
  get verdicts(): ReadonlyMap<number, Verdict> {
    return this._verdicts
  }
  get phase(): GamePhase {
    return this._phase
  }
  get lastMove(): SquarePair | undefined {
    return this._lastMove
  }
  get bestArrow(): SquarePair | undefined {
    return this._bestArrow
  }
  /** User moves whose grade is queued or running. */
  get pendingGradeCount(): number {
    return this.gradeQueue.length
  }
  /** An engine call failed; the failed step waits for `retry()`. Can be set while over. */
  get hasEngineError(): boolean {
    return this._hasEngineError
  }

  /** Calls `listener` after every state change. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private changed(): void {
    this.listeners.forEach((l) => l())
  }

  // MARK: Public API

  /** Starts the game: requests the bot's move if the bot is to move. */
  start(): void {
    this.advance()
    this.changed()
  }

  /**
   * Plays the user's move if it is legal and it is the user's turn. Board state changes
   * immediately; the grade runs later from the job's own snapshot.
   */
  userMove(uci: string): boolean {
    if (this._phase.kind !== 'userTurn') return false
    const applied = Rules.apply(uci, this._fen)
    if (!applied) return false
    const fenBefore = this._fen
    const historyBefore = [...this._moves]
    this.apply(uci, applied)
    this._bestArrow = undefined
    this.gradeQueue.push({
      startFen: this.startFen, fenBefore, fenAfter: this._fen,
      historyBefore, historyAfter: [...this._moves],
      uci, san: applied.san, mover: this.userColor, ply: this._moves.length, generation: this.generation,
    })
    this.drainIfNeeded()
    if (!this.endIfTerminal()) this.advance()
    this.changed()
    return true
  }

  /**
   * Undoes back to the user's previous turn: the user's last move and any bot reply after it.
   * Allowed after a checkmate or draw; a resigned game stays resigned.
   */
  takeBack(): void {
    if (this.ending && this.ending.reason === undefined) return // only resign ends without a reason
    let userIndex: number | undefined
    for (let i = this._moves.length - 1; i >= 0; i--) {
      if (this.mover(i) === this.userColor) {
        userIndex = i
        break
      }
    }
    if (userIndex === undefined) return

    this.generation += 1
    this.botTask?.controller.abort()
    this.botTask = undefined
    this.cancelPrefetch()
    this.drainTask?.controller.abort()
    this.setDrainTask(undefined)
    // Grades of earlier, kept moves stay valid; re-stamp them for the new generation.
    const kept = userIndex
    this.gradeQueue = this.gradeQueue.filter((j) => j.ply <= kept).map((j) => ({ ...j, generation: this.generation }))
    this._verdicts = new Map([...this._verdicts].filter(([ply]) => ply <= kept))
    this.interruptingVerdict = undefined
    this._hasEngineError = false
    this.ending = undefined
    this._bestArrow = undefined

    const keptMoves = this._moves.slice(0, kept)
    this._moves = []
    this._sans = []
    this._fen = this.startFen
    this._tracker = PieceTracker.fromFen(this.startFen)
    this._lastMove = undefined
    for (const uci of keptMoves) {
      const applied = Rules.apply(uci, this._fen)
      if (!applied) break
      this.apply(uci, applied)
    }

    this.drainIfNeeded()
    this.advance()
    this.changed()
  }

  /** Shows the interrupting verdict's best move as an arrow. */
  showBest(): void {
    if (this._phase.kind !== 'interrupted') return
    this._bestArrow = squares(this._phase.verdict.bestMove)
    this.changed()
  }

  continueAfterInterrupt(): void {
    if (this._phase.kind !== 'interrupted') return
    this.interruptingVerdict = undefined
    this._bestArrow = undefined
    this.advance()
    this.changed()
  }

  resign(): void {
    if (this.ending) return
    this.botTask?.controller.abort()
    this.botTask = undefined
    this.cancelPrefetch()
    this.interruptingVerdict = undefined
    this.end(this.userColor === 'w' ? '0-1' : '1-0', undefined)
    this.changed()
  }

  /**
   * Training only, on the user's turn: shows the engine's best move in the current position.
   * Resolves true if `bestArrow` was set. A hint is optional help: an engine failure (or
   * cancellation) resolves false and leaves the phase alone. It asks exactly what the next
   * grade's "before" asks, so the two share one search.
   */
  async hint(): Promise<boolean> {
    if (this.mode !== 'training' || this._phase.kind !== 'userTurn') return false
    const gen = this.generation
    const ply = this._moves.length
    const request = this.analysisRequest(this._moves)
    let bestMove: string
    try {
      bestMove = (await this.engine.analyze(request)).bestMove
    } catch {
      return false
    }
    const arrow = squares(bestMove)
    if (gen !== this.generation || ply !== this._moves.length || this._phase.kind !== 'userTurn' || !arrow) return false
    this._bestArrow = arrow
    this.changed()
    return true
  }

  /**
   * After an engine error (also one raised after the game ended), re-runs what failed: the grade
   * at the head of the queue (the queue then carries on) and/or the bot move.
   */
  retry(): void {
    if (!this._hasEngineError) return
    this._hasEngineError = false
    this.drainIfNeeded()
    this.advance()
    this.changed()
  }

  snapshot(): GameSnapshot {
    return makeSnapshot({
      id: this.id,
      date: this.startedAt,
      botId: this.bot.id,
      userColor: this.userColor,
      mode: this.mode,
      startFen: this.startFen,
      moves: [...this._moves],
      sans: [...this._sans],
      result: this.ending?.result ?? '*',
      verdicts: [...this._verdicts.values()].sort((a, b) => a.ply - b.ply),
      analysisVersion: ANALYSIS_VERSION,
      playerRatingUsed: this.playerRating,
    })
  }

  /**
   * The snapshot once grading has stopped: every queued grade done, or the queue halted by an
   * engine error (then it holds the verdicts that exist).
   */
  async finalSnapshot(): Promise<GameSnapshot> {
    while (this.drainTask !== undefined) {
      await new Promise<void>((resolve) => this.drainWaiters.push(resolve))
    }
    return this.snapshot()
  }

  // MARK: Flow

  /**
   * Moves the game on from the current state: user's turn, waiting for a grade, interrupted, or
   * the bot's turn (starting its search if none is running).
   */
  private advance(): void {
    if (this.ending) return
    if (this._hasEngineError) {
      this._phase = { kind: 'engineError' }
      return
    }
    if (sideToMove(this._fen) === this.userColor) {
      this._phase = { kind: 'userTurn' }
      return
    }
    if (this.mode === 'training') {
      if (this.interruptingVerdict) {
        this._phase = { kind: 'interrupted', verdict: this.interruptingVerdict }
        return
      }
      const last = this._moves.length - 1
      if (last >= 0 && this.mover(last) === this.userColor && !this._verdicts.has(last + 1)) {
        this._phase = { kind: 'grading' }
        return
      }
    }
    this._phase = { kind: 'botThinking' }
    if (!this.botTask) this.startBotMove()
  }

  private apply(uci: string, applied: AppliedMove): void {
    this._tracker = this._tracker.apply(uci, this._fen)
    this._fen = applied.fenAfter
    this._moves = [...this._moves, uci]
    this._sans = [...this._sans, applied.san]
    this._lastMove = squares(uci)
  }

  /** Ends the game if the current position is terminal. Returns true if the game is over. */
  private endIfTerminal(): boolean {
    const state = Rules.state(this._fen, this._moves, this.startFen)
    switch (state.kind) {
      case 'active':
      case 'check':
        return false
      case 'checkmate':
        this.end(state.winner === 'w' ? '1-0' : '0-1', state)
        return true
      default:
        this.end('1/2-1/2', state)
        return true
    }
  }

  private end(result: GameResult, reason: GameState | undefined): void {
    this.ending = reason === undefined ? { result } : { result, reason }
    this._phase = reason === undefined ? { kind: 'over', result } : { kind: 'over', result, reason }
  }

  private fail(): void {
    this._hasEngineError = true
    if (!this.ending) this._phase = { kind: 'engineError' }
  }

  // MARK: Grading queue

  private setDrainTask(task: RunningTask | undefined): void {
    this.drainTask = task
    if (task === undefined) {
      const waiters = this.drainWaiters
      this.drainWaiters = []
      waiters.forEach((w) => w())
    }
  }

  private drainIfNeeded(): void {
    if (this.drainTask || this.gradeQueue.length === 0) return
    const task: RunningTask = { controller: new AbortController() }
    this.setDrainTask(task)
    void later().then(() => this.drain(task))
  }

  /** Grades queued jobs strictly one at a time, in order. */
  private async drain(task: RunningTask): Promise<void> {
    const signal = task.controller.signal
    for (let job = this.gradeQueue[0]; job !== undefined; job = this.gradeQueue[0]) {
      let outcome: { ok: true; verdict: Verdict } | { ok: false; error: unknown }
      try {
        outcome = { ok: true, verdict: await this.grade(job, signal) }
      } catch (error) {
        outcome = { ok: false, error }
      }
      // A take-back started a new generation (and owns the queue now): drop this result.
      if (job.generation !== this.generation || signal.aborted) return
      if (outcome.ok) {
        const verdict = outcome.verdict
        this._verdicts = new Map(this._verdicts).set(job.ply, verdict)
        this.gradeQueue = this.gradeQueue.slice(1)
        if (this.mode === 'training' && !this.ending && job.ply === this._moves.length && this.interrupts(verdict)) {
          this.interruptingVerdict = verdict
        }
        this.advance()
        this.changed()
      } else {
        this.setDrainTask(undefined)
        if (!isCancellation(outcome.error)) this.fail()
        this.changed()
        return
      }
    }
    this.setDrainTask(undefined)
    this.changed()
  }

  private interrupts(verdict: Verdict): boolean {
    return (
      compareSeverity(trainingSeverity(verdict.cpLoss, this.playerRating), 'mistake') >= 0 || verdict.classification === 'miss'
    )
  }

  /**
   * The analysis a grade asks for (before and after a move); the prefetch and the hint ask for
   * the same thing so they hit the engine's cache.
   */
  private analysisRequest(history: readonly string[]): AnalysisRequest {
    return { startFen: this.startFen, moves: [...history], depth: this.analysisDepth, multiPV: 2 }
  }

  private async grade(job: GradeJob, signal: AbortSignal): Promise<Verdict> {
    const depth = this.analysisDepth
    const before = await this.engine.analyze({ startFen: job.startFen, moves: job.historyBefore, depth, multiPV: 2 }, signal)
    const after = await this.engine.analyze({ startFen: job.startFen, moves: job.historyAfter, depth, multiPV: 2 }, signal)
    return classifyPlayed({
      fenBefore: job.fenBefore, fenAfter: job.fenAfter, playedUci: job.uci, playedSan: job.san,
      mover: job.mover, ply: job.ply, before, after,
    })
  }

  // MARK: Bot

  private startBotMove(): void {
    const gen = this.generation
    const startFen = this.startFen
    const moves = [...this._moves]
    const elo = this.bot.elo
    const think = thinkTimeMs(elo, this.jitter())
    const task: RunningTask = { controller: new AbortController() }
    this.botTask = task
    const signal = task.controller.signal
    void later()
      .then(() => this.pacedBotMove(startFen, moves, elo, think, signal))
      .then(
        (uci) => this.finishBotMove({ ok: true, uci }, gen, task),
        (error: unknown) => this.finishBotMove({ ok: false, error }, gen, task),
      )
  }

  private finishBotMove(outcome: { ok: true; uci: string } | { ok: false; error: unknown }, gen: number, task: RunningTask): void {
    if (gen !== this.generation || this.botTask !== task || task.controller.signal.aborted) return
    this.botTask = undefined
    if (outcome.ok) {
      const applied = Rules.apply(outcome.uci, this._fen)
      if (!applied) {
        this.fail() // "" (no move) or an illegal move from a non-terminal position
        this.changed()
        return
      }
      this.apply(outcome.uci, applied)
      if (!this.endIfTerminal()) {
        this.prefetchNextGradeBefore()
        this.advance()
      }
    } else if (!isCancellation(outcome.error)) {
      this.fail()
    }
    this.changed()
  }

  /**
   * Only the user's moves are graded, so the "before" of the user's next move is never the
   * "after" of an earlier grade. Analysing it now, while the user thinks, means the grade finds
   * it in the engine's cache. Fire-and-forget: the result, errors and cancellation are ignored;
   * a take-back or resignation cancels it. An earlier prefetch still running is left alone: a
   * queued grade may be waiting for its answer.
   */
  private prefetchNextGradeBefore(): void {
    const gen = this.generation
    const request = this.analysisRequest(this._moves)
    const task: RunningTask = { controller: new AbortController() }
    this.prefetchTask = task
    void later().then(async () => {
      if (this.generation !== gen) return
      try {
        await this.engine.analyze(request, task.controller.signal)
      } catch {
        // ignored
      }
    })
  }

  private cancelPrefetch(): void {
    this.prefetchTask?.controller.abort()
    this.prefetchTask = undefined
  }

  /** Asks for the bot's move, then pads to `think` only if the search finished early. */
  private async pacedBotMove(startFen: string, moves: string[], elo: number, think: number, signal: AbortSignal): Promise<string> {
    const started = this.clock.now()
    const uci = await this.engine.opponentMove(startFen, moves, elo, signal)
    const elapsed = this.clock.now() - started
    if (elapsed < think) await this.clock.sleep(think - elapsed, signal)
    return uci
  }

  // MARK: Helpers

  private mover(index: number): Color {
    const first = sideToMove(this.startFen)
    return index % 2 === 0 ? first : opposite(first)
  }
}

function sideToMove(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w'
}

function squares(uci: string): SquarePair | undefined {
  if (uci.length < 4) return undefined
  return { from: uci.slice(0, 2), to: uci.slice(2, 4) }
}
