/** The place of the ink pad with the stamp beside it, in millimeters of the book. */
export const PAD = { width: 41, height: 34 }
/** The height of the pad with its felt. */
export const PAD_MM = 4.4
/** The tin with the felt lies below, and its open lid lies above it. Y goes up, and the origin is the middle of `PAD`. */
export const PAD_PARTS = { tin: { x: 9.2, y: -7.8 }, size: { width: 22, height: 15 }, gap: 0.6 }
/** The stamp lies on its side: the middle of its rubber, and the turn of its handle to the left in radians. */
export const STAMP_AT_REST = { x: -11.8, y: -17, turn: 0.09 }
/** The stamp takes its ink here. */
export const INK_AT = { x: PAD_PARTS.tin.x, y: PAD_PARTS.tin.y }

/** The pad wants to lie here on the pocket, and it can go this far over the right end of it. */
const SHARE = 0.84
const OVER = 4.5

/** The middle of the place on the X axis. @param pocket the pocket of the card, in CSS pixels @param unit CSS pixels for one millimeter */
export function padMiddle(pocket: { left: number; width: number }, unit: number): number {
  return pocket.left + Math.min(pocket.width * SHARE, pocket.width + (OVER - PAD.width / 2) * unit)
}
