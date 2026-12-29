import type { Room } from '../room.ts'
import type { SheetPose } from '../papers/drawnOut.ts'

/** The sizes of the porter's trolley in millimeters. X counts from the left end of its deck. */
export const TROLLEY = {
  width: 424,
  /** From the front of the bookcase to the back and to the front of the deck. The chair of the reading corner comes to 21. */
  back: 26,
  front: 220,
  /** The card holder is in front of the deck. A thing in a hand passes in front of this depth, with 2 mm of air. The first lane of the books starts at 233. */
  reach: 224,
  /** The height of the deck above the floor, and its thickness. */
  high: 76,
  thick: 28,
  /** The deck starts so far to the right of the end of the bookcase. The handle is then in front of its side, and the first books are in front of the bay. */
  fromEnd: 56,
  wheel: { radius: 20, wide: 12, inset: 34 },
  /** The steel plates that keep the books on the deck, from the left. The books of a bundle stand between two of them. */
  dividers: [
    { x: 12, high: 86 },
    { x: 200, high: 60 },
    { x: 416, high: 86 },
  ],
  dividerThick: 5,
  /** The dividers don't come up to the ends of the deck in the depth. */
  dividerDepth: { back: 14, front: 24 },
  /** The spaces for the bundles, as `TrolleyShape` in `shared/client` has them. */
  spaces: [
    { left: 19, width: 178 },
    { left: 207, width: 206 },
  ],
  /** The spines of all books are in one line, this far behind the front of the deck. */
  spines: 7,
  /** The tube at the left end that a porter pushes. Its front post is beside the spines, so no book hides it. */
  handle: { x: 5, high: 262, radius: 4.2, grip: 6.4, back: 16, front: 12 },
  /** The high back: a painted sheet, and a tube around it. It hides the shelf behind the load, so the load doesn't look like one more row of that shelf (P-303). */
  sheet: { left: 14, right: 418, high: 226, z: 22, thick: 4, tube: 3.4 },
  /** The slot at the back of the deck where the packing slip stands. */
  pocket: { z: 3.5, middle: 212, deep: 20, width: 290 },
  label: { left: 138, width: 172, height: 20 },
  stencil: { left: 24, width: 84, height: 18 },
} as const

/** An open string hangs over the front of the deck here, from its left end: between the word and the label for the left bundle, and right of the label. */
export const STRING_HANGS = [122, 336] as const

/** Where the trolley stands while the reader unpacks. `x` is the left end of the deck. */
export interface TrolleyPlace {
  x: number
  floor: number
  /** The top of the deck, where the books stand. */
  top: number
  /** The depth of the spines. */
  spines: number
}

export const trolleyPlace = ({ bookcase, floor }: Pick<Room, 'bookcase' | 'floor'>): TrolleyPlace => ({
  x: bookcase.left + TROLLEY.fromEnd,
  floor,
  top: floor + TROLLEY.high,
  spines: TROLLEY.front - TROLLEY.spines,
})

/** The part of the front that the trolley needs while it stands, with its handle and the highest books. */
export function trolleyRegion({ x, floor, top }: TrolleyPlace, highestBook: number) {
  return { left: x, right: x + TROLLEY.width, bottom: floor, top: top + Math.max(TROLLEY.handle.high, highestBook) }
}

/** The part of the room that the reader sees on the plane z = 0, and the distance of the eye from it. */
export interface View {
  x: number
  width: number
  distance: number
}

/** The shade on the bookcase is so much wider than the deck at each side, and so much higher than the books. It is near the bookcase, because the
 * slip leans back on its way and its foot must stay in front of the shade. */
export const BACK_SHADE = { around: 56, over: 52, z: 8 } as const

/** The shade on the floor is wider than the deck by this, and a turn of the lens must not show it either. */
export const HIDDEN_MM = 10

/**
 * How far the trolley goes to the left until nobody sees any of it.
 *
 * The reader sees less of a nearer plane. So the shade on the bookcase leaves the view last: it is wider than the trolley and behind it.
 *
 * @param views each place where the camera can stand while the trolley is out. The camera of a narrow window goes from bay to bay.
 */
export function outOfView({ x }: Pick<TrolleyPlace, 'x'>, views: readonly View[]): number {
  const edgeAt = (z: number) => Math.min(...views.map((view) => view.x - (view.width / 2) * (1 - z / view.distance)))
  const edge = Math.min(edgeAt(TROLLEY.sheet.z) - HIDDEN_MM, edgeAt(BACK_SHADE.z) - BACK_SHADE.around)
  return Math.min(0, edge - (x + TROLLEY.width))
}

/** The time for a way of the trolley, in seconds: a loaded trolley starts and stops slowly, and a long way is faster than a short one. */
export function rollSeconds(way: number, isLeaving: boolean): number {
  const [least, most] = isLeaving ? [0.9, 1.5] : [1.2, 1.9]
  return least + (most - least) * Math.min(1, Math.max(0, (Math.abs(way) - 500) / 660))
}

/** One way of the trolley along the floor. It starts with the speed that the trolley has, and it stops softly. */
export class Roll {
  readonly to: number
  private readonly from: number
  private readonly speed: number
  private readonly seconds: number
  private time = 0

  /** @param speed the speed at the start, in millimeters for each second */
  constructor(from: number, to: number, speed: number, seconds: number) {
    this.from = from
    this.to = to
    this.speed = speed
    this.seconds = seconds
  }

  /** @returns the place, and `null` as the speed after the end */
  step(seconds: number): { at: number; speed: number | null } {
    this.time = Math.min(this.seconds, this.time + seconds)
    if (this.time >= this.seconds) return { at: this.to, speed: null }
    const share = this.time / this.seconds
    const way = this.to - this.from
    const start = this.speed * this.seconds
    // A curve without a jump of the force at its two ends.
    const at = share ** 3 * (10 - 15 * share + 6 * share ** 2)
    const slope = 30 * share ** 2 * (1 - share) ** 2
    const own = share * (1 - share) ** 3 * (1 + 3 * share)
    const ownSlope = (1 - share) ** 2 * (1 + 2 * share - 15 * share ** 2)
    return { at: this.from + way * at + start * own, speed: (way * slope + start * ownSlope) / this.seconds }
  }
}

/** The angle of a wheel after this way to the right, in radians. The reader sees it turn clockwise. */
export const wheelAngle = (way: number) => -way / TROLLEY.wheel.radius

/** The slip in its slot: the middle of the sheet from the left end of the deck, and its height in the room. */
export function slipHome(place: TrolleyPlace, height: number): SheetPose {
  const { pocket } = TROLLEY
  return { x: place.x + pocket.middle, y: place.top - pocket.deep + height / 2, z: TROLLEY.back + pocket.z, tilt: 0 }
}

/** The air between two books of a bundle. The string holds them together. `TrolleyShape` in `shared/client` leaves space for it. */
const BESIDE_MM = 0.3

/** A book on the deck: the left end of its foot at the spine, from the left end of the deck. */
export interface DeckBook {
  x: number
  thickness: number
  depth: number
  height: number
}

/** The books of one bundle stand side by side from the left end of their space, with their spines in one line. @param space 0 for the left one */
export function standInSpace(sizes: readonly { thickness: number; depth: number; height: number }[], space: number): DeckBook[] {
  let x = TROLLEY.spaces[space]?.left ?? 0
  return sizes.map(({ thickness, depth, height }) => {
    const book = { x, thickness, depth, height }
    x += thickness + BESIDE_MM
    return book
  })
}

/** A corner of the string around a bundle: from the middle of the bundle to the side, and from the spines back. */
export interface StringPoint {
  x: number
  z: number
}

/** The middle of a bundle, from the left end of the deck. */
export const middleOfBundle = (books: readonly DeckBook[]): number => {
  const [first, last] = [books[0], books.at(-1)]
  return first && last ? (first.x + last.x + last.thickness) / 2 : 0
}

/**
 * The way of the string around the back of a bundle. A tight string touches only the corners that stand out, so it goes around a deep book and past a
 * less deep one.
 */
export function stringWay(books: readonly DeckBook[]): StringPoint[] {
  const middle = middleOfBundle(books)
  const corners = books.flatMap(({ x, thickness, depth }) => [{ x: x - middle, z: -depth }, { x: x + thickness - middle, z: -depth }])
  const [first, last] = [corners[0], corners.at(-1)]
  if (!first || !last) return []
  const way: StringPoint[] = []
  for (const point of [{ x: first.x, z: 0 }, ...corners, { x: last.x, z: 0 }]) {
    for (;;) {
      const [before, corner] = [way.at(-2), way.at(-1)]
      if (!before || !corner || (corner.x - before.x) * (point.z - corner.z) - (corner.z - before.z) * (point.x - corner.x) > 1e-9) break
      way.pop()
    }
    way.push(point)
  }
  return way
}
