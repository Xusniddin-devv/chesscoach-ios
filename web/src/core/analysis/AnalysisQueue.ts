// Port of ChessCore/Analysis/AnalysisQueue.swift.
import { EngineCancelled, EngineYielded, type AnalysisResult, type ChessEngine } from '../engine/EngineTypes'
import type { GameSnapshot } from '../persistence/GameSnapshot'
import { isFullAnalysis, type AnalysisPass } from './GameAnalysis'
import { AnalysisPlan, type AnalysisMode } from './GameAnalyzer'
import { OpeningBook } from './OpeningBook'

export type AnalysisQueueEvent =
  | { kind: 'started'; id: string; pass: AnalysisPass; positions: number }
  | { kind: 'progress'; id: string; done: number; total: number }
  /** The game with its new analysis (`analysis.pass` says which pass). */
  | { kind: 'finished'; game: GameSnapshot }
  /** Illegal moves or repeated engine errors: the game stays as it was. */
  | { kind: 'failed'; id: string; pass: AnalysisPass }
  /** Nothing left to do. */
  | { kind: 'drained' }

/** A foreground hold token. */
export interface Hold {
  readonly id: symbol
}

interface Job {
  game: GameSnapshot
  pass: AnalysisPass
}

/**
 * The app's low-priority analysis lane: quick passes for freshly imported games first, then
 * (idle) full-depth passes. It asks the engine for one position at a time through
 * `analyzeInBackground`, so a foreground user never waits for more than one small search:
 * - `hold()` cancels the search in flight and pauses the queue until every hold is released and
 *   `idleDelayMs` has passed;
 * - an engine that preempts background searches throws `EngineYielded`; the position is asked again.
 * Events arrive in order through `onEvent`; nothing partial is ever reported as finished.
 */
export class AnalysisQueue {
  private readonly engine: ChessEngine
  private readonly quickMode: AnalysisMode
  private readonly fullMode: AnalysisMode
  /** Quiet time after the last hold is released before the queue touches the engine again. */
  private readonly idleDelayMs: number

  private jobs: Job[] = []
  private holds = new Set<symbol>()
  private lastRelease: number | undefined
  private inFlight: AbortController | undefined
  private worker: Promise<void> | undefined
  private waiters: (() => void)[] = []
  private listeners = new Set<(e: AnalysisQueueEvent) => void>()

  constructor(
    engine: ChessEngine,
    opts: { quick?: AnalysisMode; full?: AnalysisMode; idleDelayMs?: number } = {},
  ) {
    this.engine = engine
    this.quickMode = opts.quick ?? AnalysisPlan.quick
    this.fullMode = opts.full ?? AnalysisPlan.full
    this.idleDelayMs = opts.idleDelayMs ?? 2000
  }

  onEvent(listener: (e: AnalysisQueueEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(e: AnalysisQueueEvent): void {
    for (const l of this.listeners) l(e)
  }

  // MARK: Jobs

  /**
   * Adds games for `pass`. Games already analysed at least that well are skipped; a game already
   * waiting for the same pass is not added twice. Quick jobs run before full ones.
   */
  enqueue(games: GameSnapshot[], pass: AnalysisPass): void {
    for (const game of games) {
      if (pass === 'quick' && game.analysis !== undefined) continue
      if (pass === 'full' && game.analysis !== undefined && isFullAnalysis(game.analysis)) continue
      if (this.jobs.some((j) => j.game.id === game.id && j.pass === pass)) continue
      this.jobs.push({ game, pass })
    }
    this.startIfNeeded()
  }

  /** Drops every waiting job (the one in flight stops). */
  removeAll(): void {
    this.jobs = []
    this.inFlight?.abort()
  }

  pending(pass: AnalysisPass): number {
    return this.jobs.filter((j) => j.pass === pass).length
  }

  get isIdle(): boolean {
    return this.jobs.length === 0
  }

  // MARK: Foreground holds

  /** A foreground user needs the engine: stop the background search now and pause. */
  hold(): Hold {
    const hold = { id: Symbol('hold') }
    this.holds.add(hold.id)
    this.inFlight?.abort()
    return hold
  }

  release(hold: Hold): void {
    if (!this.holds.delete(hold.id)) return
    if (this.holds.size === 0) {
      this.lastRelease = Date.now()
      const resumed = this.waiters
      this.waiters = []
      resumed.forEach((r) => r())
    }
  }

  get isHeld(): boolean {
    return this.holds.size > 0
  }

  // MARK: Worker

  private startIfNeeded(): void {
    if (this.worker || this.jobs.length === 0) return
    this.worker = this.work()
  }

  private nextJob(): Job | undefined {
    return this.jobs.find((j) => j.pass === 'quick') ?? this.jobs[0]
  }

  private remove(job: Job): void {
    this.jobs = this.jobs.filter((j) => !(j.game.id === job.game.id && j.pass === job.pass))
  }

  private has(job: Job): boolean {
    return this.jobs.some((j) => j.game.id === job.game.id && j.pass === job.pass)
  }

  private async work(): Promise<void> {
    // Let the caller finish its synchronous enqueue/hold calls first (an actor hop in Swift).
    await Promise.resolve()
    for (;;) {
      // Pick the job only once the engine is free: a quick job queued meanwhile goes first.
      await this.waitUntilFree()
      const job = this.nextJob()
      if (!job) break
      const mode = job.pass === 'quick' ? this.quickMode : this.fullMode
      if (mode.kind === 'quick') {
        try {
          await OpeningBook.load()
        } catch {
          // without the book every ply is searched: still a valid quick pass
        }
      }
      let plan: AnalysisPlan
      try {
        plan = new AnalysisPlan(job.game.startFen, job.game.moves, mode)
      } catch {
        this.remove(job)
        this.emit({ kind: 'failed', id: job.game.id, pass: job.pass })
        continue
      }
      this.emit({ kind: 'started', id: job.game.id, pass: job.pass, positions: plan.positions.length })
      const results = new Map<number, AnalysisResult>()
      let index = 0
      let errors = 0
      let abandoned = false
      while (index < plan.positions.length) {
        await this.waitUntilFree()
        // The job may have been dropped (removeAll) while waiting.
        if (!this.has(job)) {
          abandoned = true
          break
        }
        const position = plan.positions[index]
        const controller = new AbortController()
        this.inFlight = controller
        try {
          results.set(position, await this.engine.analyzeInBackground(plan.request(position), controller.signal))
          index += 1
          this.emit({ kind: 'progress', id: job.game.id, done: index, total: plan.positions.length })
        } catch (error) {
          if (error instanceof EngineYielded || error instanceof EngineCancelled || controller.signal.aborted) {
            // A foreground request took the engine, or a hold / removeAll cancelled: ask again.
          } else {
            errors += 1
            if (errors >= 3) {
              this.inFlight = undefined
              break
            }
          }
        }
        this.inFlight = undefined
      }
      if (abandoned) continue
      this.remove(job)
      if (index === plan.positions.length) {
        this.emit({ kind: 'finished', game: { ...job.game, analysis: plan.assemble(results) } })
      } else {
        this.emit({ kind: 'failed', id: job.game.id, pass: job.pass })
      }
    }
    this.worker = undefined
    this.emit({ kind: 'drained' })
  }

  /** Returns when no hold is active and the idle delay since the last release has passed. */
  private async waitUntilFree(): Promise<void> {
    for (;;) {
      if (this.holds.size > 0) {
        await new Promise<void>((r) => this.waiters.push(r))
        continue
      }
      if (this.lastRelease !== undefined) {
        const wait = this.lastRelease + this.idleDelayMs - Date.now()
        if (wait > 0) {
          await new Promise((r) => setTimeout(r, wait))
          continue
        }
      }
      return
    }
  }
}
