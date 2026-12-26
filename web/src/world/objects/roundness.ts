/** The largest distance between a facet and the real curve. At four times the usual size of the room and 2 pixels for one, it is a third of a pixel. With a half of a pixel, the corners show. */
export const CHORD_MM = 0.05
/** The largest angle between two facets, for the light on them. */
export const MOST_TURN = Math.PI / 7.5

/** The fewest facets of a circle, by its radius in millimeters: a wire of a half of a millimeter is 6 pixels thick at four times the usual size. */
const FEWEST = [[0.65, 6], [1, 8], [1.6, 10], [2.5, 12]] as const

/** How many facets a circle needs, so nobody sees one near. */
export function facetsOf(radius: number): number {
  const byLight = FEWEST.find(([most]) => radius <= most)?.[1] ?? (2 * Math.PI) / MOST_TURN
  const byOutline = radius > 2.5 ? Math.PI / Math.acos(1 - CHORD_MM / radius) : 0
  return Math.ceil(Math.max(byLight, byOutline))
}

/** The facets around the hole of a ring. The line of light on its wire bends at each facet, so a ring needs more of them than its outline. */
export function facetsOfRing(radius: number, wire: number): number {
  const byLight = radius >= 4 ? 48 : 0
  // A ring hangs on its top and stands on its foot, so it has a corner at each quarter, and the contact is exact.
  return Math.ceil(Math.max(byLight, facetsOf(radius + wire)) / 4) * 4
}

/**
 * The place of the brushed metal on a round piece. The scratches of a lathe go around the axis, and they have the same size on a small and on a
 * large piece. `SolidBuilder.add` and the material multiply these values, and one turn is a whole number of tiles, so there is no seam.
 */
export const GRAIN_OF_ROUND = {
  around: (radius: number) => Math.max(1, Math.round((2 * Math.PI * radius) / 60)) * (60 / 130),
  across: 1 / 65,
}
