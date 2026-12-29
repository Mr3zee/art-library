import { readSizes, type LetterTable } from './letterTable.ts'

/**
 * The size of the letters that a layout measures, in pixels. `writeText` also draws them with it, and the canvas scales them.
 *
 * Some browsers round the width of each letter to a whole pixel. With small letters, a line in Chromium on Linux was up to 18% narrower or 7% wider than
 * on a Mac, so the same title had other lines there. With 100 px, the difference is at most 0.4%. Chromium also builds a variable font again for each
 * new size: up to 24 ms on a slow computer.
 */
const FONT_PX = 100

/** What the letters of a text look like, without their size. */
export interface Letters {
  /** The families as in CSS, with their fallback. */
  family: string
  weight: number
  /** More space after each letter, in parts of the size. */
  spacing?: number
  /** The font has no bold letters, so the browser makes them. Firefox makes small ones up to 9% wider than large ones. */
  isThickened?: boolean
}

/** The widths of the letters on the books, from the font files. Before they are there, the browser measures. */
let sizes: ReturnType<typeof readSizes> | null = null
/** The weight of the letters in that table. */
const BOOK_WEIGHT = 600

export const setSizes = (table: LetterTable) => { sizes = readSizes(table) }

let own: CanvasRenderingContext2D | null = null

function setFont(context: CanvasRenderingContext2D, { family, weight, spacing = 0 }: Letters, size = FONT_PX) {
  context.font = `${String(weight)} ${String(size)}px ${family}`
  context.letterSpacing = `${String(spacing * size)}px`
}

function measure(letters: Letters, text: string, size?: number, baseline: CanvasTextBaseline = 'alphabetic'): TextMetrics {
  own ??= document.createElement('canvas').getContext('2d')
  // A new canvas always has this context.
  if (!own) throw new Error()
  setFont(own, letters, size)
  own.textBaseline = baseline
  return own.measureText(text)
}

/** The width of a text, in parts of the size of its letters. */
export function widthOfText(letters: Letters, text: string): number {
  const [, family = ''] = letters.family.split('"')
  const known = letters.weight === BOOK_WEIGHT ? sizes?.(family, text) : null
  return known ? known.width + (letters.spacing ?? 0) * Array.from(text.normalize('NFC')).length : measure(letters, text).width / FONT_PX
}

/** How far the ink of a text goes above and below its baseline, in parts of the size of its letters. */
export function inkOfText(letters: Letters, text: string, baseline?: CanvasTextBaseline): { up: number; down: number } {
  const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = measure(letters, text, FONT_PX, baseline)
  return { up: up / FONT_PX, down: down / FONT_PX }
}

/**
 * Writes a text in the size with which the layout measured it. The color, the alignment, the baseline, and the direction are the ones of the context.
 *
 * @param size the size of the letters in the units of the context
 * @param high another height of the letters, for narrow ones
 */
export function writeText(context: CanvasRenderingContext2D, letters: Letters, size: number, text: string, x: number, y: number, high = size) {
  context.save()
  context.translate(x, y)
  context.scale(size / FONT_PX, high / FONT_PX)
  setFont(context, letters)
  context.fillText(text, 0, 0)
  context.restore()
}

/**
 * The width of a line that `writeLabel` draws. It has the usual large measure, so a label has the same lines on every system. Only a font that the browser
 * makes bold counts with its real size, when that is wider.
 */
export function widthOfLabel(letters: Letters, size: number, text: string): number {
  const width = widthOfText(letters, text) * size
  return letters.isThickened ? Math.max(width, measure(letters, text, size).width) : width
}

/**
 * Writes one line of a label or a sign with a font of its real size, so the letters keep their usual weight: when a browser makes a font bold itself, large
 * letters get thinner strokes. The layout measured other letters, so a line can be a little wider than there. It never gets wider than `room`.
 */
export function writeLabel(context: CanvasRenderingContext2D, letters: Letters, size: number, text: string, x: number, y: number, room: number) {
  setFont(context, letters, size)
  context.fillText(text, x, y, room)
}
