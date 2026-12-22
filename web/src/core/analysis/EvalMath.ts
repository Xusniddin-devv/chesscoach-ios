// Port of ChessCore/Analysis/EvalMath.swift.
import type { Score } from '../engine/EngineTypes'
import type { Color } from '../rules/Rules'

/**
 * White-relative centipawns for a UCI score. `sideToMove` is the side to move in the position
 * the score was reported for. Mates map to ±(10000 − 10·N). `mate 0` means the side to move is
 * already checkmated, so it maps to −10000 from that side's view (web-rules.md "Score").
 */
export function toCp(score: Score, sideToMove: Color): number {
  let v: number
  if (score.mate !== undefined && score.mate !== null) {
    const mate = score.mate
    v = mate === 0 ? -10000 : (mate > 0 ? 1 : -1) * (10000 - 10 * Math.abs(mate))
  } else {
    v = score.cp ?? 0
  }
  return sideToMove === 'w' ? v : -v
}

/** White win percentage for a White-relative centipawn value. Clamped to ±1500 cp. */
export function winPercent(whiteCp: number): number {
  const clamped = Math.min(Math.max(whiteCp, -1500), 1500)
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1)
}
