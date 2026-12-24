/** The quarters of a rating above its whole part: 0 to 3. */
export type Quarters = 0 | 1 | 2 | 3

export const quartersOf = (rating: { quarters: number }) => (rating.quarters % 4) as Quarters

/** The whole part of a rating: the number in the ring. */
export const wholeOf = (rating: { quarters: number }) => Math.floor(rating.quarters / 4)

/**
 * The filled part of the ring round a rating (P-083), as the data of an SVG path. It starts at the top and goes clockwise,
 * and the middle of the ring is at 0, 0. The sticker on the spine and the print on the card draw the same path.
 *
 * @param radius to the middle of the stroke
 */
export function ringFill(quarters: Quarters, radius: number): string {
  if (quarters === 0) return ''
  const end = [[radius, 0], [0, radius], [-radius, 0]][quarters - 1] ?? [0, 0]
  return `M 0 ${String(-radius)} A ${String(radius)} ${String(radius)} 0 ${quarters === 3 ? '1' : '0'} 1 ${end.join(' ')}`
}
