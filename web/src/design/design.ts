import '@fontsource-variable/caveat'
import '@fontsource-variable/eb-garamond'
import '@fontsource-variable/eb-garamond/wght-italic.css'
import '@fontsource-variable/josefin-sans'
import '@fontsource-variable/oswald'
import '@fontsource-variable/playfair-display'
import '@fontsource/special-elite'
import './companions.css'
import { toStyleSheet } from './css.ts'
import { fontFamilies } from './fonts.ts'
import type { Tokens } from './schema.ts'
import { parseDesign } from './validate.ts'
import warmStudy from './warm-study.design.json'

export const tokens: Tokens = parseDesign(warmStudy).tokens

/** Sets the CSS variables of the design. */
export function applyDesign() {
  const sheet = document.createElement('style')
  sheet.textContent = toStyleSheet(tokens)
  document.head.append(sheet)
}

/** Latin, Latin Extended, and Cyrillic letters. A font has one file for each group of letters. */
const SAMPLE_TEXT = 'Aé ŁőŞ Яжї'
const FONT_TIMEOUT_MS = 2500
const faces = () => Object.keys(fontFamilies).map((name) => `600 16px "${name}"`)

/** All fonts for the texts in the pictures are there. */
export const areFontsLoaded = () => faces().every((face) => document.fonts.check(face, SAMPLE_TEXT))

/**
 * Loads the fonts for the texts in the pictures. A slow font doesn't stop the app: the texts are drawn again when it
 * arrives.
 */
export async function loadFonts(): Promise<void> {
  const fonts = faces().map((face) => document.fonts.load(face, SAMPLE_TEXT))
  await Promise.race([Promise.allSettled(fonts), new Promise((resolve) => setTimeout(resolve, FONT_TIMEOUT_MS))])
}
