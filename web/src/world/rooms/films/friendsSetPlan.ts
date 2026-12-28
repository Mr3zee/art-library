import { smooth } from '../../books/pose.ts'
import type { Direction } from '../../friends/rackPlan.ts'

/** All sizes are millimeters. X and Y are from the right end of the top of the cabinet, and Z is the one of the room. */
export const FRONT_Z = -24
export const SET = { left: -475, width: 172, height: 92, depth: 122, feet: 8 } as const
export const GLASS = { left: -463, bottom: 17, width: 88, height: 65 } as const
export const SLOT = { x: -354, bottom: 18, width: 15.6, height: 54 } as const
/** The free space behind a cartridge that is completely in the slot. */
export const BEHIND_SLOT = 60
/** The next letter waits here, at the left of the tunnel behind the slot, where no eye can see it. X and Z are its middle, and `front` is the front edge of the opening in the wall. */
export const LETTER_WAITS = { x: SLOT.x - 39, z: -110, front: -74 } as const
export const RACK = { left: -295, width: 167, height: 66, depth: 142, wall: 4.6, lid: 3 } as const
/** `above` is the height of the base of the rack. Its front has the plates and the thumb wheel. */
export const CARTRIDGE = { width: 14.2, height: 52, depth: 62, above: 10 } as const
export const PLACES = 10
const PITCH = 15.6
const FIRST_X = -282
/** The wall between the open row and the closed half. */
export const DIVIDER = { front: -86, back: -92 } as const
export const OPENING = { width: 15, places: [1, 8] } as const
/** The middle of a cartridge in the open row, and in the closed half. */
export const LANE_Z = { open: FRONT_Z - CARTRIDGE.depth / 2, closed: -131 } as const

/** The middle of a place, also in the closed half. "You" stands at 0, and "+ New" at 9. */
export const placeX = (place: number) => FIRST_X + place * PITCH

export interface LanePoint {
  x: number
  z: number
}

/**
 * The four parts of one step. The closed half makes space behind the first opening, one cartridge steps back into it, the row moves, and the next cartridge
 * steps out. Each part starts when the one before is out of its way.
 */
const PARTS = { space: [0, 0.27], back: [0.23, 0.53], row: [0.51, 0.78], out: [0.74, 1] } as const
const share = (part: keyof typeof PARTS, time: number) => smooth(PARTS[part][0], PARTS[part][1], time)

/** Where the cartridges are during one step. A step to the right is the mirror of a step to the left. */
export interface StepPoses {
  /** The eight cartridges that stand in the row at the start, from the left. */
  row: LanePoint[]
  /** The seven cartridges of the closed half at the start, from the left. */
  closed: LanePoint[]
}

/**
 * @param time from 0 to 1
 * @param hasSpace the gap of the closed half is at the opening already, because the step before went the other way
 */
export function planStep(direction: Direction, time: number, hasSpace: boolean): StepPoses {
  if (direction === 'right') {
    const { row, closed } = planStep('left', time, hasSpace)
    const mirror = ({ x, z }: LanePoint) => ({ x: placeX(0) + placeX(PLACES - 1) - x, z })
    return { row: row.map(mirror).reverse(), closed: closed.map(mirror).reverse() }
  }
  const [space, back, moved, out] = [hasSpace ? 1 : share('space', time), share('back', time), share('row', time), share('out', time)]
  const between = (part: number) => LANE_Z.open + (LANE_Z.closed - LANE_Z.open) * part
  return {
    row: Array.from({ length: 8 }, (_, at) => (at === 0 ? { x: placeX(1), z: between(back) } : { x: placeX(at + 1 - moved), z: LANE_Z.open })),
    closed: Array.from({ length: 7 }, (_, at) => ({ x: placeX(at + 1 + space), z: at === 6 ? between(1 - out) : LANE_Z.closed })),
  }
}

/** A cartridge gets another name only here in the closed half. */
export const UNSEEN_PLACES = [4, 5] as const

/** The point of the eye, with X from the right end of the cabinet. */
export type Eye = LanePoint

/** The part of the closed half that an eye sees through an opening, at the depth of the first and of the last point of the cartridges. The height doesn't count, so the real part is smaller. */
export function seenThrough(place: number, eye: Eye): { left: number; right: number } {
  const [front, back] = [LANE_Z.closed + CARTRIDGE.depth / 2, LANE_Z.closed - CARTRIDGE.depth / 2]
  const [left, right] = [placeX(place) - OPENING.width / 2, placeX(place) + OPENING.width / 2]
  const at = (edge: number, edgeZ: number, z: number) => eye.x + ((edge - eye.x) * (eye.z - z)) / (eye.z - edgeZ)
  const depths = [front, back]
  return {
    left: Math.min(...depths.map((z) => Math.max(at(left, DIVIDER.front, z), at(left, DIVIDER.back, z)))),
    right: Math.max(...depths.map((z) => Math.min(at(right, DIVIDER.front, z), at(right, DIVIDER.back, z)))),
  }
}

/** The part of the cabinet that the near view shows: the set, the rack, and a little air. */
const NEAR = { left: SET.left - 8, right: RACK.left + RACK.width + 8, bottom: -10, top: SET.height + 10 } as const
const SCALE = { least: 2.65, most: 3.4 } as const

export interface SetView {
  /** CSS pixels for one millimeter at the front of the set. */
  scale: number
  /** The middle of the view, and how far it can go to each side. In a wide window, both ends are the same. */
  y: number
  left: number
  right: number
}

/** The near view of the set and its rack. A window that is too narrow goes along them. */
export function planSetView(screen: { width: number; height: number }, margin: number): SetView {
  const free = { width: screen.width - 2 * margin, height: screen.height - 2 * margin }
  const whole = Math.min(free.width / (NEAR.right - NEAR.left), free.height / (NEAR.top - NEAR.bottom))
  const scale = Math.max(SCALE.least, Math.min(SCALE.most, whole))
  const half = free.width / scale / 2
  const [left, right] = [NEAR.left + half, NEAR.right - half]
  const middle = (NEAR.left + NEAR.right) / 2
  return { scale, y: (NEAR.bottom + NEAR.top) / 2, left: Math.min(left, middle), right: Math.max(right, middle), ...(left >= right ? { left: middle, right: middle } : {}) }
}

/** The nearest middle that the view can have. */
export const viewOn = ({ left, right }: SetView, x: number) => Math.max(left, Math.min(right, x))

/** The middle of the glass and the slot: a visit shows them both. */
export const VISIT_X = (GLASS.left + SLOT.x + SLOT.width / 2) / 2
