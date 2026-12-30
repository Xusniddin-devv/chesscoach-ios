// Port of ChessCore/Display/PieceTracker.swift: pieces with stable ids across moves so views can
// animate them. Immutable: `apply` returns a new tracker (Swift's mutating func on a struct).
import { Position, Rules, fileNumber, rankValue, type Piece, type Square } from '../rules/Rules'

export interface TrackedPiece {
  id: number
  piece: Piece
  square: Square
}

export class PieceTracker {
  readonly pieces: readonly TrackedPiece[]

  private constructor(pieces: readonly TrackedPiece[]) {
    this.pieces = pieces
  }

  static fromFen(fen: string): PieceTracker {
    const found = Position.parse(fen)?.pieces ?? []
    return new PieceTracker(found.map((p, i) => ({ id: i, piece: { ...p }, square: p.square })))
  }

  /** Applies `uci`, played from `fenBefore`. An illegal move returns the tracker unchanged. */
  apply(uci: string, fenBefore: string): PieceTracker {
    const applied = Rules.apply(uci, fenBefore)
    if (!applied) return this
    const from = uci.slice(0, 2)
    const to = uci.slice(2, 4)
    if (!this.pieces.some((p) => p.square === from)) return this
    let pieces = this.pieces.map((p) => ({ ...p, piece: { ...p.piece } }))

    if (applied.isEnPassant) {
      // The captured pawn sits beside the destination, on the mover's starting rank.
      const victim = `${to[0]}${rankValue(from)}`
      pieces = pieces.filter((p) => p.square !== victim)
    } else if (applied.isCapture) {
      pieces = pieces.filter((p) => p.square !== to)
    }
    const i = pieces.findIndex((p) => p.square === from)
    if (i < 0) return this

    if (applied.isCastle) {
      const kingside = fileNumber(to) > fileNumber(from)
      const rookFrom = `${kingside ? 'h' : 'a'}${rankValue(from)}`
      const rookTo = `${kingside ? 'f' : 'd'}${rankValue(from)}`
      const r = pieces.findIndex((p) => p.square === rookFrom)
      if (r >= 0) {
        pieces[r].square = rookTo
        pieces[r].piece.square = rookTo
      }
    }
    pieces[i].square = to
    pieces[i].piece.square = to
    if (applied.promotion) pieces[i].piece.kind = applied.promotion
    return new PieceTracker(pieces)
  }
}
