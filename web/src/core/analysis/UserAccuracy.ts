// Port of App/Features/Play/UserAccuracy.swift: the user's accuracy from their own verdicts only
// (bot moves are not graded).
//
// Each verdict gives the position after the user's move (`evalWhiteCp`) and, through `winDrop`,
// the position before it. The positions run before₁, after₁, before₂, after₂, …; the step from
// afterₖ to beforeₖ₊₁ is the bot's reply, so the user is scored only on their own steps.
import type { Color } from '../rules/Rules'
import { gameAccuracy } from './Accuracy'
import { winPercent } from './EvalMath'
import type { Verdict } from './Classifier'

/** Undefined when the user has no graded move. */
export function userAccuracyFromVerdicts(verdicts: readonly Verdict[], userColor: Color): number | undefined {
  const own = verdicts.filter((v) => v.mover === userColor).sort((a, b) => a.ply - b.ply)
  if (own.length === 0) return undefined
  const white = (moverWin: number) => (userColor === 'w' ? moverWin : 100 - moverWin)
  const whiteWin: number[] = []
  const movers: Color[] = []
  own.forEach((v, i) => {
    const afterWhite = winPercent(v.evalWhiteCp)
    const moverAfter = userColor === 'w' ? afterWhite : 100 - afterWhite
    if (i > 0) movers.push(userColor === 'w' ? 'b' : 'w')
    whiteWin.push(white(moverAfter + v.winDrop), afterWhite)
    movers.push(userColor)
  })
  const result = gameAccuracy(whiteWin, movers)
  return userColor === 'w' ? result.white : result.black
}
