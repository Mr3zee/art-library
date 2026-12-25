import type { Tokens } from '../design/schema.ts'
import { isCut, type Room } from './room.ts'
import { SIDES } from './ways.ts'

/** What the camera shows of the fixed room. */
export interface Framing {
  /** The size of the window in CSS pixels. */
  width: number
  height: number
  /** CSS pixels for one millimeter on the plane of the bookcase front. */
  scale: number
  /** The middle of the view in millimeters. */
  y: number
  /** The places where a sideways move stops: the middle of each bay and of the cart. One place shows the whole room. */
  stops: readonly number[]
}

const ONLY_WALL_MM = 12

/**
 * The camera adapts to the window, and the furniture doesn't. A window that is wide enough shows the bookcase and the
 * cart. When the smallest text of a spine would be too small, the camera comes nearer and shows one bay, and the user
 * moves it to the side.
 */
export function frameRoom(width: number, height: number, room: Room, tokens: Tokens): Framing {
  const byHeight = height / room.height
  const byWidth = width / room.width
  const readable = tokens['scene.min-spine-text'] / tokens['size.spine-text.min']
  const isWhole = byWidth >= byHeight || byWidth >= readable
  const side = tokens['size.stile'] + tokens['size.margin']
  const scale = isWhole ? Math.min(byHeight, byWidth) : Math.min(byHeight, width / (room.bayWidth + 2 * side))
  const view = { width: width / scale, height: height / scale }
  // A high window shows more wall than floor. The first millimeters are only wall: a paper that comes from below the window would pass through the floor.
  const spare = Math.max(0, view.height - room.height - ONLY_WALL_MM)
  const y = view.height / 2 - spare * 0.36
  if (isWhole) {
    // A very wide window stops at the column of the next room, which isn't there at rest.
    const [left, right] = SIDES.map((each) => (isCut(room, each) ? room.ends[each] : null)) as [number | null, number | null]
    const least = left === null ? -Infinity : left + view.width / 2
    const most = right === null ? Infinity : right - view.width / 2
    const middle = room.width / 2
    // Between two columns that are nearer than the edges of the window, the room is in the middle.
    return { width, height, scale, y, stops: [least > most ? middle : Math.min(most, Math.max(least, middle))] }
  }
  const limit = (x: number) => Math.max(view.width / 2, Math.min(room.width - view.width / 2, x))
  const stops = [...room.bays.map(({ left, right }) => limit((left + right) / 2)), limit((room.cart.left + room.cart.right) / 2)]
  return { width, height, scale, y, stops: stops.filter((stop, index) => index === 0 || stop - (stops[index - 1] ?? 0) > 1) }
}

export function nearestStop(framing: Framing, x: number): number {
  return framing.stops.reduce((best, stop) => (Math.abs(stop - x) < Math.abs(best - x) ? stop : best))
}
