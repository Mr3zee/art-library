import { smooth } from '../books/pose.ts'
import { CRATE } from './crateForm.ts'

/** The air between a label and the things in the crate below it. */
const AIR_MM = 8
/** Behind the crate, a label goes down to its ring, or up from it, between these depths. */
const DOWN = { from: CRATE.back - 8, to: CRATE.back - 78 } as const

/**
 * How much higher than its place on the ring a label is over the crate.
 *
 * @param top the highest thing in the crate where the label goes over it
 * @param low the lower edge of the label at its place on the ring
 */
export const aboveCrate = (top: number, low: number): number => Math.max(0, top + AIR_MM - low)

/** The part of this height at a depth: 0 at the ring, and 1 over the crate and in front of it. */
export const shareAbove = (z: number): number => smooth(DOWN.to, DOWN.from, z)
