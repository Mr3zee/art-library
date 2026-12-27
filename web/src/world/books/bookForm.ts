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

/**
 * The numbers of the ribbon on a spine for the shader, see `hangSilk` in `bookMaterial.ts`.
 *
 * @param ledge how far the lower book of the stack stands out to the reader
 * @param aboveBoard the way from the foot of a lying book to its board
 * @param turned how far the ribbon is around the head, see `aroundHead`
 */
export const ribbonTraits = (threads: number, swing: number, ledge: number, aboveBoard: number, turned = 0) =>
  [threads + Math.round((Math.max(-15, Math.min(15, ledge)) + 16) * 8) + 256 * Math.round(turned * 60), swing, aboveBoard] as const

/** The way of a ribbon around the head of its book. The shader of the covers has the same numbers for the shadow. */
export const AROUND_HEAD = {
  /** On the front, the ribbon lies beside the spine, this far from the edge of the board. */
  onFront: 1.5,
  /** The way around the corner, in parts of the width of the ribbon. */
  corner: 1.2,
} as const

/** The free part of the pages in which the ribbon is fixed, for a thin book. */
const FIXED_MM = { deep: 10, boards: 2.5 }

/**
 * The place on a front where its print begins, in millimeters from the middle of the spine. The ribbon hangs before it, so it never covers the print.
 *
 * @param back see `aroundHead`
 * @param ribbon the width of a ribbon
 */
export const printStart = (back: number, ribbon: number): number => Math.max(13, back + AROUND_HEAD.onFront + ribbon + 2.5)

/**
 * The place of a ribbon on the head of its book. It comes out of the pages, and while the book turns its front to the reader, the ribbon goes along the
 * spine, around the corner, and to the joint of the front. It has one length and one width on the whole way.
 *
 * @param wide the width of the ribbon
 * @param place its place on the spine
 * @param out how far it is from the spine
 * @param back how far the boards begin behind the middle of a round spine
 * @param turned how far the book shows its front, from 0 to 1
 * @returns the left end of the ribbon in the book, its angle around the upright axis, and how deep it goes into the pages, in parts of its usual depth
 */
export function aroundHead({ thickness, wide, place, out, back }: { thickness: number; wide: number; place: number; out: number; back: number }, turned: number): { x: number; z: number; angle: number; deep: number } {
  const onSpine = thickness - wide - place
  const corner = AROUND_HEAD.corner * wide
  const way = turned * (onSpine + corner + AROUND_HEAD.onFront)
  const share = Math.max(0, Math.min(1, (way - onSpine) / corner))
  const angle = (share * Math.PI) / 2
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
  // The ribbon always touches the corner or lies on one of its two sides, so it never goes through the book.
  const left = -wide * (1 - share) - Math.max(0, onSpine - way) + Math.max(0, way - onSpine - corner)
  return { x: thickness + cos * left + sin * out * cos, z: -sin * left + cos * out * cos - back * share * share * (3 - 2 * share), angle, deep: 1 - sin * (1 - Math.min(1, (thickness - FIXED_MM.boards) / FIXED_MM.deep)) }
}
