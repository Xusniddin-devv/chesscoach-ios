// Port of ChessCore/Display/BoardGeometry.swift. Maps squares to rects (and points back to
// squares) for a square board of `side` points. Origin top-left; White orientation puts a1
// bottom-left, Black puts h8 bottom-left.
import { fileNumber, rankValue, squareAt, type Color, type Square } from '../rules/Rules'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export const BoardGeometry = {
  rect(square: Square, orientation: Color, side: number): Rect {
    const cell = side / 8
    const file = fileNumber(square) - 1
    const rank = rankValue(square) - 1
    const column = orientation === 'w' ? file : 7 - file
    const row = orientation === 'w' ? 7 - rank : rank
    return { x: column * cell, y: row * cell, width: cell, height: cell }
  },

  square(point: { x: number; y: number }, orientation: Color, side: number): Square | undefined {
    if (!(side > 0) || point.x < 0 || point.y < 0 || point.x >= side || point.y >= side) return undefined
    const cell = side / 8
    const column = Math.min(Math.trunc(point.x / cell), 7)
    const row = Math.min(Math.trunc(point.y / cell), 7)
    const file = orientation === 'w' ? column : 7 - column
    const rank = orientation === 'w' ? 7 - row : row
    return squareAt(file + 1, rank + 1)
  },
}
