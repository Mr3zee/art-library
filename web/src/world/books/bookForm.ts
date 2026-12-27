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

/**
 * The numbers of the ribbon on a spine for the shader, see `hangSilk` in `bookMaterial.ts`.
 *
 * @param ledge how far the lower book of the stack stands out to the reader
 * @param aboveBoard the way from the foot of a lying book to its board
 */
export const ribbonTraits = (threads: number, swing: number, ledge: number, aboveBoard: number) =>
  [threads + Math.round((Math.max(-15, Math.min(15, ledge)) + 16) * 8), swing, aboveBoard] as const
