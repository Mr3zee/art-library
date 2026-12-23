/** The part of the room in a first picture, in millimeters of the plane of the bookcase front. */
interface Picture {
  area: { left: number; right: number; bottom: number; top: number }
  /** The width in pixels. */
  width: number
  /** The window whose camera takes the picture. */
  window: { width: number; height: number }
}

/** A window that is wider or higher than these pictures shows only more dark wall. */
export const PICTURES: Record<'wide' | 'narrow', Picture> = {
  wide: { area: { left: -800, right: 2168, bottom: -330, top: 1170 }, width: 960, window: { width: 1380, height: 800 } },
  narrow: { area: { left: 0, right: 960, bottom: -330, top: 1350 }, width: 330, window: { width: 390, height: 844 } },
}

/** The place of the flame when the match starts to burn. In a narrow window, the first bay is in the view. */
export const MATCH = {
  wide: { x: 706, y: 372, z: 130 },
  narrow: { x: 262, y: 372, z: 130 },
}

/** The wood of the shutter. The length is one tile of the grain, so the picture repeats without a seam. */
export const SLATS = { count: 6, width: 1300, height: 34, pixels: { width: 720, height: 204 } }
