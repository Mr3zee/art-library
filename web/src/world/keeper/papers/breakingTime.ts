import { smooth } from '../../books/pose.ts'

/** The seconds of an envelope whose link is too old. The seal breaks, the flap opens and shows that nothing is inside, and the envelope goes into the slit. */
const CRACK = { from: 0, to: 0.22 } as const
const FLAP = { from: 0.24, to: 0.78 } as const
const SLIDE = { from: 1.25, to: 1.75 } as const
export const BREAKING_SECONDS = SLIDE.to
/** With calm motion, the same motion runs so much faster. */
export const CALM = 2

export interface Breaking {
  /** From 0 for a whole seal to 1 for a broken one. */
  crack: number
  /** From 0 for a flap on the envelope to 1 for an open one. */
  open: number
  /** How much of the envelope is out of the slit. */
  out: number
}

export const breakingAt = (seconds: number): Breaking => ({
  crack: smooth(CRACK.from, CRACK.to, seconds),
  open: smooth(FLAP.from, FLAP.to, seconds),
  out: 1 - smooth(SLIDE.from, SLIDE.to, seconds),
})
