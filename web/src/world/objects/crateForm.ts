import { getCrateShape, type BookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import type { ItemSize } from '../books/itemKind.ts'
import type { Room } from '../room.ts'

/**
 * The crate in millimeters. It stands between the bookcase and the cart. Its front is behind the veil of an open book, so it gets dark too. Its back
 * is at `back`. No book in the room is drawn deeper than a board of the bookcase, so the crate isn't deeper either.
 */
export const CRATE = { back: -122, depth: 198, board: 5, post: 9 } as const

/** The crate is so far over the floor. */
export const CRATE_LIFT_MM = 0.8

/** The posts go down so far below the floor, beside the beams of the opening. Each post is nailed to one. */
export const POST_BELOW_MM = 16

/** The upper side of the bottom, from the floor of the room. */
export const CRATE_BOTTOM_MM = CRATE_LIFT_MM + 2 + CRATE.board
/** A pressed book stands so much higher. A tall one rises less, because its strip of paper goes to the front above it and below the counter of the lever. */
const RAISED_MM = { most: 60, least: 20 }
/** The strip with the air above and below it, at its largest, and the lower end of the counter below the axis of the lever. */
const STRIP_MM = 96
const COUNTER_MM = 64
export const raiseOf = (room: Room, height: number) => Math.max(RAISED_MM.least, Math.min(RAISED_MM.most, room.lever.y - COUNTER_MM - STRIP_MM - room.floor - CRATE_BOTTOM_MM - height))

/** The items lean a little to the right, on the side of the crate or on each other. */
export const LEAN = -0.045

/** A book in the crate. The client decides where it stands, and whether one more book fits: `CrateShape` in `shared/client` has the measures of this crate. */
export interface PlacedInCrate {
  book: BookView
  /** From the left wall to the left end of the foot. */
  offsetMm: number
}

const { betweenPostsMm } = getCrateShape()

/** The item is wider than the space between the posts at the corners, so it stands beside them. */
export const isWide = ({ depth }: Pick<ItemSize, 'depth'>) => depth > betweenPostsMm

/** The front of the crate with its tag, for the papers that must not cover it. */
export function crateFront({ crate, floor }: Room) {
  const half = tokens['size.crate-width'] / 2
  return { box: { left: crate.x - half, right: crate.x + half, bottom: floor, top: floor + tokens['size.crate-height'] }, z: CRATE.back + CRATE.depth + 4 }
}
