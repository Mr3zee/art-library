/**
 * The first number of `shares` in the shader of the covers for a drawn title that the reader saw on the front. It stays on the cover when the
 * book turns to its side: a print doesn't go away. The engine imports it from here, because the shader is in the script of the objects.
 */
export const KEPT_TITLE = 1.25

/** The marks on the front of a book, in millimeters. The parts and the shader of the covers, which draws their shadows, have the same numbers. */
export const FRONT_MARKS = {
  /** The ribbon and the sticker are over each other, this far from the edge that opens. */
  fromEdge: 7,
  /** The width of the ribbon. It is the same on each book. */
  ribbon: 11,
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
