import type { DeskPlan } from '../deskPlan.ts'

/**
 * The keeper's side of the desk top, in millimeters from the card slot. It is a part of the same board, at the left of
 * the reader's card.
 */
export const KEEPER_SIDE = { left: -1200, right: -600, middle: -900 } as const

/**
 * The two places of the key board on the desk: its middle beside the card, and at the keeper's side. The shoe on the rail is its widest part. At the
 * keeper's side, the shoe is at the stop of the rail.
 */
export const KEY_PLACE = { atCard: 139, atKeeper: -654, z: 118, halfWidth: 48 } as const

/** The largest object of the keeper's side is at the middle. When a window can't show it from both ends, it has a stop of its own. */
const LARGEST_HALF = 120
const MARGIN = 8
/** The board gets slower at the end of its way. This part is outside of the view, so the board doesn't stop at the edge of the window. */
const BEYOND = 300

/**
 * The places where the reader stops at the keeper's side, from the card to the far end. A wide window has one stop. Each
 * value is the place of the board in the middle of the view.
 */
export function keeperStops({ width, plan }: { width: number; plan: Pick<DeskPlan, 'distance' | 'unit'> }): readonly number[] {
  const half = width / 2 / plan.unit
  // The key is nearer to the reader than the slot, so the window shows less of the board there.
  const halfAtKey = (half * (plan.distance - KEY_PLACE.z)) / plan.distance
  const first = KEY_PLACE.atKeeper + KEY_PLACE.halfWidth + MARGIN - halfAtKey
  const last = KEEPER_SIDE.left + half
  const { middle } = KEEPER_SIDE
  if (last >= first) return [middle]
  const isLargestAtBoth = first - half <= middle - LARGEST_HALF && last + half >= middle + LARGEST_HALF
  return isLargestAtBoth ? [first, last] : [first, middle, last]
}

/** The place of the key board at the right of the view, for a reader without the key. Neither the board nor its shadow is in the window there. */
export function keyAway({ width, plan }: { width: number; plan: Pick<DeskPlan, 'distance' | 'unit'> }): number {
  const half = width / 2 / plan.unit
  return Math.max(KEY_PLACE.atCard, half + KEY_PLACE.halfWidth + BEYOND)
}

/** The board and its shadow are at the right of the window. @param away the place of `keyAway` */
export const isOutOfView = (x: number, away: number): boolean => x >= away - BEYOND

export const nearestStop = (stops: readonly number[], x: number): number =>
  stops.reduce((best, stop) => (Math.abs(stop - x) < Math.abs(best - x) ? stop : best))

/** The first and the last part of the walk, where the board gets its speed and loses it. */
const EASE = 0.1

/**
 * The part of the way of the key board: 0 beside the card, and 1 at the keeper's side. It stays there at each stop. It slows down before the walk
 * does, so it stands when the reader stops.
 */
export function keyShare(stops: readonly number[], x: number): number {
  const first = stops[0] ?? KEEPER_SIDE.middle
  const walked = Math.min(1, Math.max(0, x / first))
  const toEnd = Math.min(walked, 1 - walked)
  const eased = toEnd < EASE ? toEnd ** 2 / (2 * EASE) : toEnd - EASE / 2
  const share = eased / (1 - EASE)
  return walked < 0.5 ? share : 1 - share
}
