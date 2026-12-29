import { CARD, CARD_Y, CARD_Z, CASE, CASE_END, LABEL_Z, WINDOW } from './caseForm.ts'
import { RING_LOW, type CasePlace } from './ringPlan.ts'

/** A place in front of the wall, from the origin of the ring. The angle goes against the clock, in radians. */
export interface Pose {
  x: number
  y: number
  z: number
  turn: number
}

/** A case that the reader chose, or whose label moves, hangs on its twine in front of all other ones. */
const FRONT = { z: 5, twine: 57 } as const
/** The twine of a case in the lower fan is longer, and then it hangs in a bow. */
const reachOf = ({ x, y }: Pose) => Math.min(FRONT.twine, Math.sqrt(x ** 2 + (y - RING_LOW) ** 2 - FRONT.z ** 2))
/** The case swings up around the ring by this angle until it is level. Its twine goes over its edge beside the window, and not over the name. */
const SWING = Math.acos(38 / 57)
/** The label in front of its case, before it goes in: level, and nearer to the reader. */
export const LOOSE: Readonly<Pose> = { x: 0, y: -99, z: FRONT.z + 9, turn: 0 }
/** The air between two papers one above the other. */
const AIR = 1

const smooth = (from: number, to: number, value: number) => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}
const mix = (from: number, to: number, share: number) => from + (to - from) * share
const mixPose = (from: Pose, to: Pose, share: number): Pose => ({ x: mix(from.x, to.x, share), y: mix(from.y, to.y, share), z: mix(from.z, to.z, share), turn: mix(from.turn, to.turn, share) })

/** A point of the case in the room of the ring. @param along the way along the case, from the hole @param across the way to the right edge of an upright case */
const alongCase = ({ x, y, z, turn }: Pose, along: number, depth: number, across = 0): Pose => ({ x: x - Math.sin(turn) * along + Math.cos(turn) * across, y: y + Math.cos(turn) * along + Math.sin(turn) * across, z: z + depth, turn })

/** From where to where a step goes, in parts of the whole way. */
type Step = readonly [from: number, to: number]

/**
 * The steps of a chosen case. The case swings up in one motion, and its card turns with it all the time, as if one hand holds both. Meanwhile the card slides out
 * of the open end, goes to the side of the case, and goes back along this side. Each step begins before the last one ends, so the card never stops on its way.
 */
const COURSE = {
  // The case and the card behind its open end are 205 mm long together. The card is behind the end when the case is at a third of its swing. So both reach far down,
  // and they stay beside the trays of the reading wheel.
  swing: [0, 0.92],
  slide: [0, 0.33],
  aside: [0.31, 0.53],
  back: [0.35, 0.66],
  /** Out of its case, the card is nearer to the reader while it goes past the end of the case. */
  up: [0.31, 0.37],
  down: [0.53, 0.66],
} as const satisfies Record<string, Step>
/** At the end, the card opens. */
const OPENS: Step = [0.8, 1]
const LIFT_MM = 3

/**
 * @param rest the place in its fan
 * @param front from 0 in its fan to 1 for an upright case in front of the other ones
 * @param shown from 0 for an upright case to 1 for a level one with its card below it
 */
export function casePose(rest: Pose, front: number, shown: number): Pose {
  const swung = smooth(...COURSE.swing, shown)
  const angle = SWING * swung
  const twine = reachOf(rest)
  const near: Pose = { x: -Math.sin(angle) * twine, y: RING_LOW - Math.cos(angle) * twine, z: FRONT.z, turn: (Math.PI / 2) * swung }
  const share = smooth(0.25, 1, front)
  // The case comes off the other ones first.
  return { ...mixPose(rest, near, share), z: mix(rest.z, near.z, smooth(0, 0.45, front)) }
}

/** The card with the question. Its long middle line is upright while `turn` is 0. The parameters are the ones of `casePose`. */
export function cardPose(rest: Pose, front: number, shown: number): Pose & { isOut: boolean; open: number } {
  const out = CARD_Y - (CARD.long + AIR - CARD.out) * smooth(...COURSE.slide, shown)
  const beside = CASE.eye - CASE.height / 2
  const lift = LIFT_MM * smooth(...COURSE.up, shown) * (1 - smooth(...COURSE.down, shown))
  const across = -(CASE.width / 2 + AIR + CARD.wide / 2) * smooth(...COURSE.aside, shown)
  const pose = alongCase(casePose(rest, front, shown), mix(out, beside, smooth(...COURSE.back, shown)), CARD_Z + lift, across)
  return { ...pose, isOut: shown > 0, open: smooth(...OPENS, shown) }
}

/** The part of the opened card that the front leaf doesn't cover, from its upper edge. @param open from 0 to 1 */
export const uncovered = (open: number) => (1 - Math.cos(Math.PI * open)) / 2

/** The steps of a label that leaves its case: it slides out of the open end, comes to the reader, and turns level. Each one has time enough for the eye. */
const LABEL_COURSE = { slide: [0, 0.52], near: [0.52, 0.64], turn: [0.6, 1] } as const satisfies Record<string, Step>

/** The label on its way out of the open end of an upright case. The words of a label are level while `turn` is 0. @param out from 0 in the case to 1 for `LOOSE` */
export function labelPose(pose: Pose, out: number, length: number): Pose {
  const way = WINDOW.y + length / 2 - CASE_END + AIR
  const inCase = alongCase(pose, WINDOW.y - way * smooth(...LABEL_COURSE.slide, out), LABEL_Z)
  // Below the case it comes to the reader, and then it turns in front of the case.
  return { ...mixPose({ ...inCase, turn: inCase.turn - Math.PI / 2 }, LOOSE, smooth(...LABEL_COURSE.turn, out)), z: mix(inCase.z, LOOSE.z, smooth(...LABEL_COURSE.near, out)) }
}

/** A label below its open case is so far above the floor. */
const FLOOR_AIR = 5

/**
 * The hand holds an upright case higher while its label slides out below it, if the floor is near. The twine has the length for it.
 *
 * @param out see `labelPose` @param floor the floor, from the origin of the ring
 */
export function raiseOf(out: number, length: number, floor: number): number {
  const lowest = RING_LOW - FRONT.twine + CASE_END - AIR - length
  return Math.max(0, floor + FLOOR_AIR - lowest) * smooth(0, 0.4, out) * (1 - smooth(0.8, 1, out))
}

/**
 * A new case comes down on its twine in front of the hook. The bow of the twine is above the wire then. It goes back over the wire, and the case sinks into its place
 * by its weight. The ring takes the same way with its first case.
 */
const COMES = { over: 0.62, drops: 0.86, lift: 12 } as const

/** @param value from 0 above the room to 1 at the place @returns what is left of the way: the share of the height, the share of the depth, and the millimeters of the lift */
export const comingFrom = (value: number) => ({
  above: 1 - smooth(0, COMES.over, value),
  front: 1 - smooth(COMES.over, COMES.drops, value),
  lift: COMES.lift * (1 - smooth(COMES.drops, 1, value)),
})

export const restOf = ({ x, y, z, turn }: CasePlace): Pose => ({ x, y, z, turn })
