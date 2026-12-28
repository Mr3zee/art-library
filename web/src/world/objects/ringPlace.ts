import type { Vector3 } from 'three'
import { behind, type Room } from '../room.ts'
import { COURSES, type Course } from './caseMoves.ts'
import { WALL_Z } from './parts.ts'
import { RING } from './ringPlan.ts'

/** The part below the hook that the reader can press, in millimeters. It is above the books of a full crate. */
export const RING_HANG_MM = 65
/** The nail of the spare label holders is so far above their place. */
export const SPARE_DROP_MM = 17

/** The air between the lowest case and the upper edge of the crate, as the reader sees them. */
const AIR_MM = 3

/** The hook of the ring, where the ring rests. */
export const hookOf = (room: Room): Vector3 => behind(room, room.ring.x, room.ring.y, WALL_Z + RING.out)

/**
 * How a chosen case swings up in this room. The trays of a reading wheel go back to the wall, so they are as deep as the ring. The posts of a cart end in front
 * of it, and there the floor is nearer.
 */
export const courseIn = ({ wheel }: Pick<Room, 'wheel'>): Course => (wheel ? COURSES.deep : COURSES.wide)

/** How far the cases can hang down from the hook, so the reader sees all of them above the crate. @param crate its upper edge, and the depths of its back and of its front */
export function freeBelow(room: Room, { top, back, front }: { top: number; back: number; front: number }): number {
  const middle = room.height / 2
  // The place in the picture for the upper edge at a depth is the other way around as in `behind`.
  const shownAt = (z: number) => middle + (top - middle) / (behind(room, 0, middle + 1, z).y - middle)
  const edge = Math.max(shownAt(back), shownAt(front))
  return hookOf(room).y - behind(room, 0, edge, WALL_Z + RING.out).y - AIR_MM
}

/** The nail of the spare label holders, on its shaft. */
export const sparePin = (room: Room): Vector3 => behind(room, room.spare.x, room.spare.y + SPARE_DROP_MM, WALL_Z + 6)
