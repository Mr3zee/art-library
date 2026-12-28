import { smooth } from '../../books/pose.ts'

/**
 * The seconds of the sealing. The hand brings the stick of wax, and the wax drops and runs out. The hand takes the stick away and brings the stamp. The stamp
 * falls into the wax, waits there, and goes.
 */
const STICK = { over: 0.3, melts: 0.38, until: 0.8, gone: 1.1 } as const
const PRESS = { from: 0.82, over: 1.16, down: 1.27, up: 1.45, gone: 1.85 } as const
export const SEALING_SECONDS = PRESS.gone

export interface SealingTime {
  /** From 0 for no wax to 1 for all of it. */
  wax: number
  /** From 0 for a round drop to 1 for wax with the face of the stamp. */
  pressed: number
  /** `away` is 1 outside of the window and 0 over the seal, and `height` is 1 above the paper and 0 on it. `null`: the hand doesn't have it. */
  stick: Held | null
  stamp: Held | null
}

export interface Held {
  away: number
  height: number
}

export function sealingAt(seconds: number): SealingTime {
  const fall = Math.min(1, Math.max(0, (seconds - PRESS.over) / (PRESS.down - PRESS.over))) ** 2
  return {
    wax: smooth(STICK.melts, STICK.until, seconds),
    pressed: smooth(0.7, 1, fall),
    stick: seconds < STICK.gone ? { away: 1 - smooth(0, STICK.over, seconds) + smooth(STICK.until, STICK.gone, seconds), height: 1 } : null,
    stamp: seconds > PRESS.from && seconds < PRESS.gone
      ? { away: 1 - smooth(PRESS.from, PRESS.over, seconds) + smooth(PRESS.up, PRESS.gone, seconds), height: 1 - fall + smooth(PRESS.up, PRESS.up + 0.2, seconds) }
      : null,
  }
}

/** The stamp is in the wax now, for its sound. */
export const PRESSED_AT = PRESS.down
