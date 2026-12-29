import type { Rect } from '../../../papers/rect.ts'
import { smooth } from '../../../books/pose.ts'

/** Where the sheet leaves its case on the window. Its creases are parallel to this side of the case. */
export type FoldSide = 'right' | 'top'

/**
 * The three leaves in parts of the sheet, from the case on. The first one is the longest, so the others lie on it and don't reach the edge that stays in the
 * case.
 */
export const LEAVES = [0.36, 0.33, 0.31] as const
/** The leaves lie on each other with this distance between their fronts, in the units of a paper. */
export const LEAF_STEP = 1.3
/** The sheet unfolds when its folded leaves are clear of the case. The last hair of its way takes the longest time. */
export const CLEAR = 0.99
/** With calm motion, the sheet unfolds too, only faster. */
export const UNFOLD_SECONDS = { full: 0.6, calm: 0.2 } as const

/** Where a leaf is: along the way out of the case, toward the reader, and its turn in radians. */
export interface LeafPose {
  /** The start of the leaf, in the units of `length`, from the start of the sheet. */
  along: number
  up: number
  turn: number
}

/**
 * The leaves of a sheet of this length. The second leaf turns toward the reader, and the third one stays parallel to the first one, so its words look to the
 * reader all the time.
 *
 * @param open from 0 for the folded sheet to 1 for the flat one
 */
export function planLeaves(length: number, open: number): readonly [LeafPose, LeafPose, LeafPose] {
  const [first, second] = [LEAVES[0] * length, LEAVES[1] * length]
  const share = 1 - smooth(0, 1, open)
  const turn = share * Math.PI
  const step = share * LEAF_STEP
  return [
    { along: 0, up: 0, turn: 0 },
    { along: first, up: step, turn },
    { along: first + second * Math.cos(turn), up: 2 * step + second * Math.sin(turn), turn: 0 },
  ]
}

/** The middle of the whole sheet on the window while its folded leaves are in the middle of the case. */
export function middleInCase(slot: Rect, place: Rect, side: FoldSide): { x: number; y: number } {
  const [x, y] = [place.left + place.width / 2, place.top + place.height / 2]
  return side === 'right'
    ? { x: slot.left + slot.width / 2 + ((1 - LEAVES[0]) * place.width) / 2, y }
    : { x, y: slot.top + slot.height / 2 - ((1 - LEAVES[0]) * place.height) / 2 }
}
