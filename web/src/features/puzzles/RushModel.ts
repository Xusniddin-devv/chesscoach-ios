// One run of Puzzle Rush (three minutes, three strikes) or of a friend's puzzle set (no clock, one
// try each): the queue, the solver of the puzzle on the board, and the results. A solve moves on
// at once; a wrong move stays on the board a moment, counts as a strike and moves on. Nothing
// here touches the SRS or the puzzle rating: a rush is its own game.
import { PieceTracker } from '../../core/display/PieceTracker'
import type { Puzzle } from '../../core/puzzles/Puzzle'
import { rushIsOver, rushScore, rushStrikes, type RushResult } from '../../core/puzzles/PuzzleRush'
import { PuzzleSolver } from '../../core/puzzles/PuzzleSolver'
import type { Color, Square } from '../../core/rules/Rules'
import { Observable } from '../../ui/observable'

const SETUP_DELAY = 320
const REPLY_DELAY = 260
const NEXT_AFTER_SOLVE = 380
const NEXT_AFTER_MISS = 900

export type RushPhase = 'ready' | 'playing' | 'over'

export class RushModel extends Observable {
  readonly queue: Puzzle[]
  readonly timeLimitMs: number | undefined
  readonly maxStrikes: number | undefined
  phase: RushPhase = 'ready'
  index = 0
  solver: PuzzleSolver
  tracker: PieceTracker
  results: RushResult[] = []
  /** The last outcome, for the board's flash. */
  flash: 'right' | 'wrong' | undefined
  private endsAt = 0
  private clock: ReturnType<typeof setInterval> | undefined
  private timers = new Set<ReturnType<typeof setTimeout>>()
  private generation = 0
  private readonly now: () => number

  constructor(o: { queue: Puzzle[]; timeLimitMs?: number; maxStrikes?: number; now?: () => number }) {
    super()
    this.queue = o.queue
    this.timeLimitMs = o.timeLimitMs
    this.maxStrikes = o.maxStrikes
    this.now = o.now ?? (() => Date.now())
    this.solver = new PuzzleSolver(o.queue[0])
    this.tracker = PieceTracker.fromFen(this.solver.fen)
  }

  get puzzle(): Puzzle {
    return this.solver.puzzle
  }
  get score(): number {
    return rushScore(this.results)
  }
  get strikes(): number {
    return rushStrikes(this.results)
  }
  get remainingMs(): number | undefined {
    if (this.timeLimitMs === undefined) return undefined
    if (this.phase === 'ready') return this.timeLimitMs
    return Math.max(0, this.endsAt - this.now())
  }
  get orientation(): Color {
    return this.solver.solverColor
  }
  get interactive(): boolean {
    return this.phase === 'playing' && this.solver.status === 'solving' && this.flash === undefined
  }
  get lastMove(): { from: Square; to: Square } | undefined {
    const m = this.solver.lastMove
    return m ? { from: m.slice(0, 2), to: m.slice(2, 4) } : undefined
  }
  get squareTint(): Record<Square, `var(${string})`> {
    const tint: Record<Square, `var(${string})`> = {}
    if (this.solver.status === 'failed' && this.solver.wrongMove) tint[this.solver.wrongMove.slice(2, 4)] = 'var(--color-danger)'
    if (this.solver.status === 'solved' && this.solver.lastMove) tint[this.solver.lastMove.slice(2, 4)] = 'var(--color-accent)'
    return tint
  }

  start(): void {
    if (this.phase !== 'ready') return
    this.phase = 'playing'
    if (this.timeLimitMs !== undefined) {
      this.endsAt = this.now() + this.timeLimitMs
      this.clock = setInterval(() => this.tick(), 200)
    }
    this.load(0)
  }

  dispose(): void {
    this.generation += 1
    if (this.clock) clearInterval(this.clock)
    for (const t of this.timers) clearTimeout(t)
    this.timers.clear()
  }

  /** Ends the run now (the X). */
  end(): void {
    this.finish()
  }

  move = (uci: string): boolean => {
    if (!this.interactive) return false
    const before = this.solver.fen
    const outcome = this.solver.submit(uci)
    switch (outcome.kind) {
      case 'illegal':
        return false
      case 'correct':
        this.tracker = this.tracker.apply(uci, before)
        this.later(REPLY_DELAY, () => {
          const replyBefore = this.solver.fen
          const reply = this.solver.playReply()
          if (reply) this.tracker = this.tracker.apply(reply, replyBefore)
        })
        break
      case 'solved':
        this.tracker = this.tracker.apply(uci, before)
        this.record(true)
        break
      case 'wrong':
        this.tracker = this.tracker.apply(uci, before)
        this.record(false)
        break
    }
    this.changed()
    return true
  }

  private record(solved: boolean): void {
    this.results.push({ id: this.puzzle.id, rating: this.puzzle.rating, solved })
    this.flash = solved ? 'right' : 'wrong'
    const over = rushIsOver({ results: this.results, queueLength: this.queue.length, remainingMs: this.remainingMs, maxStrikes: this.maxStrikes })
    this.later(solved ? NEXT_AFTER_SOLVE : NEXT_AFTER_MISS, () => {
      this.flash = undefined
      if (over) this.finish()
      else this.load(this.index + 1)
    })
  }

  private tick(): void {
    if (this.phase !== 'playing') return
    if ((this.remainingMs ?? 1) <= 0) this.finish()
    else this.changed()
  }

  private finish(): void {
    if (this.phase === 'over') return
    this.dispose()
    this.phase = 'over'
    this.flash = undefined
    this.changed()
  }

  private load(i: number): void {
    if (i >= this.queue.length) return this.finish()
    this.generation += 1
    this.index = i
    this.solver = new PuzzleSolver(this.queue[i])
    this.tracker = PieceTracker.fromFen(this.solver.fen)
    this.changed()
    if (this.solver.status === 'setup') {
      this.later(SETUP_DELAY, () => {
        const before = this.solver.fen
        const move = this.solver.playSetup()
        if (move) this.tracker = this.tracker.apply(move, before)
      })
    }
  }

  private later(ms: number, fn: () => void): void {
    const gen = this.generation
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      if (gen !== this.generation) return
      fn()
      this.changed()
    }, ms)
    this.timers.add(timer)
  }
}
