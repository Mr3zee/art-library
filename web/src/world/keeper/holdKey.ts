import { smooth } from '../objects/DeskCards.ts'
import { HANG, HOOK, TAG } from './boardForm.ts'
import { KEY } from './keyForm.ts'

/** The ring of the key goes up inside its hole until it is above the tip of the hook. */
const UNHOOK = 2.7
/** The loop of the string only has to pass the head of the pin. */
const UNPIN = 1.3
/** In the hand, the tag is so far from the felt that it can move in front of the hook. The key is in front of the tag, and it never touches it. */
const TAG_Z = HOOK.tip.z + HOOK.tip.radius + 1.6
const HELD = { up: 12, z: TAG_Z + 2.1 + KEY.thickHalf } as const
/** The fingers hold the string beside the bow of the key. The two things hang from there and lean away from each other. */
const FAN = { x: HANG.x + 11, key: -0.06, tag: 0.17 } as const

/** The place of a thing in the frame of the board, and how far it leans, in radians. A positive one moves its lower end to the right. */
export interface Hold {
  x: number
  up: number
  z: number
  lean: number
}

/**
 * How the hand takes the key from its hook: up from the arm first, and then away over the tip of the hook. The reader sees its flat side all the time,
 * as it hangs from two fingers. The way back is the same.
 *
 * @param lift from 0 on the hook to 1 in the hand
 */
export function holdKey(lift: number): Hold {
  return {
    x: HANG.x,
    up: UNHOOK * smooth(0, 0.22, lift) + (HELD.up - UNHOOK) * smooth(0.4, 1, lift),
    z: HANG.z + (HELD.z - HANG.z) * smooth(0.18, 0.58, lift),
    lean: FAN.key * smooth(0.55, 1, lift),
  }
}

/** The tag goes with the key: its loop leaves the pin, and then the tag hangs behind the key. `x` and `z` are the ones of its paper. */
export function holdTag(lift: number): Hold {
  return {
    x: TAG.x + (FAN.x - TAG.x) * smooth(0.6, 1, lift),
    up: UNPIN * smooth(0.02, 0.2, lift) + (HELD.up - UNPIN) * smooth(0.4, 1, lift),
    z: TAG.z + (TAG_Z - TAG.z) * smooth(0.16, 0.56, lift),
    lean: FAN.tag * smooth(0.55, 1, lift),
  }
}
