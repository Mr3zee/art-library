import type { DeskPlan } from '../deskPlan.ts'

/**
 * The keeper's side of the desk top, in millimeters from the card slot. It is a part of the same board, at the left of
 * the reader's card.
 */
export const KEEPER_SIDE = { left: -1200, right: -600, middle: -900 } as const

/** The two key boards on the desk: the middle of the one beside the card, and of the one at the keeper's side. */
export const KEY_PLACE = { atCard: 139, atKeeper: -654, z: 118, halfWidth: 45 } as const

/** The largest object of the keeper's side is at the middle. When a window can't show it from both ends, it has a stop of its own. */
const LARGEST_HALF = 120
const MARGIN = 8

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

export const nearestStop = (stops: readonly number[], x: number): number =>
  stops.reduce((best, stop) => (Math.abs(stop - x) < Math.abs(best - x) ? stop : best))

/** The first and the last part of the walk, where the hand gets its speed and loses it. */
const EASE = 0.1

/**
 * The part of the way of the key: 0 beside the card, and 1 at the keeper's side. It stays there at each stop. The hand slows
 * down before the desk does, so it is at the hook when the desk stops, and it doesn't wait in front of it.
 */
export function keyShare(stops: readonly number[], x: number): number {
  const first = stops[0] ?? KEEPER_SIDE.middle
  const walked = Math.min(1, Math.max(0, x / first))
  const toEnd = Math.min(walked, 1 - walked)
  const eased = toEnd < EASE ? toEnd ** 2 / (2 * EASE) : toEnd - EASE / 2
  const share = eased / (1 - EASE)
  return walked < 0.5 ? share : 1 - share
}
