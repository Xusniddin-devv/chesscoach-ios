// Port of ChessCore/Puzzles/PuzzleRating.swift: Elo against the puzzle's rating, from the
// first outcome of each puzzle only (a retry or a hint never earns points back).
import { roundHalfAway } from '../util'

export interface PuzzleRatingApi {
  readonly k: number
  /** Points won (positive) or lost (negative) for one outcome. */
  delta(player: number, puzzle: number, solved: boolean): number
  updated(player: number, puzzle: number, solved: boolean): number
}

export const PuzzleRating: PuzzleRatingApi = {
  k: 24,
  delta(player, puzzle, solved) {
    const expected = 1 / (1 + Math.pow(10, (puzzle - player) / 400))
    const change = PuzzleRating.k * ((solved ? 1 : 0) - expected)
    return Math.trunc(roundHalfAway(change))
  },
  updated(player, puzzle, solved) {
    return Math.min(Math.max(player + PuzzleRating.delta(player, puzzle, solved), 100), 3000)
  },
}
