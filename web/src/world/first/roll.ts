/** A part of the window that shows the shutter, in CSS pixels from the upper edge of the window. */
interface Band {
  top: number
  /** `null` is the rest of the window. */
  height: number | null
  /** The height of a slat there, as a share of its real height. */
  scale: number
  start: number
}

/** The slats on the drum, from below. Each part has the same length of slats and turns by the same angle, so the reader sees less and less of it. */
const PARTS = 6
const LENGTH = 30
const HEIGHTS = Array.from({ length: PARTS }, (_, part) => Math.round(LENGTH * Math.cos(((part + 0.5) / PARTS) * (Math.PI / 2))))
const top = HEIGHTS.reduce((sum, height) => sum + height, 0)

/** How far the shutter goes above the window, so that the drum has all of it. */
export const ABOVE = 70

/** The flat shutter, and the parts of it that turn away onto the drum above the window. */
export const BANDS: readonly Band[] = [
  { top, height: null, scale: 1, start: 0 },
  ...HEIGHTS.map((height, index) => {
    const lower = top - HEIGHTS.slice(0, index).reduce((sum, each) => sum + each, 0)
    const scale = height / LENGTH
    return { top: lower - height, height, scale, start: lower - (top - index * LENGTH) * scale }
  }),
]

/** @param lifted how far the shutter is up, in pixels of its flat part. All bands stay connected. */
export const placeCloth = ({ start, scale }: Band, lifted: number) => `translateY(${String(Math.round((start - lifted * scale) * 100) / 100)}px) scaleY(${String(Math.round(scale * 1000) / 1000)})`
