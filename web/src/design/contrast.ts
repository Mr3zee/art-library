/** Text is readable from this contrast ratio of WCAG 2. */
export const READABLE_CONTRAST = 4.5

/** The contrast ratio of two colors such as `#a1b2c3`, from 1 to 21. */
export function contrast(first: string, second: string): number {
  return contrastOf(luminance(first), luminance(second))
}

/** The contrast ratio of two values of `luminance`. */
export function contrastOf(first: number, second: number): number {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

/** The brightness of a color for the eye, from 0 to 1. */
export function luminance(color: string): number {
  const [red = 0, green = 0, blue = 0] = channels(color).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

export function channels(color: string): number[] {
  return [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16))
}
