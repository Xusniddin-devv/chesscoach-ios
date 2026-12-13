// Port of ChessCore/Puzzles/Puzzle.swift: a tactic in the Lichess puzzle format.
//
// `fen` is the position before the setup move. When `hasSetupMove` is true (every Lichess
// puzzle), `moves[0]` is the opponent's move that creates the puzzle and is played
// automatically; after it the solver and the opponent alternate, the solver first. Blunder
// puzzles may have no setup move: then the solver moves first from `fen`.
import { Rules, opposite, type Color } from '../rules/Rules'

export interface Puzzle {
  id: string
  fen: string
  moves: string[]
  rating: number
  themes: string[]
  hasSetupMove: boolean
  /**
   * Own-mistake puzzles: only the key move is checked; the rest of `moves` is demonstrated,
   * never required. Bank puzzles keep their full lines (false).
   */
  endsAfterKeyMove: boolean
}

export function makePuzzle(p: {
  id: string
  fen: string
  moves: string[]
  rating: number
  themes: string[]
  hasSetupMove?: boolean
  endsAfterKeyMove?: boolean
}): Puzzle {
  return { ...p, hasSetupMove: p.hasSetupMove ?? true, endsAfterKeyMove: p.endsAfterKeyMove ?? false }
}

/** Index in `moves` of the solver's first move. */
export function firstSolverIndex(p: Puzzle): number {
  return p.hasSetupMove ? 1 : 0
}

/** The position the solver faces. */
export function solvingFen(p: Puzzle): string | undefined {
  return p.hasSetupMove ? Rules.fen(p.fen, p.moves.slice(0, 1)) : p.fen
}

/** The side the solver plays. */
export function solverColor(p: Puzzle): Color {
  const stm: Color = p.fen.split(' ')[1] === 'b' ? 'b' : 'w'
  return p.hasSetupMove ? opposite(stm) : stm
}

/**
 * Safe to serve: there is a solver move, and every move is legal in turn from `fen`. A puzzle
 * that fails this is dropped, never shown.
 */
export function isServable(p: Puzzle): boolean {
  const first = firstSolverIndex(p)
  const solving = solvingFen(p)
  if (p.moves.length <= first || solving === undefined || Rules.apply(p.moves[first], solving) === undefined) return false
  return Rules.fen(p.fen, p.moves) !== undefined
}

/** Number of moves the solver has to find. */
export function solverMoveCount(p: Puzzle): number {
  return p.endsAfterKeyMove ? 1 : Math.trunc((p.moves.length - firstSolverIndex(p) + 1) / 2)
}

/** Lenient decode like the Swift `init(from:)`; throws when id, fen or moves are missing. */
export function decodePuzzle(json: unknown): Puzzle {
  if (json === null || typeof json !== 'object') throw new Error('puzzle')
  const o = json as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.fen !== 'string') throw new Error('puzzle')
  if (!Array.isArray(o.moves) || !o.moves.every((m) => typeof m === 'string')) throw new Error('puzzle moves')
  return {
    id: o.id,
    fen: o.fen,
    moves: [...(o.moves as string[])],
    rating: typeof o.rating === 'number' && Number.isInteger(o.rating) ? o.rating : 0,
    themes: Array.isArray(o.themes) ? o.themes.filter((t): t is string => typeof t === 'string') : [],
    hasSetupMove: typeof o.hasSetupMove === 'boolean' ? o.hasSetupMove : true,
    endsAfterKeyMove: typeof o.endsAfterKeyMove === 'boolean' ? o.endsAfterKeyMove : false,
  }
}
