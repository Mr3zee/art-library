import type { Room } from '../room.ts'

/** The height of the ring with its first tag below the hook, in millimeters. The other tags can go down behind the crate. */
export const RING_HANG_MM = 59
/** The spare label holders take this much space below their place, and the plate of the hook needs a little more. */
const BELOW_SPARE_MM = 21

/**
 * The hook of the ring with the old labels, on the wall between the bookcase and the cart. The ring hangs below the spare label holders, because its
 * tags need the free wall there.
 */
export const ringPlace = ({ spare }: Pick<Room, 'spare'>): { x: number; y: number } => ({ x: spare.x, y: spare.y - BELOW_SPARE_MM })
