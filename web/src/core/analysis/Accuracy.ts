// Port of ChessCore/Analysis/Accuracy.swift (web-rules.md "Accuracy").
import type { Color } from '../rules/Rules'

/** JS `Math.round`: ties round toward +infinity (Swift `(x + 0.5).rounded(.down)`). */
function jsRound(x: number): number {
  return Math.floor(x + 0.5)
}

function populationStdDev(values: number[]): number {
  if (values.length === 0) return 0
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const variance = values.reduce((a, v) => a + (v - mean) * (v - mean), 0) / values.length
  return Math.sqrt(variance)
}

/**
 * Per-game, per-color accuracy. `whiteWin[i]` is White's win % at position i; `movers[i]` made
 * the move from position i to i+1, so `whiteWin.length == movers.length + 1`. A color with no
 * moves scores 100.
 */
export function gameAccuracy(whiteWin: number[], movers: Color[]): { white: number; black: number } {
  const window = Math.trunc(Math.min(Math.max(jsRound(whiteWin.length / 10), 2), 8))

  const accuracy = (color: Color): number => {
    let sumAccW = 0
    let sumW = 0
    let sumWOverAcc = 0
    movers.forEach((mover, i) => {
      if (mover !== color) return
      const before = color === 'w' ? whiteWin[i] : 100 - whiteWin[i]
      const after = color === 'w' ? whiteWin[i + 1] : 100 - whiteWin[i + 1]
      const acc = Math.min(Math.max(103.1668 * Math.exp(-0.04354 * Math.max(0, before - after)) - 3.1669, 0), 100)
      const slice = whiteWin.slice(Math.max(0, i + 1 - window), Math.min(i + 2, whiteWin.length))
      const weight = Math.min(Math.max(populationStdDev(slice), 0.5), 12)
      sumAccW += acc * weight
      sumW += weight
      sumWOverAcc += weight / Math.max(acc, 1)
    })
    if (!(sumW > 0)) return 100
    const arithmetic = sumAccW / sumW
    const harmonic = sumW / sumWOverAcc
    return jsRound(((arithmetic + harmonic) / 2) * 10) / 10
  }

  return { white: accuracy('w'), black: accuracy('b') }
}
