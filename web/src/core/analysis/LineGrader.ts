// Port of ChessCore/Analysis/LineGrader.swift.
import { EngineCancelled, type ChessEngine } from '../engine/EngineTypes'
import { Rules, type Color } from '../rules/Rules'
import { classifyPlayed, type Verdict } from './Classifier'

interface Job {
  fenBefore: string
  fenAfter: string
  historyBefore: string[]
  uci: string
  san: string
  mover: Color
  ply: number
  generation: number
}

/**
 * Grades the moves of one line (a Review branch) one at a time, in the order they were played,
 * each from its own history. Same semantics as `GameSession`'s grading queue: every job carries
 * its own snapshot, results from an older generation are dropped, and a cancellation is not an
 * engine failure.
 *
 * Plies are 1-based from `startFen`: the move played after `history` is ply `history.length + 1`.
 * Observable: `subscribe` fires after every state change (Swift's @Observable).
 */
export class LineGrader {
  readonly startFen: string
  readonly depth: number

  /** Finished grades, keyed by ply. Replaced (not mutated) on every change. */
  verdicts: ReadonlyMap<number, Verdict> = new Map()
  /** Grades queued or running. */
  pendingCount = 0
  /** An engine call failed; the queue waits for `retry()`. */
  hasError = false

  private readonly engine: ChessEngine
  private generation = 0
  private queue: Job[] = []
  private drainTask: AbortController | undefined
  private listeners = new Set<() => void>()

  constructor(engine: ChessEngine, startFen: string = Rules.startFen, depth = 14) {
    this.engine = engine
    this.startFen = startFen
    this.depth = depth
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private changed(): void {
    this.pendingCount = this.queue.length
    for (const l of this.listeners) l()
  }

  private setQueue(q: Job[]): void {
    this.queue = q
    this.changed()
  }

  /** Queues the grade of `uci` played after `history`. False (nothing queued) when illegal. */
  enqueue(history: string[], uci: string): boolean {
    let fen = this.startFen
    for (const move of history) {
      const applied = Rules.apply(move, fen)
      if (!applied) return false
      fen = applied.fenAfter
    }
    const applied = Rules.apply(uci, fen)
    if (!applied) return false
    const mover: Color = fen.split(' ')[1] === 'b' ? 'b' : 'w'
    this.setQueue([
      ...this.queue,
      {
        fenBefore: fen, fenAfter: applied.fenAfter, historyBefore: [...history], uci, san: applied.san,
        mover, ply: history.length + 1, generation: this.generation,
      },
    ])
    this.drainIfNeeded()
    return true
  }

  /**
   * Keeps the grades of plies up to `ply` and drops every later one, queued, running or done.
   * A running grade of a kept ply is restarted; when nothing is later than `ply`, nothing changes.
   */
  discard(after: number): void {
    const later = this.queue.some((j) => j.ply > after) || [...this.verdicts.keys()].some((k) => k > after)
    if (!later) return
    this.generation += 1
    this.drainTask?.abort()
    this.drainTask = undefined
    this.verdicts = new Map([...this.verdicts].filter(([k]) => k <= after))
    this.hasError = false
    this.setQueue(this.queue.filter((j) => j.ply <= after).map((j) => ({ ...j, generation: this.generation })))
    this.drainIfNeeded()
  }

  /** Puts back grades saved earlier without searching again. Plies queued or graded are kept. */
  restore(saved: Verdict[]): void {
    const queued = new Set(this.queue.map((j) => j.ply))
    const next = new Map(this.verdicts)
    for (const v of saved) {
      if (!next.has(v.ply) && !queued.has(v.ply)) next.set(v.ply, v)
    }
    this.verdicts = next
    this.changed()
  }

  /** Drops everything. */
  reset(): void {
    this.discard(Number.MIN_SAFE_INTEGER)
  }

  /** After an engine error, re-runs the grade at the head of the queue. */
  retry(): void {
    if (!this.hasError) return
    this.hasError = false
    this.changed()
    this.drainIfNeeded()
  }

  private drainIfNeeded(): void {
    if (this.drainTask || this.hasError || this.queue.length === 0) return
    const task = new AbortController()
    this.drainTask = task
    void this.drain(task)
  }

  private async drain(task: AbortController): Promise<void> {
    while (this.queue.length > 0) {
      const job = this.queue[0]
      let verdict: Verdict | undefined
      let error: unknown
      try {
        verdict = await this.grade(job, task.signal)
      } catch (e) {
        error = e
      }
      if (job.generation !== this.generation || task.signal.aborted) return
      if (verdict) {
        this.verdicts = new Map(this.verdicts).set(job.ply, verdict)
        this.setQueue(this.queue.slice(1))
      } else {
        this.drainTask = undefined
        if (!(error instanceof EngineCancelled)) this.hasError = true
        this.changed()
        return
      }
    }
    this.drainTask = undefined
  }

  private async grade(job: Job, signal: AbortSignal): Promise<Verdict> {
    const before = await this.engine.analyze(
      { startFen: this.startFen, moves: job.historyBefore, depth: this.depth, multiPV: 2 }, signal)
    const after = await this.engine.analyze(
      { startFen: this.startFen, moves: [...job.historyBefore, job.uci], depth: this.depth, multiPV: 2 }, signal)
    return classifyPlayed({
      fenBefore: job.fenBefore, fenAfter: job.fenAfter, playedUci: job.uci, playedSan: job.san,
      mover: job.mover, ply: job.ply, before, after,
    })
  }
}
