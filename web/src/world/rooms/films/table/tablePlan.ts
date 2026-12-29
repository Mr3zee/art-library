import { READING_Z, VEIL_Z } from '../../../depths.ts'
import type { LiftPlace } from '../../../objects/liftPlan.ts'

/**
 * The light table in millimeters. It stands upright in front of the reader, X goes to the right, and Z comes to the reader. The origin is the middle of
 * its back.
 */
export const TABLE = {
  width: 200,
  height: 260,
  round: 12,
  /** The tray of black bakelite is the back. The cream body stands in it. */
  tray: { deep: 9, out: 1.5 },
  front: 27,
  /** The lit glass, which is larger than the largest picture by a small edge of light. */
  glass: { width: 138, height: 198, z: 16 },
  picture: { width: 126, height: 186, z: 16.6 },
  /** The rails for the two bars, and the balls at their ends. */
  rail: { x: 84, radius: 2.2, z: 32, end: 107 },
  bar: { half: 90, high: 4.4, z: 32.4 },
  /** The film in front of the picture, and its rollers. */
  film: { z: 21, y: 105, x: 75, radius: 4.6 },
  /** A picture comes in through the left side, over the handle. */
  slot: { z: 17.6, half: 95, x: -98.5 },
} as const

/** The handle is at the left side. It folds to the back around its two pins, so the table is lower on the lift. */
export const HANDLE = { x: -TABLE.width / 2 - 4.2, z: 7, half: 34, out: 14, radius: 3.6 } as const
/** The folded handle ends so far to the left of the middle. */
const HANDLE_END = HANDLE.radius - HANDLE.x
/** Two rubber feet at the right side. The table stands on them on the lift, one at each side of the groove. */
export const FOOT = { y: 88, wide: 16, out: 3, back: -14, front: 46 } as const

/** From the feet to the top of the folded handle: how high the table is on the lift. */
export const HEIGHT_ON_LIFT = FOOT.out + TABLE.width / 2 - HANDLE.x + HANDLE.radius

/** The part of the picture in the window, in millimeters of the table. */
export interface Gate {
  left: number
  right: number
  bottom: number
  top: number
}

/** The window around the whole picture. */
export const WHOLE: Gate = { left: -TABLE.picture.width / 2, right: TABLE.picture.width / 2, bottom: -TABLE.picture.height / 2, top: TABLE.picture.height / 2 }

/** The place of the middle of the back, and the turn around Z: 0 is upright, and -π/2 is on its feet. */
export interface TablePose {
  x: number
  y: number
  z: number
  turn: number
  /** The table gets larger on its way to the reader, as a can does. */
  scale: number
}

/** The place near the reader, in the room. */
export interface NearPlace extends Omit<TablePose, 'turn' | 'z'> {
  /** The left edge of the window, in millimeters of the table from its middle. A picture comes from there. */
  edge: number
}

/** The slot is so far in front of the things beside the table, because a picture passes in front of them. */
const BEFORE_THINGS = 4
const depthNear = (scale: number) => READING_Z + BEFORE_THINGS - TABLE.slot.z * scale

/** The size of a picture on the glass: as large as it can be. @param ratio its width divided by its height */
export function pictureSize(ratio: number): { width: number; height: number } {
  const { width, height } = TABLE.picture
  return ratio > width / height ? { width, height: width / ratio } : { width: height * ratio, height }
}

/** The window over a part of the picture. The numbers of the part are shares of the picture, and `top` counts from its upper edge. */
export function gateOver(ratio: number, part: { left: number; top: number; width: number; height: number }): Gate {
  const { width, height } = pictureSize(ratio)
  const [left, top] = [(part.left - 0.5) * width, (0.5 - part.top) * height]
  return { left, right: left + part.width * width, top, bottom: top - part.height * height }
}

export const mixGate = (from: Gate, to: Gate, share: number): Gate => {
  const mix = (start: number, end: number) => start + (end - start) * share
  return { left: mix(from.left, to.left), right: mix(from.right, to.right), bottom: mix(from.bottom, to.bottom), top: mix(from.top, to.top) }
}

/** The table stands on the platform with its picture to the reader. @param level the height of the platform */
export function onLift({ hole }: Pick<LiftPlace, 'hole'>, level: number): TablePose {
  return { x: (hole.left + hole.right) / 2, y: level + FOOT.out + TABLE.width / 2, z: (hole.back + hole.front) / 2 - (FOOT.back + FOOT.front) / 2, turn: -Math.PI / 2, scale: 1 }
}

/** Nothing of the table is lower than the top of the counter before its back is so far in front of the counter. */
const AIR = 6
/**
 * The parts of the way: straight out of the lift, then with the quarter turn to the nearest part of its place, then to the front, and then sideways while it
 * gets larger. The wheel ends where the open things start, so the table is in front of the wheel before it goes sideways.
 */
const WAY = { out: 0.42, aside: [0.37, 0.7], front: [0.58, 0.86], near: [0.7, 1] } as const

/** The air between the table and the side of the wheel. */
const BESIDE_WHEEL = 10

const smooth = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}

/** Where the table is free of the counter and its crank: the depth of its middle plane there. */
export const clearOf = (lift: Pick<LiftPlace, 'counter' | 'crank' | 'over'>) => lift.counter.front + Math.max(lift.over, lift.crank.reach) + AIR - FOOT.back

/**
 * @param share from 0 on the platform to 1 near the reader
 * @param near the place near the reader
 * @param wheelLeft the left side of the wheel
 */
export function onWay(share: number, lift: LiftPlace, near: NearPlace, wheelLeft: number): TablePose {
  const from = onLift(lift, lift.counter.top)
  const [out, aside, up, front] = [smooth(0, WAY.out, share), smooth(...WAY.aside, share), smooth(...WAY.near, share), smooth(...WAY.front, share)]
  const mix = (start: number, end: number, part: number) => start + (end - start) * part
  const middle = nearestPart(from, near, wheelLeft)
  return {
    x: mix(mix(from.x, middle.x, aside), near.x, up),
    y: mix(mix(from.y, middle.y, aside), near.y, up),
    z: mix(mix(from.z, clearOf(lift), out), depthNear(near.scale), front),
    turn: from.turn * (1 - aside),
    scale: mix(1, near.scale, up),
  }
}

/**
 * The part of the place near the reader that is nearest to the lift, for a table in its real size. From there, the table grows and never leaves the outline
 * of its last place. Nothing else has a part of this outline, so the table goes through nothing. In a very wide window, this part can be behind the wheel's
 * trays. Then the table stays beside the wheel, in the air between the case and its last place.
 */
function nearestPart(from: Pick<TablePose, 'x' | 'y'>, { x, y, scale }: NearPlace, wheelLeft: number): Pick<TablePose, 'x' | 'y'> {
  const spare = Math.max(0, scale - 1)
  const inside = (value: number, middle: number, below: number, above: number) => Math.min(middle + above * spare, Math.max(middle - below * spare, value))
  const beside = Math.max(from.x, wheelLeft - BESIDE_WHEEL - TABLE.width / 2)
  return { x: Math.min(beside, inside(from.x, x, HANDLE_END, TABLE.width / 2)), y: inside(from.y, y, TABLE.height / 2, TABLE.height / 2) }
}

/** A part of the table is still behind the shade that makes the room dark, so the shade must be away. */
export const isBehindVeil = ({ z, scale }: TablePose) => z + FOOT.back * scale <= VEIL_Z

/** On its way back, the table waits here until the platform is up. It is in front of the open flaps. */
export const GATE_SHARE = WAY.out
