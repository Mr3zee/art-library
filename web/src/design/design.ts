import '@fontsource-variable/caveat'
import '@fontsource-variable/eb-garamond'
import '@fontsource-variable/eb-garamond/wght-italic.css'
import '@fontsource-variable/josefin-sans'
import '@fontsource-variable/oswald'
import '@fontsource-variable/playfair-display'
import '@fontsource/special-elite'
import { toStyleSheet } from './css.ts'
import { fontFamilies } from './fonts.ts'
import type { Tokens } from './schema.ts'
import { renderTextures } from './textures.ts'
import { parseDesign } from './validate.ts'
import warmStudy from './warm-study.design.json'

export const tokens: Tokens = parseDesign(warmStudy).tokens

/** Sets the CSS variables of the design. The promise ends when the textures and the fonts are ready. */
export async function applyDesign(): Promise<void> {
  const sheet = document.createElement('style')
  sheet.textContent = toStyleSheet(tokens)
  document.head.append(sheet)
  const [textures] = await Promise.all([renderTextures(tokens), loadFonts()])
  for (const [name, value] of Object.entries(textures)) {
    document.documentElement.style.setProperty(`--texture-${name}`, value)
  }
}

/** Latin, Latin Extended, and Cyrillic letters. A font has one file for each group of letters. */
const SAMPLE_TEXT = 'Aé ŁőŞ Яжї'
const FONT_TIMEOUT_MS = 2500

/**
 * The spines need the widths of the letters before the first render. A slow font doesn't stop the app: the
 * spines are measured again when it arrives, see `useFontVersion`.
 */
async function loadFonts() {
  const names = Object.keys(fontFamilies)
  const fonts = names.map((name) => document.fonts.load(`600 16px "${name}"`, SAMPLE_TEXT))
  await Promise.race([Promise.allSettled(fonts), new Promise((resolve) => setTimeout(resolve, FONT_TIMEOUT_MS))])
}
