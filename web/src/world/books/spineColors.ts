import { channels, contrast, luminance, READABLE_CONTRAST } from '../../design/contrast.ts'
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

function mix(color: string, other: string, share: number): string {
  const second = channels(other)
  const mixed = channels(color).map((channel, index) => Math.round(channel * (1 - share) + (second[index] ?? 0) * share))
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}
