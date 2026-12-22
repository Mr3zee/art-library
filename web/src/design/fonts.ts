/** The self-hosted families that a design can use, with their fallback. */
export const fontFamilies = {
  'EB Garamond Variable': 'Georgia, serif',
  'Playfair Display Variable': 'Georgia, serif',
  'Oswald Variable': 'Impact, sans-serif',
  'Josefin Sans Variable': 'Futura, sans-serif',
  'Caveat Variable': 'cursive',
  'Special Elite': 'Courier, monospace',
} as const

export type FontFamily = keyof typeof fontFamilies

export function isFontFamily(value: unknown): value is FontFamily {
  return typeof value === 'string' && Object.hasOwn(fontFamilies, value)
}
