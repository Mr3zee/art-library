/**
 * Where the books stand in the crate. `CrateLayout` of the client replaces this file when the crate gets its real books: it must give the same
 * places, so each device has the same answer to "does it fit?".
 */

/** The crate in millimeters. Its back is at `back`. No book in the room is drawn deeper than a board of the bookcase, so the crate isn't deeper either. */
export const CRATE = { back: -122, depth: 198, board: 5, post: 9 } as const

/** The books lean a little to the right, on the side of the crate or on each other. */
export const LEAN = -0.045
const BETWEEN_BOOKS = 0.3
/** The thinnest book has this thickness. With less free space, the crate is full. */
export const THINNEST_MM = 6
/** A book that is wider than this stands between the posts and not in front of them. */
export const BETWEEN_POSTS = CRATE.depth - 2 * (CRATE.board + CRATE.post) - 2

export interface BookSize {
  thicknessMm: number
  heightMm: number
  widthMm: number
}

/** The free space of the crate. All places are millimeters from its middle. */
export interface CrateSpace {
  /** The inner width. */
  width: number
  /** From the bottom to the upper edge. */
  rim: number
  /** A book that is higher than `over` meets the lever of the bookcase on its way in, so its foot can't be further to the left than `left`. */
  obstacles: readonly { over: number; left: number }[]
}

export interface CratePlan {
  /** The left end of the foot of each book, in the order of the books. */
  places: number[]
  /** The width that a thin and low book can still have. */
  free: number
  /** All books are in the free space. */
  isPossible: boolean
}

export const isWide = ({ widthMm }: BookSize) => widthMm > BETWEEN_POSTS

function leastLeft(book: BookSize, { width, obstacles }: CrateSpace): number {
  const side = -width / 2 + (isWide(book) ? CRATE.post + 1 : 1)
  return Math.max(side, ...obstacles.filter(({ over }) => book.heightMm > over).map(({ left }) => left))
}

/** The oldest book stands at the right side, and each newer one stands at the left of the one before it. @param books from the oldest to the newest one */
export function planCrate(books: readonly BookSize[], space: CrateSpace): CratePlan {
  const right = space.width / 2 - space.rim * Math.tan(-LEAN) - BETWEEN_BOOKS
  let end = right
  let isPossible = true
  const places = books.map((book) => {
    const x = Math.min(end, right - (isWide(book) ? CRATE.post + 1 : 0)) - book.thicknessMm
    isPossible &&= x >= leastLeft(book, space)
    end = x - BETWEEN_BOOKS
    return x
  })
  const free = end - leastLeft({ thicknessMm: 0, heightMm: 0, widthMm: 0 }, space)
  return { places, free: Math.max(0, free), isPossible }
}

/** One more book fits beside the other ones. */
export const fitsInCrate = (inside: readonly BookSize[], book: BookSize, space: CrateSpace) => planCrate([...inside, book], space).isPossible

export const isCrateFull = (inside: readonly BookSize[], space: CrateSpace) => planCrate(inside, space).free < THINNEST_MM
