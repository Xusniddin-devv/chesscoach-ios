// Port of ChessCore/Analysis/GameSummary.swift.
import type { Verdict } from './Classifier'
import type { MoveClass } from './MoveClass'

/** The order the game-over panel lists move classes in: best news first. */
export const moveClassSummaryOrder: MoveClass[] = [
  'brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder',
]

/** How many of `verdicts` fall in each class, only classes that occur, in summary order. */
export function moveClassCounts(verdicts: Verdict[]): { moveClass: MoveClass; count: number }[] {
  return moveClassSummaryOrder
    .map((moveClass) => ({ moveClass, count: verdicts.filter((v) => v.classification === moveClass).length }))
    .filter((x) => x.count > 0)
}

/**
 * The game's turning point: the move that threw away the most winning chances (largest
 * `winDrop`, either side; ties go to the earlier move). Undefined when no move dropped at least
 * `threshold` win-percentage points.
 */
export function keyMoment(verdicts: Verdict[], threshold = 10): Verdict | undefined {
  let best: Verdict | undefined
  for (const v of verdicts) {
    if (v.winDrop < threshold) continue
    if (!best || v.winDrop > best.winDrop || (v.winDrop === best.winDrop && v.ply < best.ply)) best = v
  }
  return best
}
