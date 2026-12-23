/** A book that stands on a board, seen from the front. The numbers have the meaning of `Pose`. */
export interface Standing {
  x: number
  lean: number
  thickness: number
  height: number
}

/** A book for one step of the motions. */
export interface RowBook extends Standing {
  /** Where the motion wants the book. `x` and `lean` are where it is. */
  wantedX: number
  wantedLean: number
  /** A book that is half in its gap. The other ones wait for it. */
  isFixed: boolean
}

export interface Sides {
  left: number
  right: number
}

/** Two books can press on each other this much. The layout has whole numbers. */
const SLACK_MM = 0.3
const SWEEPS = 3
const LEAN_STEPS = 7
/** The foot of a book that turns slides this much at most in one step. */
const GIVE_MM = 2

/** The right face of a book: its distance from `x` at a height. */
function rightAt({ lean, thickness }: Standing, y: number): number {
  return lean > 0 ? thickness / Math.cos(lean) - y * Math.tan(lean) : thickness + y * Math.tan(-lean)
}

/** The left face of a book: its distance from `x` at a height. */
function leftAt({ lean, thickness }: Standing, y: number): number {
  return lean >= 0 ? -y * Math.tan(lean) : thickness - thickness / Math.cos(lean) + y * Math.tan(-lean)
}

/** The least distance between the left ends of two books, so they only touch. */
export function spaceBetween(left: Standing, right: Standing): number {
  const top = Math.min(
    left.height * Math.cos(left.lean) + (left.lean > 0 ? left.thickness * Math.sin(left.lean) : 0),
    right.height * Math.cos(right.lean) + (right.lean < 0 ? right.thickness * Math.sin(-right.lean) : 0),
  )
  const foot = Math.max(left.lean > 0 ? left.thickness * Math.sin(left.lean) : 0, right.lean < 0 ? right.thickness * Math.sin(-right.lean) : 0)
  return Math.max(rightAt(left, foot) - leftAt(right, foot), rightAt(left, top) - leftAt(right, top))
}

const headLeft = (book: Standing) => book.x + Math.min(0, leftAt(book, book.height * Math.cos(book.lean)))
const headRight = (book: Standing) => book.x + Math.max(book.thickness, rightAt(book, book.height * Math.cos(book.lean)))

/**
 * Moves the books of a board to the wanted places as far as the books beside them and the sides let them. A row without
 * an overlap stays without one, so a book waits, or two books move together. The order of the books doesn't change.
 *
 * @param books from the left to the right
 */
export function moveRow(books: readonly RowBook[], sides: Sides | null) {
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const isBack = sweep % 2 === 1
    for (let step = 0; step < books.length; step++) {
      const at = isBack ? books.length - 1 - step : step
      const book = books[at]
      if (!book || book.isFixed) continue
      const [before, after] = [books[at - 1], books[at + 1]]
      if (book.x !== book.wantedX) moveX(book, before, after, sides)
      if (book.lean !== book.wantedLean) moveLean(book, before, after, sides)
    }
  }
}

function moveX(book: RowBook, before: RowBook | undefined, after: RowBook | undefined, sides: Sides | null) {
  const low = Math.max(before ? before.x + spaceBetween(before, book) : -Infinity, sides ? sides.left + book.x - headLeft(book) : -Infinity) - SLACK_MM
  const high = Math.min(after ? after.x - spaceBetween(book, after) : Infinity, sides ? sides.right + book.x - headRight(book) : Infinity) + SLACK_MM
  // A book that is in another one already goes away from it.
  if (book.wantedX > book.x) book.x = Math.max(book.x, Math.min(book.wantedX, high))
  else book.x = Math.min(book.x, Math.max(book.wantedX, low))
}

/**
 * Turns a book as far as its neighbors let it. Its foot gives way a little for that: a book that leans on another one and
 * has a third one at its foot can stand up only when it also slides.
 */
function moveLean(book: RowBook, before: RowBook | undefined, after: RowBook | undefined, sides: Sides | null) {
  const { x, lean } = book
  /** Puts the book at the nearest free place with this lean. @returns `false` when there is none */
  const turn = (share: number): boolean => {
    book.lean = lean + (book.wantedLean - lean) * share
    book.x = x
    const low = Math.max(before ? before.x + spaceBetween(before, book) : -Infinity, sides ? sides.left + x - headLeft(book) : -Infinity)
    const high = Math.min(after ? after.x - spaceBetween(book, after) : Infinity, sides ? sides.right + x - headRight(book) : Infinity)
    // A book that is in another one already doesn't go deeper.
    book.x = Math.max(low - slack.left, Math.min(high + slack.right, x))
    return book.x >= low - slack.left && book.x <= high + slack.right && Math.abs(book.x - x) <= GIVE_MM
  }
  const slack = { left: SLACK_MM, right: SLACK_MM }
  if (!turn(0)) {
    book.x = x
    slack.left = Math.max(SLACK_MM, before ? before.x + spaceBetween(before, book) - x : 0, sides ? sides.left - headLeft(book) : 0)
    slack.right = Math.max(SLACK_MM, after ? x + spaceBetween(book, after) - after.x : 0, sides ? headRight(book) - sides.right : 0)
  }
  if (turn(1)) return
  let [low, high] = [0, 1]
  for (let step = 0; step < LEAN_STEPS; step++) {
    const share = (low + high) / 2
    if (turn(share)) low = share
    else high = share
  }
  if (!turn(low)) Object.assign(book, { x, lean })
}

/** The gap for a book is open: the books that belong to its left and to its right are there. */
export function hasGap(book: Standing, left: readonly Standing[], right: readonly Standing[]): boolean {
  return left.every((other) => other.x + spaceBetween(other, book) <= book.x + SLACK_MM * 1.3) && right.every((other) => book.x + spaceBetween(book, other) <= other.x + SLACK_MM * 1.3)
}

/** The numbers of the books that can slide along the board. The other ones must pass in front of them. */
export function stayers(old: readonly number[]): Set<number> {
  // The longest run of books whose order doesn't change.
  const lengths: number[] = []
  const links: number[] = []
  old.forEach((x, index) => {
    lengths[index] = 1
    links[index] = -1
    for (let before = 0; before < index; before++) {
      if ((old[before] ?? 0) < x && (lengths[before] ?? 0) + 1 > (lengths[index] ?? 0)) {
        lengths[index] = (lengths[before] ?? 0) + 1
        links[index] = before
      }
    }
  })
  const found = new Set<number>()
  for (let at = lengths.indexOf(Math.max(0, ...lengths)); at >= 0; at = links[at] ?? -1) found.add(at)
  return found
}
