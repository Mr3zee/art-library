import { smooth } from '../../books/pose.ts'
import { CARTRIDGE, FRONT_Z, LANE_Z, LETTER_WAITS, placeX, SLOT } from './friendsSetPlan.ts'

export interface WayPoint {
  x: number
  /** The lower edge of the cartridge. */
  y: number
  /** The middle of the cartridge. */
  z: number
  /** Around the upright axis. A way without it doesn't turn. */
  turn?: number
}

/** The lower edge of a cartridge in the slot, with the same air above and below it. */
export const SLOT_Y = SLOT.bottom + (SLOT.height - CARTRIDGE.height) / 2
/** In the slot, the name is level with the panel. */
export const IN_SLOT_Z = LANE_Z.open + 0.6
/** Between the row and the slot, the back of the cartridge is so far in front of the set. The knob is the thing that stands out most. */
const LANE = FRONT_Z + 20 + CARTRIDGE.depth / 2
/** A cartridge turns to the side only when its back is in front of its neighbors, and it is in line with the slot before it comes to the rim. */
const CORNER = { row: 18, slot: 8 } as const
const CORNER_PARTS = 12
/** The last part of each way into the slot is straight, and it has this length. */
export const SLOT_STRAIGHT = LANE - CORNER.slot - IN_SLOT_Z

/** How far the spring behind the slot pushes a cartridge out. */
export const PUSHED = { ready: 7, half: CARTRIDGE.depth / 2 } as const

/** The push of the spring ends after this part of the way out. */
const PUSH_ENDS = 40
/** The catch lets a cartridge go so far behind its place. The space for the next letter is still free. */
export const DEEPEST = 1.2

/**
 * How far a cartridge is in front of its place in the slot. The hand and the spring move it at the same time, and it never goes back in on its way out.
 *
 * @param carried the part of the way out that is done
 * @param pushed how far the spring has it now. Below 0, the catch gives way
 */
export const outOfSlot = (carried: number, pushed: number) => Math.max(-DEEPEST, carried + pushed * (1 - smooth(0, PUSH_ENDS, carried)))

/** The way of a cartridge from its place in the row into the slot. The way back is the same one. */
export interface SlotWay {
  /** In millimeters. */
  length: number
  /** @param along from 0 in the row to `length` in the slot */
  at: (along: number) => WayPoint
}

/** @param place from "You" at 0 to "+ New" at 9 */
export function planSlotWay(place: number): SlotWay {
  const from = placeX(place)
  const side = Math.sign(SLOT.x - from)
  const points: { x: number; z: number }[] = [{ x: from, z: LANE_Z.open }]
  /** A round corner: a quarter of a circle, or a part of it from one straight way to the next one. */
  const corner = (x: number, radius: number, isIn: boolean) => {
    for (let step = 0; step <= CORNER_PARTS; step++) {
      const angle = ((step / CORNER_PARTS) * Math.PI) / 2
      points.push(isIn
        ? { x: x - side * radius * (1 - Math.sin(angle)), z: LANE - radius * (1 - Math.cos(angle)) }
        : { x: x + side * radius * (1 - Math.cos(angle)), z: LANE - radius * (1 - Math.sin(angle)) })
    }
  }
  corner(from, CORNER.row, false)
  corner(SLOT.x, CORNER.slot, true)
  points.push({ x: SLOT.x, z: IN_SLOT_Z })
  const ends = [0]
  for (const [index, { x, z }] of points.slice(1).entries()) {
    const last = points[index] as (typeof points)[number]
    ends.push((ends[index] ?? 0) + Math.hypot(x - last.x, z - last.z))
  }
  const length = ends.at(-1) ?? 0
  return {
    length,
    at: (along) => {
      const way = Math.max(0, Math.min(length, along))
      const next = Math.max(1, ends.findIndex((end) => end >= way))
      const [low = 0, high = 0] = [ends[next - 1], ends[next]]
      const [start, end] = [points[next - 1], points[next]] as [WayPoint, WayPoint]
      const share = high > low ? (way - low) / (high - low) : 0
      const x = start.x + (end.x - start.x) * share
      // The slot is higher than the row. The cartridge rises while it goes to the side.
      const across = (x - from) / (SLOT.x - from)
      return { x, y: CARTRIDGE.above + (SLOT_Y - CARTRIDGE.above) * across * across * (3 - 2 * across), z: start.z + (end.z - start.z) * share }
    },
  }
}

/** The part of `planLetterWay` between the hidden place and the slot. */
export const INSIDE_LENGTH = SLOT.x - LETTER_WAITS.x + IN_SLOT_Z - LETTER_WAITS.z

/** The way of a letter from its hidden place beside the tunnel, through the slot, and to a place of the row. A letter that ends goes back on it. */
export function planLetterWay(place: number): SlotWay {
  const row = planSlotWay(place)
  const [aside, inside] = [SLOT.x - LETTER_WAITS.x, INSIDE_LENGTH]
  return {
    length: inside + row.length,
    at: (along) => {
      if (along >= inside) return row.at(row.length - (along - inside))
      const way = Math.max(0, along)
      return { x: LETTER_WAITS.x + Math.min(aside, way), y: SLOT_Y, z: LETTER_WAITS.z + Math.max(0, way - aside) }
    },
  }
}
