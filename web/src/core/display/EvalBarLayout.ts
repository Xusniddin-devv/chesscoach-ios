// Port of ChessCore/Display/EvalBarLayout.swift. The light segment always represents White.
import { winPercent } from '../analysis/EvalMath'
import type { Color } from '../rules/Rules'

export const EvalBarLayout = {
  /** Fraction of the bar filled by White (win percentage / 100). */
  whiteFraction(whiteCp: number): number {
    return winPercent(whiteCp) / 100
  },
  /** White's segment sits at the bottom when White is at the bottom of the board. */
  whiteAnchoredAtBottom(orientation: Color): boolean {
    return orientation === 'w'
  },
}
