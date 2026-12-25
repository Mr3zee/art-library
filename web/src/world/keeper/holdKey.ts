import { smooth } from '../objects/DeskCards.ts'
import { KEY } from './keyForm.ts'

/** At its place, the axis of the key is so far above the lower edge of the tag, and in front of its paper. */
export const HANG = { y: 9.9, z: KEY.thickHalf + 0.35 } as const
/** For a turn, the hand holds the key so far from the tag that the bow doesn't touch it. */
const TURN_Z = KEY.bowHalf + 1.5

/**
 * How the hand holds the key in front of its tag. It takes the key away from the paper first and turns it then.
 *
 * @param lift from 0 on the desk top to 1 in the hand
 * @returns the distance of the axis to the paper, and the turn around the axis in radians: a quarter, as in a lock
 */
export function holdKey(lift: number): { away: number; turn: number } {
  return { away: HANG.z + (TURN_Z - HANG.z) * smooth(0, 0.4, lift), turn: (-Math.PI / 2) * smooth(0.25, 0.95, lift) }
}
