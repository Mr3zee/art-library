import { smooth } from '../objects/DeskCards.ts'
import { HANG, HOOK } from './boardForm.ts'
import { KEY } from './keyForm.ts'

/** The ring of the key goes up inside its hole until it is above the tip of the hook. */
const UNHOOK = 2.7
/** The hand holds the key so high above its place, and so far from the felt that the key can turn in front of the hook and the tag. */
const HELD = { up: 12, z: HOOK.tip.z + HOOK.tip.radius + KEY.bowHalf + 2 }

/** The place of the hanging key in the frame of the board, and its turn around its own axis in radians. */
export interface KeyHold {
  up: number
  z: number
  turn: number
}

/**
 * How the hand takes the key from its hook: up from the arm first, then away over the tip of the hook, and at last a
 * quarter turn, as in a lock. The way back is the same.
 *
 * @param lift from 0 on the hook to 1 in the hand
 */
export function holdKey(lift: number): KeyHold {
  return {
    up: UNHOOK * smooth(0, 0.22, lift) + (HELD.up - UNHOOK) * smooth(0.4, 1, lift),
    z: HANG.z + (HELD.z - HANG.z) * smooth(0.18, 0.62, lift),
    turn: (Math.PI / 2) * smooth(0.5, 1, lift),
  }
}
