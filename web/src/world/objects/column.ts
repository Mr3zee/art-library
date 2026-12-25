import type { BufferGeometry } from 'three'
import type { Room } from '../room.ts'
import { COLUMN_MM, type Side } from '../ways.ts'
import { WALL_Z } from './parts.ts'
import { SolidBuilder } from './SolidBuilder.ts'

const HALF = COLUMN_MM / 2
/** How far the column comes out of the wall. */
export const COLUMN_DEPTH = 190
/** It goes on above a very high window. */
const HEIGHT = 2600
/** The strip on the floor where the boards of two rooms meet. */
const STRIP = { half: 17, high: 2.4, front: 1700 }
/** The two halves don't touch, so the joint between two woods is a fine dark line. */
const JOINT = 0.4

/**
 * The half of the column that this room owns, from the wall to the reader, and its half of the strip on the floor. The other half belongs to
 * the next room and has the wood of that room.
 */
export function buildHalfColumn({ ends, floor }: Room, side: Side): BufferGeometry {
  const wood = new SolidBuilder()
  const middle = ends[side]
  const add = (reach: number, y: number, z: number, height: number, depth: number, bevel: number, seed: number, grain: 'x' | 'y' | 'z', tint = 1) => {
    // The room is at the left of its right column.
    const x = side === 'right' ? middle - reach : middle + JOINT
    wood.block({ x, y, z, width: reach - JOINT, height, depth, bevel, grain, seed: seed + (side === 'right' ? 0 : 7), tint })
  }
  add(HALF, floor, WALL_Z, HEIGHT, COLUMN_DEPTH, 4, 301, 'y')
  // A flat field on the front.
  add(HALF - 15, floor + 108, WALL_Z + COLUMN_DEPTH - 6, HEIGHT, 11, 4, 302, 'y', 1.07)
  add(HALF + 9, floor, WALL_Z, 78, COLUMN_DEPTH + 14, 5, 303, 'x')
  add(HALF + 5, floor + 76, WALL_Z, 11, COLUMN_DEPTH + 9, 4, 304, 'x')
  add(STRIP.half, floor - 1, WALL_Z + COLUMN_DEPTH + 14, STRIP.high + 1, STRIP.front, 1.4, 305, 'z', 0.92)
  return wood.build()
}
