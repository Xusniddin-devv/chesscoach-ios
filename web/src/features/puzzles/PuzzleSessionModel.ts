// Port of App/Features/Puzzles/PuzzleSessionModel.swift: wraps `PuzzleSolver`, keeps the piece
// tracker in step, plays the setup move and the replies with a short delay, and records outcomes
// (SRS + streak + puzzle rating).
import type { MoveClass } from '../../core/analysis/MoveClass'
import { PieceTracker } from '../../core/display/PieceTracker'
import { PlayerProfile } from '../../core/play/PlayerProfile'
import { isServable, makePuzzle, firstSolverIndex, type Puzzle } from '../../core/puzzles/Puzzle'
import { PuzzleBank } from '../../core/puzzles/PuzzleBank'
import { PuzzleRating } from '../../core/puzzles/PuzzleRating'
import { PuzzleSolver } from '../../core/puzzles/PuzzleSolver'
import { START_FEN, type Color, type Square } from '../../core/rules/Rules'
import { readPref, writePref } from '../../data/prefsStore'
import { recordActivity, recordLateSolve, recordOutcome } from '../../data/training'
import type { BoardArrow } from '../../ui/board/Board'
import { Observable } from '../../ui/observable'

export type PuzzleSessionKind = 'daily' | 'practice' | 'review'

/** What the solver screen plays (router state: plain data). */
export interface PuzzleSessionSetup {
  kind: PuzzleSessionKind
  title: string
  puzzles: Puzzle[]
  /** Puzzle id → "bank" | "blunder" (missing = "bank"). */
  sources: Record<string, 'bank' | 'blunder'>
  /** The theme the player chose (practice by theme, Fix it); else the puzzle's own. */
  theme?: string
}

/** Puzzles whose line isn't playable from their position are dropped here, the one door every session goes through. */
export function makeSessionSetup(kind: PuzzleSessionKind, title: string, puzzles: Puzzle[], sources: Record<string, 'bank' | 'blunder'> = {}, theme?: string): PuzzleSessionSetup {
  const kept = puzzles.filter((p) => {
    if (isServable(p)) return true
    console.warn(`Dropped unplayable puzzle ${p.id} (${sources[p.id] ?? 'bank'}): ${p.moves.join(' ')} from ${p.fen}`)
    return false
  })
  const setup: PuzzleSessionSetup = { kind, title, puzzles: kept, sources }
  if (theme !== undefined) setup.theme = theme
  return setup
}

export function isPuzzleSessionSetup(x: unknown): x is PuzzleSessionSetup {
  const o = x as PuzzleSessionSetup | null
  return !!o && typeof o === 'object' && Array.isArray(o.puzzles) && typeof o.title === 'string'
}

const SETUP_DELAY = 550
const REPLY_DELAY = 420

/** The player's puzzle rating (Elo from first outcomes), seeded from the practice level. */
export function puzzlePlayerRating(): number {
  return readPref('puzzles.elo') ?? readPref('puzzles.rating') ?? PlayerProfile.defaultRating
}

const sq = (uci: string, at: number): Square => uci.slice(at, at + 2)

export class PuzzleSessionModel extends Observable {
  readonly setup: PuzzleSessionSetup
  index = 0
  solver: PuzzleSolver
  tracker: PieceTracker
  showingSolution = false
  /** Every puzzle in the queue has been played. */
  finished = false
  solvedCount = 0
  /** The first outcome of each puzzle in the queue (undefined: not finished yet), for the bar. */
  outcomes: (boolean | undefined)[]
  /** The puzzle rating change from this puzzle's first outcome (undefined for own-mistake puzzles). */
  ratingDelta: number | undefined

  private recorded = false
  private generation = 0
  private timers = new Set<ReturnType<typeof setTimeout>>()

  constructor(setup: PuzzleSessionSetup) {
    super()
    this.setup = setup
    const first = setup.puzzles[0] ?? makePuzzle({ id: '', fen: START_FEN, moves: [], rating: 0, themes: [] })
    this.solver = new PuzzleSolver(first)
    this.tracker = PieceTracker.fromFen(first.fen)
    this.outcomes = setup.puzzles.map(() => undefined)
  }

  get puzzle(): Puzzle {
    return this.solver.puzzle
  }
  get isLast(): boolean {
    return this.index >= this.setup.puzzles.length - 1
  }
  get orientation(): Color {
    return this.solver.solverColor
  }
  get interactive(): boolean {
    return this.solver.status === 'solving'
  }
  get lastMove(): { from: Square; to: Square } | undefined {
    const m = this.solver.lastMove
    return m ? { from: sq(m, 0), to: sq(m, 2) } : undefined
  }
  get squareTint(): Record<Square, `var(${string})`> {
    const tint: Record<Square, `var(${string})`> = {}
    const hint = this.solver.hintSquare
    if (hint) tint[hint] = 'var(--color-accent)'
    if (this.solver.status === 'failed' && this.solver.wrongMove) tint[sq(this.solver.wrongMove, 2)] = 'var(--color-danger)'
    return tint
  }
  /** From the player's own game (vs a bank puzzle). */
  get isOwnMistake(): boolean {
    return this.setup.sources[this.puzzle.id] === 'blunder'
  }
  get isOver(): boolean {
    return this.solver.status === 'solved' || this.solver.status === 'failed'
  }
  /** The solving move gets Best (Brilliant for a clean solve well above the player's rating), a wrong move gets Mistake. */
  get badges(): Partial<Record<Square, MoveClass>> {
    const s = this.solver
    if (s.status === 'solved') {
      const key = firstSolverIndex(this.puzzle)
      const move = this.puzzle.endsAfterKeyMove && key < s.played.length ? s.played[key] : s.lastMove
      if (!move) return {}
      const brilliant = s.solvedClean && !this.isOwnMistake && this.puzzle.rating >= puzzlePlayerRating() + 200
      return { [sq(move, 2)]: brilliant ? 'brilliant' : 'best' }
    }
    if (s.status === 'failed' && s.wrongMove) return { [sq(s.wrongMove, 2)]: 'mistake' }
    return {}
  }
  /** The task in the puzzle's own words: the chosen theme, else its first practice theme. */
  get theme(): string | undefined {
    return this.setup.theme ?? PuzzleBank.practiceThemes.find((t) => this.puzzle.themes.includes(t))
  }
  get arrows(): BoardArrow[] {
    const move = this.solver.expectedMove
    if (!this.showingSolution || !move) return []
    return [{ from: sq(move, 0), to: sq(move, 2), color: 'var(--color-accent)' }]
  }

  // MARK: Flow

  start(): void {
    this.load(0)
  }

  dispose(): void {
    this.generation += 1
    for (const t of this.timers) clearTimeout(t)
    this.timers.clear()
  }

  move = (uci: string): boolean => {
    const before = this.solver.fen
    const outcome = this.solver.submit(uci)
    switch (outcome.kind) {
      case 'illegal':
        return false
      case 'correct': {
        this.tracker = this.tracker.apply(uci, before)
        this.later(REPLY_DELAY, () => {
          const replyBefore = this.solver.fen
          const reply = this.solver.playReply()
          if (reply) this.tracker = this.tracker.apply(reply, replyBefore)
        })
        break
      }
      case 'solved':
        this.tracker = this.tracker.apply(uci, before)
        this.solvedCount += 1
        void this.record(true)
        this.playDemo()
        break
      case 'wrong':
        this.tracker = this.tracker.apply(uci, before)
        void this.record(false)
        break
    }
    this.changed()
    return true
  }

  hint(): void {
    this.solver.showHint()
    this.changed()
  }

  showSolution(): void {
    this.showingSolution = true
    this.changed()
  }

  retry(): void {
    this.generation += 1
    this.showingSolution = false
    this.solver.retry()
    this.tracker = PieceTracker.fromFen(this.solver.fen)
    this.changed()
  }

  next(): void {
    if (this.isLast) {
      this.finished = true
      this.changed()
    } else {
      this.load(this.index + 1)
    }
  }

  // MARK: Private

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

  /** Own-mistake puzzles end at the key move; the engine's line after it plays out on its own. */
  private playDemo(): void {
    if (!this.puzzle.endsAfterKeyMove) return
    const step = () => {
      const before = this.solver.fen
      const move = this.solver.playDemo()
      if (!move) return
      this.tracker = this.tracker.apply(move, before)
      this.later(REPLY_DELAY, step)
    }
    this.later(REPLY_DELAY, step)
  }

  private scheduleSetup(): void {
    this.later(SETUP_DELAY, () => {
      const before = this.solver.fen
      const move = this.solver.playSetup()
      if (move) this.tracker = this.tracker.apply(move, before)
    })
  }

  private load(i: number): void {
    if (i < 0 || i >= this.setup.puzzles.length) {
      this.finished = true
      this.changed()
      return
    }
    this.generation += 1
    this.index = i
    this.recorded = false
    this.ratingDelta = undefined
    this.showingSolution = false
    this.solver = new PuzzleSolver(this.setup.puzzles[i])
    this.tracker = PieceTracker.fromFen(this.solver.fen)
    this.changed()
    if (this.solver.status === 'setup') this.scheduleSetup()
  }

  /** SRS sees only the first outcome of each puzzle; a solve after a retry still counts as a solve and as streak activity. */
  private async record(solved: boolean): Promise<void> {
    const id = this.puzzle.id
    if (!this.recorded) {
      this.recorded = true
      const clean = this.solver.solvedClean
      if (this.index < this.outcomes.length) this.outcomes[this.index] = solved && clean
      if (!this.isOwnMistake) {
        const before = puzzlePlayerRating()
        const after = PuzzleRating.updated(before, this.puzzle.rating, solved && clean)
        void writePref('puzzles.elo', after)
        this.ratingDelta = after - before
      }
      this.changed()
      await recordOutcome(id, this.setup.sources[id] ?? 'bank', clean, solved)
    } else if (solved) {
      await recordLateSolve(id)
    }
    if (solved) await recordActivity()
  }
}
