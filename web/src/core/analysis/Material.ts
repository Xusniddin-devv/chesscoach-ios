// Port of ChessCore/Analysis/Material.swift.
import { Position, Rules, isSquare, fileNumber, opposite, type Color, type PieceKind, type Square } from '../rules/Rules'

export function pieceValue(kind: PieceKind): number {
  switch (kind) {
    case 'p': return 1
    case 'n':
    case 'b': return 3
    case 'r': return 5
    case 'q': return 9
    case 'k': return 100
  }
}

/** [from, to] of a UCI move, or undefined when malformed. */
export function uciSquares(uci: string): [Square, Square] | undefined {
  if (uci.length !== 4 && uci.length !== 5) return undefined
  const from = uci.slice(0, 2)
  const to = uci.slice(2, 4)
  if (!isSquare(from) || !isSquare(to)) return undefined
  return [from, to]
}

function targetSquare(uci: string): Square | undefined {
  return uciSquares(uci)?.[1]
}

/**
 * Whether the piece the mover just placed on its target square can be captured for less than
 * it is worth (or cannot be defended at all).
 */
export function isEnPrise(fenAfter: string, uci: string, mover: Color): boolean {
  const to = targetSquare(uci)
  if (to === undefined) return false
  const position = Position.parse(fenAfter)
  const piece = position?.piece(to)
  if (!position || !piece || piece.color !== mover) return false
  const attackers = Rules.attackers(to, opposite(mover), position)
  const values = attackers
    .map((s) => position.piece(s)?.kind)
    .filter((k): k is PieceKind => k !== undefined)
    .map(pieceValue)
  if (values.length === 0) return false
  const cheapestAttacker = Math.min(...values)
  const defenders = Rules.attackers(to, mover, position)
  return defenders.length === 0 || cheapestAttacker < pieceValue(piece.kind)
}

/** Material value captured by `uci` in `fenBefore` (en passant counts as a pawn). */
export function capturedValue(fenBefore: string, uci: string): number {
  const squares = uciSquares(uci)
  const position = Position.parse(fenBefore)
  if (!squares || !position) return 0
  const [from, to] = squares
  const target = position.piece(to)
  if (target) return pieceValue(target.kind)
  const mover = position.piece(from)
  if (mover && mover.kind === 'p' && fileNumber(from) !== fileNumber(to)) return 1
  return 0
}

/** A move is a sacrifice when the moved piece is en prise and worth more than what it captured. */
export function isSacrifice(fenBefore: string, fenAfter: string, uci: string, mover: Color): boolean {
  const to = targetSquare(uci)
  if (to === undefined) return false
  const piece = Position.parse(fenAfter)?.piece(to)
  if (!piece) return false
  return isEnPrise(fenAfter, uci, mover) && pieceValue(piece.kind) > capturedValue(fenBefore, uci)
}
