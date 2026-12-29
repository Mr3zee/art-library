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
