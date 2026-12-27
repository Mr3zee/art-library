import type { Vector3 } from 'three'
import { behind, type Room } from '../room.ts'
import { WALL_Z } from './parts.ts'

/** The height of the ring with its first tag below the hook, in millimeters. The other tags can go down behind the crate. */
export const RING_HANG_MM = 64
/** The spare label holders take this much space below their place, and the plate of the hook needs a little more. */
const BELOW_SPARE_MM = 21
/** The nail of the spare label holders is so far above their place. */
export const SPARE_DROP_MM = 17

/**
 * The hook of the ring with the old labels, on the wall between the bookcase and the cart. The ring hangs below the spare label holders, because its
 * tags need the free wall there.
 */
export const ringPlace = ({ spare }: Pick<Room, 'spare'>): { x: number; y: number } => ({ x: spare.x, y: spare.y - BELOW_SPARE_MM })

/** The nail of the spare label holders, on its shaft. */
export const sparePin = (room: Room): Vector3 => behind(room, room.spare.x, room.spare.y + SPARE_DROP_MM, WALL_Z + 6)
