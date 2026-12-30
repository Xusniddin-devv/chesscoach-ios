// Port of GameBoardScaffold.swift's BoardStackGeometry: where the board stack goes in a region of
// `width` × `height`: the board's side and the stack's top. `above` / `below` are the heights of
// everything over / under the board, `covered` how far a bottom card reaches into the region.
//
// Without a card the board is `width - 2 * margin` wide (less when the height runs out) and the
// free space splits evenly above and below. With a card that would cover the board, the board
// first shrinks in place by up to `preferredShrink` of its side, then the stack moves up into its
// free space, then the board shrinks the rest. `movesFirst` (Review) moves before shrinking.
export interface BoardStackInput {
  width: number
  height: number
  margin: number
  above: number
  below: number
  covered: number
  /** How much of what sits under the board the card must not cover either. */
  kept?: number
  movesFirst?: boolean
}

export const PREFERRED_SHRINK = 0.08

export function boardStackGeometry(i: BoardStackInput): { top: number; side: number } {
  const kept = i.kept ?? 0
  let side = Math.max(0, Math.min(i.width - 2 * i.margin, i.height - i.above - i.below))
  let top = Math.max(0, (i.height - i.above - side - i.below) / 2)
  let deficit = i.covered > 0 ? top + i.above + side + kept - (i.height - i.covered) : 0
  if (deficit > 0 && i.movesFirst) {
    const shift = Math.min(deficit, top)
    top -= shift
    side = Math.max(0, side - (deficit - shift))
  } else if (deficit > 0) {
    const shrink = Math.min(deficit, side * PREFERRED_SHRINK)
    side -= shrink
    deficit -= shrink
    const shift = Math.min(deficit, top)
    top -= shift
    deficit -= shift
    side = Math.max(0, side - deficit)
  }
  return { top, side }
}
