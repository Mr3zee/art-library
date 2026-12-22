import type { Tokens } from '../../design/schema.ts'

/** Text is readable from this contrast ratio of WCAG 2. */
export const READABLE_CONTRAST = 4.5

interface SpineLook {
  spineColor: string
  /** Has a readable contrast on `spineColor`. */
  textColor: string
  binding: string
}

interface SpineColors {
  cloth: string
  ink: string
  /** The field behind the title of the ornament `PANEL`. */
  panel: string
}

/** All texts of a spine have a readable contrast on the cloth and on the panel. */
export function colorsOfSpine(look: SpineLook, tokens: Tokens): SpineColors {
  const { spineColor: cloth, textColor } = look
  const gold = tokens['color.ink.gold']
  const isGilded = look.binding !== 'PAPER' && contrast(gold, cloth) >= READABLE_CONTRAST
  const isInkLight = luminance(textColor) > luminance(cloth)
  return {
    cloth,
    ink: isGilded ? gold : textColor,
    // The panel goes away from the ink, so its contrast is higher than the contrast of the cloth.
    panel: mix(cloth, tokens[isInkLight ? 'color.shadow' : 'color.paper.light'], PANEL_SHARE),
  }
}

const PANEL_SHARE = 0.2

export function contrast(first: string, second: string): number {
  const [low = 0, high = 0] = [luminance(first), luminance(second)].sort((a, b) => a - b)
  return (high + 0.05) / (low + 0.05)
}

function luminance(color: string): number {
  const [red = 0, green = 0, blue = 0] = channels(color).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function mix(color: string, other: string, share: number): string {
  const second = channels(other)
  const mixed = channels(color).map((channel, index) => Math.round(channel * (1 - share) + (second[index] ?? 0) * share))
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

function channels(color: string): number[] {
  return [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16))
}
