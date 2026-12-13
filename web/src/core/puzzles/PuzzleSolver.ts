// Port of ChessCore/Puzzles/PuzzleSolver.swift: pure state machine for solving one puzzle.
// One wrong move fails the attempt (Lichess rule); `retry()` starts over from the puzzle
// position. Any checkmate is accepted where the expected move mates.
//
// Web: a class with mutating methods (Swift's `mutating func` on a struct); `clone()` gives a
// copy for immutable UI state.
import { Rules, type AppliedMove, type Color, type Square } from '../rules/Rules'
import { firstSolverIndex, solverColor, type Puzzle } from './Puzzle'

export type PuzzleSolverStatus =
  /** The setup move has not been played yet (call `playSetup()`). */
  | 'setup'
  /** Waiting for the solver's move. */
  | 'solving'
  /** The solver's move was right; the opponent's reply is due (call `playReply()`). */
  | 'replying'
  | 'solved'
  | 'failed'

export type PuzzleOutcome =
  /** Not a legal move in this position, or not the solver's turn: nothing changed. */
  | { kind: 'illegal' }
  /** Right move; the puzzle continues with `reply`. */
  | { kind: 'correct'; reply: string }
  | { kind: 'solved' }
  | { kind: 'wrong' }

export class PuzzleSolver {
  readonly puzzle: Puzzle
  fen: string
  status: PuzzleSolverStatus
  /** Index in `puzzle.moves` of the next move to be played. */
  index: number
  lastMove: string | undefined
  /** Moves played on the board in this attempt (setup included). */
  played: string[] = []
  failures = 0
  hintUsed = false
  hintShown = false
  /** The user's wrong move in the failed attempt, if any. */
  wrongMove: string | undefined

  constructor(puzzle: Puzzle) {
    this.puzzle = puzzle
    this.fen = puzzle.fen
    this.index = 0
    this.status = puzzle.hasSetupMove ? 'setup' : 'solving'
  }

  clone(): PuzzleSolver {
    const c = new PuzzleSolver(this.puzzle)
    Object.assign(c, this, { played: [...this.played] })
    return c
  }

  get solverColor(): Color {
    return solverColor(this.puzzle)
  }

  /** The move the solver is expected to play now. */
  get expectedMove(): string | undefined {
    return this.status === 'solving' || this.status === 'failed' ? this.puzzle.moves[this.index] : undefined
  }

  /** `expectedMove` in SAN, from the position it is played in (after a failure: the step that went wrong). */
  get expectedSan(): string | undefined {
    const move = this.expectedMove
    if (move === undefined) return undefined
    const fen = Rules.fen(this.puzzle.fen, this.status === 'failed' ? this.played.slice(0, -1) : this.played)
    if (fen === undefined) return undefined
    return Rules.apply(move, fen)?.san
  }

  /** The failed attempt went wrong on the puzzle's first solver move (the key move). */
  get failedOnKeyMove(): boolean {
    return this.status === 'failed' && this.index === firstSolverIndex(this.puzzle)
  }

  /** Hint: the from-square of the expected move. */
  get hintSquare(): Square | undefined {
    const move = this.expectedMove
    if (!this.hintShown || move === undefined) return undefined
    return move.slice(0, 2)
  }

  /** Solved on the first attempt without a hint: the SRS "success". */
  get solvedClean(): boolean {
    return this.status === 'solved' && this.failures === 0 && !this.hintUsed
  }

  /** Plays the opponent's setup move; returns it, or undefined when there is none to play. */
  playSetup(): string | undefined {
    const move = this.puzzle.moves[0]
    if (this.status !== 'setup' || move === undefined || !this.advance(move)) return undefined
    this.status = 'solving'
    return move
  }

  submit(uci: string): PuzzleOutcome {
    const expected = this.puzzle.moves[this.index]
    if (this.status !== 'solving' || expected === undefined) return { kind: 'illegal' }
    const applied = Rules.apply(uci, this.fen)
    if (!applied) return { kind: 'illegal' }
    if (uci === expected || this.isAlternativeMate(applied, expected)) {
      this.advanceApplied(uci, applied)
      if (uci !== expected || this.index >= this.puzzle.moves.length || this.puzzle.endsAfterKeyMove) {
        this.status = 'solved'
        return { kind: 'solved' }
      }
      this.status = 'replying'
      return { kind: 'correct', reply: this.puzzle.moves[this.index] }
    }
    // A wrong move is shown on the board, so the failure is visible; retry undoes it.
    this.advanceApplied(uci, applied)
    this.wrongMove = uci
    this.failures += 1
    this.status = 'failed'
    this.index -= 1
    return { kind: 'wrong' }
  }

  /** Plays the opponent's reply after a correct move; returns it. */
  playReply(): string | undefined {
    const move = this.puzzle.moves[this.index]
    if (this.status !== 'replying' || move === undefined || !this.advance(move)) return undefined
    this.status = this.index >= this.puzzle.moves.length ? 'solved' : 'solving'
    this.hintShown = false
    return move
  }

  /** After solving an own-mistake puzzle: plays the next engine-line move as a demonstration. */
  playDemo(): string | undefined {
    const move = this.puzzle.moves[this.index]
    if (this.status !== 'solved' || !this.puzzle.endsAfterKeyMove || move === undefined || !this.advance(move)) return undefined
    return move
  }

  showHint(): void {
    if (this.status !== 'solving') return
    this.hintShown = true
    this.hintUsed = true
  }

  /** Starts the attempt over from the position the solver faces (setup already played). */
  retry(): void {
    const keepFailures = this.failures
    const keepHint = this.hintUsed
    this.fen = this.puzzle.fen
    this.index = 0
    this.status = this.puzzle.hasSetupMove ? 'setup' : 'solving'
    this.lastMove = undefined
    this.played = []
    this.hintShown = false
    this.wrongMove = undefined
    this.playSetup()
    this.failures = keepFailures
    this.hintUsed = keepHint
  }

  private isAlternativeMate(applied: AppliedMove, expected: string): boolean {
    const expectedApplied = Rules.apply(expected, this.fen)
    if (!expectedApplied) return false
    if (Rules.state(expectedApplied.fenAfter, [], expectedApplied.fenAfter).kind !== 'checkmate') return false
    return Rules.state(applied.fenAfter, [], applied.fenAfter).kind === 'checkmate'
  }

  private advance(uci: string): boolean {
    const applied = Rules.apply(uci, this.fen)
    if (!applied) return false
    return this.advanceApplied(uci, applied)
  }

  private advanceApplied(uci: string, applied: AppliedMove): boolean {
    this.fen = applied.fenAfter
    this.lastMove = uci
    this.played.push(uci)
    this.index += 1
    return true
  }
}
