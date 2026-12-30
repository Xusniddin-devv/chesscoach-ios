// Port of ChessCore/Setup/BoardSetup.swift.
import { Position, Rules, type Color, type PieceKind, type Square } from '../rules/Rules'

/** A piece without a square: what the position editor's tray holds and places. */
export interface SetupPiece {
  color: Color
  kind: PieceKind
}

export function setupPiece(color: Color, kind: PieceKind): SetupPiece {
  return { color, kind }
}

export function sameSetupPiece(a: SetupPiece | undefined, b: SetupPiece | undefined): boolean {
  return a !== undefined && b !== undefined && a.color === b.color && a.kind === b.kind
}

/** FEN letter: upper case for White. */
export function fenLetter(p: SetupPiece): string {
  return p.color === 'w' ? p.kind.toUpperCase() : p.kind
}

/** The tray's order: king first, pawn last. */
export const TRAY_KINDS: readonly PieceKind[] = ['k', 'q', 'r', 'b', 'n', 'p']

/** One castling right, as in FEN. */
export type CastlingRight = 'K' | 'Q' | 'k' | 'q'
export const ALL_CASTLING_RIGHTS: readonly CastlingRight[] = ['K', 'Q', 'k', 'q']

export function castlingColor(r: CastlingRight): Color {
  return r === 'K' || r === 'Q' ? 'w' : 'b'
}

/** The king square this right needs. */
export function castlingKingSquare(r: CastlingRight): Square {
  return castlingColor(r) === 'w' ? 'e1' : 'e8'
}

/** The rook square this right needs. */
export function castlingRookSquare(r: CastlingRight): Square {
  switch (r) {
    case 'K':
      return 'h1'
    case 'Q':
      return 'a1'
    case 'k':
      return 'h8'
    case 'q':
      return 'a8'
  }
}

/**
 * The position editor's board: pieces on squares, side to move and castling rights, with no
 * move history (en passant is never set, clocks start at 0 / 1).
 *
 * Castling rights the pieces can't support (king or rook off its home square) are kept as the
 * user's choice but left out of `setupFen`: moving the rook back turns the right on again.
 * A value type in Swift: copy with `cloneSetup` before changing.
 */
export interface BoardSetup {
  pieces: Partial<Record<Square, SetupPiece>>
  sideToMove: Color
  castling: Set<CastlingRight>
}

export function makeSetup(init: Partial<BoardSetup> = {}): BoardSetup {
  return { pieces: { ...(init.pieces ?? {}) }, sideToMove: init.sideToMove ?? 'w', castling: new Set(init.castling ?? []) }
}

export function cloneSetup(s: BoardSetup): BoardSetup {
  return makeSetup(s)
}

/** From a FEN's first three fields; undefined when it does not parse. */
export function setupFromFen(fen: string): BoardSetup | undefined {
  const position = Position.parse(fen)
  if (!position) return undefined
  const pieces: Partial<Record<Square, SetupPiece>> = {}
  for (const p of position.pieces) pieces[p.square] = setupPiece(p.color, p.kind)
  const fields = fen.split(' ').filter((f) => f.length > 0)
  const rights = fields.length > 2 ? fields[2] : '-'
  const castling = new Set<CastlingRight>()
  for (const c of rights) if ((ALL_CASTLING_RIGHTS as readonly string[]).includes(c)) castling.add(c as CastlingRight)
  return makeSetup({ pieces, sideToMove: position.sideToMove, castling })
}

/** Rights whose king and rook stand on their home squares. */
export function availableCastling(s: BoardSetup): Set<CastlingRight> {
  return new Set(
    ALL_CASTLING_RIGHTS.filter(
      (r) =>
        sameSetupPiece(s.pieces[castlingKingSquare(r)], setupPiece(castlingColor(r), 'k')) &&
        sameSetupPiece(s.pieces[castlingRookSquare(r)], setupPiece(castlingColor(r), 'r')),
    ),
  )
}

/** The rights that go into the FEN: chosen and possible. */
export function effectiveCastling(s: BoardSetup): Set<CastlingRight> {
  const available = availableCastling(s)
  return new Set([...s.castling].filter((r) => available.has(r)))
}

function placed(s: BoardSetup): SetupPiece[] {
  return Object.values(s.pieces).filter((p): p is SetupPiece => p !== undefined)
}

export function countColor(s: BoardSetup, color: Color): number {
  return placed(s).filter((p) => p.color === color).length
}

export function countPiece(s: BoardSetup, piece: SetupPiece): number {
  return placed(s).filter((p) => sameSetupPiece(p, piece)).length
}

/** Full FEN: placement, side, castling, no en passant, clocks 0 1. */
export function setupFen(s: BoardSetup): string {
  const ranks: string[] = []
  for (let rank = 8; rank >= 1; rank--) {
    let row = ''
    let empty = 0
    for (const file of 'abcdefgh') {
      const piece = s.pieces[`${file}${rank}`]
      if (piece) {
        if (empty > 0) {
          row += String(empty)
          empty = 0
        }
        row += fenLetter(piece)
      } else {
        empty += 1
      }
    }
    if (empty > 0) row += String(empty)
    ranks.push(row)
  }
  const effective = effectiveCastling(s)
  const rights = ALL_CASTLING_RIGHTS.filter((r) => effective.has(r)).join('')
  return `${ranks.join('/')} ${s.sideToMove === 'w' ? 'w' : 'b'} ${rights.length === 0 ? '-' : rights} - 0 1`
}

export const BoardSetup = {
  get start(): BoardSetup {
    return setupFromFen(Rules.startFen)!
  },
  get empty(): BoardSetup {
    return makeSetup()
  },
}
