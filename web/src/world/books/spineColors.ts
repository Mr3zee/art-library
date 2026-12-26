import { channels, chromaOf, contrast, fromLinear, linearChannels, luminance, READABLE_CONTRAST } from '../../design/contrast.ts'
import type { Tokens } from '../../design/schema.ts'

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
  const { textColor } = look
  const isInkLight = luminance(textColor) > luminance(look.spineColor)
  // A dyed color goes a little away from its ink, so the last bit of a channel can't make the text less readable.
  const cloth = look.binding === 'PAPER' ? look.spineColor : dye(look.spineColor, tokens['color.cloth.max-chroma'], isInkLight ? Math.floor : Math.ceil)
  const gold = tokens['color.ink.gold']
  const isGilded = look.binding !== 'PAPER' && contrast(gold, cloth) >= READABLE_CONTRAST
  return {
    cloth,
    ink: isGilded ? gold : textColor,
    // The panel goes away from the ink, so its contrast is higher than the contrast of the cloth.
    panel: mix(cloth, tokens[isInkLight ? 'color.shadow' : 'color.paper.light'], PANEL_SHARE),
  }
}

const PANEL_SHARE = 0.2
/** Each step halves the error. More steps change no channel. */
const DYE_STEPS = 10

/** The same color with less strength. Its luminance stays, so its text is as readable as before. */
export function dye(color: string, maxChroma: number, round = Math.round): string {
  const light = linearChannels(color)
  if (chromaOf(light) <= maxChroma) return color
  const gray = luminance(color)
  const mixed = (share: number) => light.map((channel) => gray + (channel - gray) * share)
  let low = 0
  let high = 1
  for (let step = 0; step < DYE_STEPS; step++) {
    const middle = (low + high) / 2
    if (chromaOf(mixed(middle)) > maxChroma) high = middle
    else low = middle
  }
  return fromLinear(mixed(low), round)
}

function mix(color: string, other: string, share: number): string {
  const second = channels(other)
  const mixed = channels(color).map((channel, index) => Math.round(channel * (1 - share) + (second[index] ?? 0) * share))
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

/** A color of the design that lets the ground through. @param alpha from 0 to 1 */
export const fade = (color: string, alpha: number): string => `${color}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`
