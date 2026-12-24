import { getCrateShape, type BookView } from 'art-library-client'

/** The crate in millimeters. Its back is at `back`. No book in the room is drawn deeper than a board of the bookcase, so the crate isn't deeper either. */
export const CRATE = { back: -122, depth: 198, board: 5, post: 9 } as const

/** The books lean a little to the right, on the side of the crate or on each other. */
export const LEAN = -0.045

/** A book in the crate. The client decides where it stands, and whether one more book fits: `CrateShape` in `shared/client` has the measures of this crate. */
export interface PlacedInCrate {
  book: BookView
  /** From the left wall to the left end of the foot. */
  offsetMm: number
}

const { betweenPostsMm } = getCrateShape()

/** The book is wider than the space between the posts at the corners, so it stands beside them. */
export const isWide = ({ widthMm }: Pick<BookView, 'widthMm'>) => widthMm > betweenPostsMm
