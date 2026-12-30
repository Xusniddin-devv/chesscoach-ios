// Port of App/Board/ArrowOverlay.swift's arrow outline, in square units (one square = 1).
import { BoardGeometry } from '../../core/display/BoardGeometry'
import type { Color, Square } from '../../core/rules/Rules'

/** Width of the rounded stroke drawn over the outline (adds half of it all round). */
export const ARROW_ROUNDING = 0.06

/** Outline points of a straight arrow from the centre of `from` with its tip on the centre of `to`. */
export function arrowPoints(from: Square, to: Square, orientation: Color): [number, number][] {
  const a = centre(from, orientation)
  const b = centre(to, orientation)
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (length === 0) return []
  const d = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  const n = [-d[1], d[0]]
  const r = ARROW_ROUNDING
  const shaft = 0.2 - r
  const headLength = 0.42 - r
  const headWidth = 0.52 - r
  const tip: [number, number] = [b[0] - (d[0] * r) / 2, b[1] - (d[1] * r) / 2]
  const base: [number, number] = [tip[0] - d[0] * headLength, tip[1] - d[1] * headLength]
  const p = (o: [number, number], across: number): [number, number] => [o[0] + n[0] * across, o[1] + n[1] * across]
  return [p(a, shaft / 2), p(base, shaft / 2), p(base, headWidth / 2), tip, p(base, -headWidth / 2), p(base, -shaft / 2), p(a, -shaft / 2)]
}

function centre(square: Square, orientation: Color): [number, number] {
  const r = BoardGeometry.rect(square, orientation, 8)
  return [r.x + 0.5, r.y + 0.5]
}
