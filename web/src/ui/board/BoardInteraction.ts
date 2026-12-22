// Port of App/Board/BoardInteraction.swift: tap-to-move and drag-drop state, free of the DOM so
// it can be tested. `side` is the colour allowed to move; nothing is selectable when it is not
// that side's turn.
import { Position, Rules, type Color, type Square } from '../../core/rules/Rules'

export type TapResult =
  | { kind: 'selected'; square: Square; targets: Square[] }
  | { kind: 'move'; uci: string }
  | { kind: 'needsPromotion'; from: Square; to: Square }
  | { kind: 'cleared' }

export class BoardInteraction {
  selected: Square | undefined
  targets: Square[] = []

  tap(square: Square, fen: string, side: Color): TapResult {
    const position = Position.parse(fen)
    if (!position || position.sideToMove !== side) return this.clear()
    const from = this.selected
    if (from !== undefined) {
      if (square === from) return this.clear()
      if (this.targets.includes(square)) return this.play(from, square, position)
    }
    const piece = position.piece(square)
    if (piece && piece.color === side) {
      this.selected = square
      this.targets = [...new Set(Rules.legalMoves(fen).filter((u) => u.startsWith(square)).map((u) => u.slice(2, 4)))].sort()
      return { kind: 'selected', square, targets: this.targets }
    }
    return this.clear()
  }

  /** A drag released over `to`. Illegal drops leave the dragged piece selected. */
  drop(from: Square, to: Square, fen: string, side: Color): TapResult {
    if (this.selected !== from) {
      if (this.tap(from, fen, side).kind !== 'selected') return this.clear()
    }
    const position = Position.parse(fen)
    if (to === from || !this.targets.includes(to) || !position) {
      return { kind: 'selected', square: from, targets: this.targets }
    }
    return this.play(from, to, position)
  }

  clear(): TapResult {
    this.selected = undefined
    this.targets = []
    return { kind: 'cleared' }
  }

  private play(from: Square, to: Square, position: Position): TapResult {
    const piece = position.piece(from)
    this.clear()
    const lastRank = piece?.color === 'w' ? '8' : '1'
    if (piece?.kind === 'p' && to[1] === lastRank) return { kind: 'needsPromotion', from, to }
    return { kind: 'move', uci: from + to }
  }
}
