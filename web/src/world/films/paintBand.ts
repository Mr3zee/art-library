import type { BookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { fontFamilies, isFontFamily, type FontFamily } from '../../design/fonts.ts'
import { colorsOfBook, paintSticker, type Sticker } from '../books/paintSpine.ts'
import { breakLines, directionOf, remember } from '../books/textFit.ts'
import { BAND, LIP_MM } from './canForm.ts'
import { toCapitals } from '../../texts/Formats.ts'

/** One of so many cans has a pale band. The others are dark, so a full cabinet stays calm. */
const PALE = { of: 7, count: 2 }
/** The largest brightness of a dark band, from 0 to 255. With a brighter one, the title in the dark corner of the cabinet is too pale at night. */
const DARKEST_INK_GROUND = 64

/** The colors of the paper band. Without a poster, the color comes from the ID of the film, as for a book. */
export function bandColors(film: BookView): { paper: string; ink: string } {
  if (film.variation % PALE.of < PALE.count) return { paper: colors.band.paper, ink: colors.band.darkInk }
  const { cloth } = colorsOfBook(film)
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => Number.parseInt(cloth.slice(at, at + 2), 16))
  const share = Math.min(1, DARKEST_INK_GROUND / Math.max(1, 0.3 * r + 0.59 * g + 0.11 * b))
  return { paper: `#${[r, g, b].map((each) => Math.round(each * share).toString(16).padStart(2, '0')).join('')}`, ink: colors.band.paleInk }
}

/** All texts have one size of the font, and the canvas scales them. A new size of a variable font costs Chromium some milliseconds. */
export const FONT_PX = 100
/** From one line to the next one, and the height of a line with the accents over its capital letters, in parts of the size of the letters. */
export const LINE = 1
export const CAPITALS = 0.84
/** The space between the lips and the letters. */
const AIR_MM = 0.4
/** Letters of this size have 11 px in a window of 1150 × 650. No title and no year has smaller ones (P-172). */
export const LEAST_MM = 14
/** A larger size only makes a short title noisy. */
const LARGEST_MM = 17
export const STICKER_MM = 2 * BAND.ratingHalf
/** The sticker is paper with round corners, a cut edge, and a soft shadow. */
export const STICKER_CORNER_MM = 1.6
/** A year that needs narrower numbers than this isn't on the band. Only the thin can of a series has no space for it. */
const NARROWEST_YEAR = 0.8

export interface BandTitle {
  font: FontFamily
  lines: string[]
  /** The size of the letters in millimeters. */
  size: number
  /** The width of the letters, in parts of their usual width. */
  narrow: number
}

export const familyOf = (token: 'font.spine.condensed' | 'font.spine.geometric' | 'font.print' | 'font.typewriter' | 'font.handwriting'): FontFamily => {
  const family = tokens[token]
  return isFontFamily(family) ? family : 'EB Garamond Variable'
}
/** The letters of a title: the wide ones of the design, then the narrow ones for a longer title. */
const STYLES = [{ token: 'font.spine.geometric', narrow: 1 }, { token: 'font.spine.condensed', narrow: 1 }] as const
/** The narrow letters pressed together, for a very long title. */
const NARROW_STYLE = { token: 'font.spine.condensed', narrow: 0.85 } as const

export function setFont(context: CanvasRenderingContext2D, font: FontFamily, text: string) {
  context.font = `700 ${String(FONT_PX)}px "${font}", ${fontFamilies[font]}`
  context.letterSpacing = '0px'
  context.direction = directionOf(text)
}

/** The width of the paper between the lips that the letters can use. */
export const innerWidth = ({ thicknessMm }: Pick<BookView, 'thicknessMm'>) => thicknessMm - 2 * (LIP_MM + AIR_MM)

let known = new WeakMap<BookView, BandTitle>()

/** The space for a title. */
export interface TitleRoom {
  /** The length of a line and the space for all lines, in millimeters. */
  length: number
  height: number
  /** The largest size of the letters. */
  largest: number
  /** The most lines. */
  lines: number
  /** There is space for more than the smallest letters, so the style with the largest ones wins. Without it, the first style in which the title is complete. */
  isLarge?: true
}

const isWhole = (title: string, lines: readonly string[]) => lines.join('').replace(/\s/g, '') === title.replace(/\s/g, '')

/**
 * Finds the lines of a title: the first style in which the complete title has letters of 11 px in a window of 1150 × 650. A title that is too long for
 * all of them ends with an ellipsis. The open item shows it in full.
 */
export function fitTitle(context: CanvasRenderingContext2D, text: string, { length, height, largest, lines: most, isLarge }: TitleRoom): BandTitle {
  const heightOf = (count: number) => height / ((count - 1) * LINE + CAPITALS)
  const counts = Array.from({ length: most }, (_, index) => index + 1).filter((count) => heightOf(count) >= LEAST_MM)
  let title: BandTitle = { font: familyOf('font.spine.condensed'), lines: [text], size: LEAST_MM, narrow: 1 }
  let best: BandTitle | null = null
  context.save()
  for (const { token, narrow, lines: count } of [...counts.flatMap((lines) => STYLES.map((style) => ({ ...style, lines }))), ...counts.slice(-1).map((lines) => ({ ...NARROW_STYLE, lines }))]) {
    const font = familyOf(token)
    setFont(context, font, text)
    const measure = remember((value) => context.measureText(value).width / FONT_PX)
    const lines = breakLines(text, length / LEAST_MM / narrow, count, measure, true)
    const width = Math.max(...lines.map(measure), 0.01)
    const size = Math.max(LEAST_MM, Math.min(largest, heightOf(lines.length), length / width))
    title = { font, lines, size, narrow: Math.min(1, length / (width * size)) }
    if (!isWhole(text, lines)) continue
    if (!best || title.size > best.size + 0.5) best = title
    if (!isLarge) break
  }
  context.restore()
  return best ?? title
}

/** The lines of a title on the band of a can. */
export function titleOf(context: CanvasRenderingContext2D, film: BookView): BandTitle {
  let title = known.get(film)
  if (!title) known.set(film, (title = fitTitle(context, toCapitals(film.title), { length: BAND.title.to - BAND.title.from, height: innerWidth(film), largest: LARGEST_MM, lines: 2 })))
  return title
}

/** The sticker with the rating. The number in it is as large as the year. */
export function canSticker(film: Pick<BookView, 'thicknessMm'>): Sticker {
  const size = Math.min(STICKER_MM, innerWidth(film))
  return { width: size, height: size, bottom: 0, text: LEAST_MM, corner: STICKER_CORNER_MM }
}

/** @returns `false` when the lines of this film are known */
export function planBand(context: CanvasRenderingContext2D, film: BookView): boolean {
  if (known.has(film)) return false
  titleOf(context, film)
  return true
}

/** The fonts changed. */
export function forgetBands() {
  known = new WeakMap()
}

/** Writes a text in the middle of a point. One unit is one millimeter. The size is the width and the height of the letters. */
export function write(context: CanvasRenderingContext2D, font: FontFamily, text: string, [wide, high]: readonly [number, number], x: number, y: number, angle: number, align: 'left' | 'right' | 'center') {
  context.save()
  context.translate(x, y)
  context.rotate(angle)
  context.scale(wide / FONT_PX, high / FONT_PX)
  setFont(context, font, text)
  context.textAlign = align
  context.textBaseline = 'alphabetic'
  // The middle of the capital letters is on the line.
  const { actualBoundingBoxAscent: ascent } = context.measureText('H')
  context.fillText(text, 0, ascent / 2)
  context.restore()
}

function writeYear(context: CanvasRenderingContext2D, film: BookView, year: string, y: number) {
  const font = familyOf('font.spine.condensed')
  setFont(context, font, year)
  // The year is below the front of the round can, so the reader sees its height smaller. The letters are higher by the same part.
  const high = LEAST_MM / Math.cos(BAND.year / (film.heightMm / 2))
  const narrow = Math.min(1, innerWidth(film) / (LEAST_MM * context.measureText(year).width / FONT_PX))
  if (narrow >= NARROWEST_YEAR) write(context, font, year, [LEAST_MM * narrow, high], film.thicknessMm / 2, y, 0, 'center')
}

/**
 * Draws the texts of a band: the title from the top to the bottom, a thin rule, the year, and the sticker with the rating. The paper
 * comes from the shader. The cell is as high as the can, and its middle is the front of the can.
 */
export function paintBand(context: CanvasRenderingContext2D, film: BookView) {
  const { thicknessMm: width, heightMm: height } = film
  const middle = height / 2
  context.beginPath()
  context.rect(0, 0, width, height)
  context.clip()
  context.fillStyle = bandColors(film).ink
  const { font, lines, size, narrow } = titleOf(context, film)
  const isRightToLeft = directionOf(film.title) === 'rtl'
  lines.forEach((line, index) => {
    // The first line is at the right, because the text is turned.
    const x = width / 2 - (index - (lines.length - 1) / 2) * size * LINE
    write(context, font, line, [size * narrow, size], x, middle + (isRightToLeft ? BAND.title.to : BAND.title.from), Math.PI / 2, isRightToLeft ? 'right' : 'left')
  })
  context.fillRect(width * 0.2, middle + BAND.rule, width * 0.6, 0.35)
  if (film.year !== null && film.year !== undefined) writeYear(context, film, String(film.year), middle + BAND.year)
  if (!film.shelfRating) return
  const sticker = canSticker(film)
  context.save()
  context.translate(0, middle + BAND.rating - (height - sticker.bottom - sticker.height / 2))
  paintSticker(context, film, film.shelfRating, sticker)
  context.restore()
}

/** Draws the lid label of a film without a picture: the title and the year on the paper of its band, in a printed frame. */
export function drawLabel(context: CanvasRenderingContext2D, film: BookView, width: number, height: number) {
  const { paper, ink } = bandColors(film)
  context.save()
  context.fillStyle = paper
  context.fillRect(0, 0, width, height)
  context.strokeStyle = context.fillStyle = ink
  for (const [inset, line] of [[0.06, 0.012], [0.085, 0.004]] as const) {
    context.lineWidth = width * line
    context.strokeRect(width * inset, width * inset, width * (1 - 2 * inset), height - 2 * width * inset)
  }
  const font = familyOf('font.spine.geometric')
  setFont(context, font, film.title)
  const size = width * 0.12
  const lines = breakLines(toCapitals(film.title), (width * 0.76) / size, 5, remember((value) => context.measureText(value).width / FONT_PX))
  lines.forEach((line, index) => { write(context, font, line, [size, size], width / 2, height * 0.42 + (index - (lines.length - 1) / 2) * size * 1.2, 0, 'center') })
  if (film.year !== null && film.year !== undefined) write(context, font, String(film.year), [size * 0.8, size * 0.8], width / 2, height * 0.84, 0, 'center')
  context.restore()
}
