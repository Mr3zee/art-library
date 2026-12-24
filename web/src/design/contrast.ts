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
  const [red = 0, green = 0, blue = 0] = linearChannels(color)
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

export function channels(color: string): number[] {
  return [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16))
}

/** The amounts of red, green, and blue light, from 0 to 1. */
export function linearChannels(color: string): number[] {
  return channels(color).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
}

/** The opposite of `linearChannels`. With `Math.floor` or `Math.ceil`, the color is never lighter or never darker than the light. */
export function fromLinear(light: readonly number[], round = Math.round): string {
  const values = light.map((value) => round(255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055)))
  return `#${values.map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

/** The strength of a color, as the chroma of OKLCH: 0 is gray, and the strongest color of a screen has 0.32. */
export function chromaOf([red = 0, green = 0, blue = 0]: readonly number[]): number {
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
  return Math.hypot(1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)
}
