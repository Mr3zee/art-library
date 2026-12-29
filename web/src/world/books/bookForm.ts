/** The marks on the front of a book, in millimeters. The parts and the shader of the covers, which draws their shadows, have the same numbers. */
export const FRONT_MARKS = {
  /** The sticker is this far from the edge that opens. */
  fromEdge: 7,
  /** The width of the sticker. */
  sticker: 19,
  /** The height of the lower edge of the sticker. */
  foot: 6.5,
} as const

/** How deep the pages of an open book go down into the fold, and how far from the fold the curve goes. */
const GUTTER = { depth: 2.6, reach: 7 }
/** The places across an open page where its geometry has points, in parts of its width. */
export const ACROSS_PAGE = [0, 0.012, 0.03, 0.06, 0.1, 0.16, 0.26, 0.5, 1] as const

/** The height of an open page below its flat part, this far from the fold. */
export const gutterAt = (fromFold: number): number => GUTTER.depth * Math.exp(-Math.max(0, fromFold) / GUTTER.reach)

/** Where the ribbon comes out below a shut book: this high over the foot, and this far from the surface of the spine. */
export const FOOT_EXIT = { up: 0.25, out: -0.5 } as const

/** The ribbon hangs this far in front of the edge of its board, because the holder of a shelf label is 2 mm thick. */
export const BEFORE_BOARD_MM = 3

/** The middle of the ribbon of a lying book is this far from its foot. So the ribbon is beside the sticker, and not in front of the next book. */
export const LYING_FOOT_MM = 2.4

/** The ribbon of a book in the crate or on the lift is pulled in so far that nothing of it hangs out. */
export const PULLED_IN_MM = 40

/** The place of the board below a book. */
export interface RibbonGround {
  /** The way from the foot of the book down to the board. */
  above: number
  /** The depth of the front edge of the board. */
  front: number
}

const between = (low: number, value: number, high: number) => Math.max(low, Math.min(high, value))

/**
 * The numbers of the ribbon of a shut book for the shader, see `readSilk` in `bookMaterial.ts`. The third one has two numbers, and it is always an integer
 * below 2^24, so a 32-bit float keeps it.
 *
 * @param ledge for a lying book, how far the lower book of the stack stands out to the reader; for the others, how far the ribbon is pulled in
 */
export const ribbonTraits = (threads: number, swing: number, ledge: number, { above, front }: RibbonGround) =>
  [threads + Math.round((between(-15, ledge, PULLED_IN_MM) + 16) * 4), swing, Math.round(between(0, above, 511) * 8) + 4096 * Math.round((between(-250, front, 760) + 256) * 4)] as const

/** The way of a ribbon around the corner of its book, from the spine to the joint of the front. */
export const AROUND_FOOT = {
  /** On the front, the ribbon lies beside the spine, this far from the edge of the board. */
  onFront: 1.5,
  /** The way around the corner, in parts of the width of the ribbon. */
  corner: 1.2,
} as const

/** The free part of the pages in which the ribbon is fixed, for a thin book. */
const FIXED_MM = { deep: 10, boards: 2.5 }

/**
 * The place on a front where its print begins, in millimeters from the middle of the spine. The joint of the board is before it.
 *
 * @param back see `aroundFoot`
 */
export const printStart = (back: number): number => Math.max(13, back + 9)

/**
 * The place of a ribbon at the foot of its book. It comes out of the pages, and while the book turns its front to the reader, the ribbon goes along the
 * spine, around the corner, and to the joint of the front. It has one length and one width on the whole way.
 *
 * @param wide the width of the ribbon
 * @param place its place on the spine
 * @param out how far it is from the spine
 * @param back how far the boards begin behind the middle of a round spine
 * @param turned how far the book shows its front, from 0 to 1
 * @returns the left end of the ribbon in the book, its angle around the upright axis, and how deep it goes into the pages, in parts of its usual depth
 */
export function aroundFoot({ thickness, wide, place, out, back }: { thickness: number; wide: number; place: number; out: number; back: number }, turned: number): { x: number; z: number; angle: number; deep: number } {
  const onSpine = thickness - wide - place
  const corner = AROUND_FOOT.corner * wide
  const way = turned * (onSpine + corner + AROUND_FOOT.onFront)
  const share = Math.max(0, Math.min(1, (way - onSpine) / corner))
  const angle = (share * Math.PI) / 2
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
  // The ribbon always touches the corner or lies on one of its two sides, so it never goes through the book.
  const left = -wide * (1 - share) - Math.max(0, onSpine - way) + Math.max(0, way - onSpine - corner)
  return { x: thickness + cos * left + sin * out * cos, z: -sin * left + cos * out * cos - back * share * share * (3 - 2 * share), angle, deep: 1 - sin * (1 - Math.min(1, (thickness - FIXED_MM.boards) / FIXED_MM.deep)) }
}
