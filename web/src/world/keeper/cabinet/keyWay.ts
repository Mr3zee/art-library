import { smooth } from '../../books/pose.ts'
import { HANG, LIFT, SLOT } from './cabinetPlan.ts'

/** A key of the library comes out of the slot in the base. The copy comes from outside of the house, so a hand brings it from above. */
export type KeySource = 'SLOT' | 'HAND'

/**
 * The middle of a key on its way. From 0 to 1 it goes to its place in front of the hook, and from 1 to 2 it goes over the tip of the hook and down on it.
 *
 * @param above the height over the hook where nobody sees the key
 */
export function keyOnWay(from: KeySource, way: number, above: number): { y: number; z: number } {
  const start = from === 'SLOT' ? SLOT.key : HANG.y + above
  const out = from === 'SLOT' ? LIFT.fromSlot : LIFT.fromHand
  const [come, hang] = [smooth(0, 1, way), Math.max(0, way - 1)]
  return { y: start + (HANG.y + LIFT.up - start) * come - LIFT.up * smooth(0.65, 1, hang), z: HANG.z + out * (1 - smooth(0, 0.7, hang)) }
}

/** How dark the shadow of a key is on the felt. A key far from the felt has a weak one. */
export const shadowOnWay = (from: KeySource, way: number): number => (from === 'SLOT' ? 0.4 * smooth(0.5, 1, way) : 0) + (from === 'SLOT' ? 0.6 : 1) * smooth(1, 2, way)
