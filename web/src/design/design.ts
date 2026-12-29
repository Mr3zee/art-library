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

/** Latin and Latin Extended letters: the texts of the app have them. The files for the other letters load with the first text that needs them, see `letters.ts`. */
const SAMPLE_TEXT = 'Aé ŁőŞ'
const FONT_TIMEOUT_MS = 2500
/** Each font has the same weight in the pictures of the texts. */
const faces = () => Object.keys(fontFamilies).map((name) => `600 16px "${name}"`)

const listeners = new Set<() => void>()
let arrivals = 0

/** Another number after each [loadLetters]. A picture of a text that has the same number has the same letters. */
export const lettersSoFar = () => arrivals

/**
 * Runs `listener` each time the files of a [loadLetters] are there. WebKit has no `loadingdone` event for the fonts of a style sheet, so the app
 * tells it itself.
 *
 * @returns ends it
 */
export function onLetters(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Loads the files of all fonts for these letters. The promise never fails. @param more other files that the texts wait for */
export async function loadLetters(letters: string, ...more: Promise<unknown>[]): Promise<void> {
  await Promise.allSettled([...more, ...faces().map((face) => document.fonts.load(face, letters))])
  arrivals++
  for (const listener of listeners) listener()
}

/**
 * Loads the fonts for the texts in the pictures. A slow font doesn't stop the app: the texts are drawn again when it
 * arrives.
 *
 * @param more other files that the texts wait for
 */
export async function loadFonts(...more: Promise<unknown>[]): Promise<void> {
  await Promise.race([loadLetters(SAMPLE_TEXT, ...more), new Promise((resolve) => setTimeout(resolve, FONT_TIMEOUT_MS))])
}
