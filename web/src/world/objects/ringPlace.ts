import type { Room } from '../room.ts'

/** The height of the ring with its labels below the hook, in millimeters. */
export const RING_HANG_MM = 58
/** The bell and the spare label holders take this much space around their places. */
const BELL_BELOW_MM = 42
const SPARE = { above: 23, below: 14 }
const GAP_MM = 8
/** With more space, the ring hangs this far above the spare holders, so the two belong together. */
const NEAR_MM = 30

/**
 * The hook of the ring with the old labels, on the wall between the bookcase and the cart. The ring hangs above the spare label holders when it
 * has space below the bell, and otherwise below them.
 */
export function ringPlace({ spare, bell }: Pick<Room, 'spare' | 'bell'>): { x: number; y: number } {
  const top = spare.y + SPARE.above
  const free = bell.y - BELL_BELOW_MM - top - RING_HANG_MM
  if (free >= 2 * GAP_MM) return { x: spare.x, y: top + Math.min(NEAR_MM, free / 2) + RING_HANG_MM }
  return { x: spare.x, y: spare.y - SPARE.below - GAP_MM }
}
