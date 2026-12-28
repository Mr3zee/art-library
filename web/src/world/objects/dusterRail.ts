import { MathUtils } from 'three'
import { tokens } from '../../design/design.ts'
import type { Room } from '../room.ts'

export const TAG = { width: 62, height: 30, gap: 8, string: 26 }
/** The brass rail of the tags hangs on two cords straight below the handle, and below the feathers. */
export const RAIL = { radius: 1.3, beside: 8, drop: 54 }
/** The two grooves of the handle with a cord around them, in parts of its length, and the radius of the wood there. */
export const GROOVES = [{ at: 9.2 / 64, radius: 2.6 }, { at: 51.5 / 64, radius: 3.2 }] as const
/** The middle of the rail is below this part of the handle. */
export const GROOVES_MIDDLE = (GROOVES[0].at + GROOVES[1].at) / 2
/** The time in seconds for the way of the tags out of the handle and back. */
export const TAGS_OUT = { open: 0.95, shut: 0.6 }
/** In this part of the time, the rail comes out. */
const RAIL_OUT = 0.55
/** The rail inside the handle has this part of its length. */
const SHUT_RAIL = 0.2
/** The rail and its tags stay this far from the wheel or the cart. */
const FREE_MM = 12

export const handleLength = () => tokens['size.duster'] * 0.42

/** @param way the part of the time of the tags */
export const shareOfRail = (way: number) => MathUtils.smootherstep(way, 0, RAIL_OUT)

/** The place of a tag, from the middle of the rail. */
export const placeOnRail = (index: number, count: number) => (index - (count - 1) / 2) * (TAG.width + TAG.gap)

export const halfOfRail = (count: number) => placeOnRail(count - 1, count) + RAIL.beside

/** At first the rail is inside the handle, and it is never shorter than the way between its two cords. */
export const lengthOfRail = (way: number) => Math.max(SHUT_RAIL, shareOfRail(way))

/** How far the rail and its last tag go to one side of the middle of the rail. */
export const reachOfRail = (count: number, way: number) => Math.max(halfOfRail(count) + 2 * RAIL.radius, placeOnRail(count - 1, count) + TAG.width / 2) * lengthOfRail(way)

/** From the ring of the handle to the middle of the rail. @param angle the turn of the handle, 0 when it hangs down */
export const railBeside = (angle: number) => Math.sin(angle) * handleLength() * GROOVES_MIDDLE

/** The farthest place to the right for the ring of the handle, so the rail with its tags stays beside the wheel or the cart. */
export const farthestWithRail = ({ cart }: Room, count: number, way: number, angle: number) => cart.left - FREE_MM - reachOfRail(count, way) - railBeside(angle)

/** The farthest place for the middle of the rail over a shelf. The handle can still turn there and hang down. */
export const farthestOverShelf = (room: Room, count: number) => farthestWithRail(room, count, 1, 0) - handleLength() * GROOVES_MIDDLE
