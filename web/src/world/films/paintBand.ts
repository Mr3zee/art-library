import type { BookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { fontFamilies, isFontFamily, type FontFamily } from '../../design/fonts.ts'
import { colorsOfBook, paintSticker, type Sticker } from '../books/paintSpine.ts'
import { breakLines, directionOf, remember } from '../books/textFit.ts'
import { BAND, LIP_MM } from './canForm.ts'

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
const FONT_PX = 100
/** From one line to the next one, and the height of a line with the accents over its capital letters, in parts of the size of the letters. */
const LINE = 1
const CAPITALS = 0.84
/** The space between the lips and the letters. */
const AIR_MM = 0.4
/** Letters of this size have 11 px in a window of 1150 × 650. */
const GOOD_MM = 14
/** A larger size only makes a short title noisy. */
const LARGEST_MM = 17
/** A title that needs smaller letters than this has three lines, if they are larger then. */
const TWO_LINES_MM = 11
/** No title has smaller letters (7 px in the same window). A longer title ends with an ellipsis. */
const SMALLEST_MM = 8.9
const STICKER_MM = 2 * BAND.ratingHalf
/** The width of the four numbers of a year, in parts of their size. Only the thin can of a series has smaller ones. */
const YEAR_WIDTH = 1.95

export interface BandTitle {
  font: FontFamily
  lines: string[]
  /** The size of the letters in millimeters. */
  size: number
}

/** The first font is the wide one of the design. The narrow one is for the titles that would be small in it. */
const FONTS = ['font.spine.geometric', 'font.spine.condensed'] as const
const familyOf = (token: (typeof FONTS)[number]): FontFamily => {
  const family = tokens[token]
  return isFontFamily(family) ? family : 'EB Garamond Variable'
}

function setFont(context: CanvasRenderingContext2D, font: FontFamily, text: string) {
  context.font = `700 ${String(FONT_PX)}px "${font}", ${fontFamilies[font]}`
  context.letterSpacing = '0px'
  context.direction = directionOf(text)
}

/** The width of the paper between the lips that the letters can use. */
export const innerWidth = ({ thicknessMm }: Pick<BookView, 'thicknessMm'>) => thicknessMm - 2 * (LIP_MM + AIR_MM)

let known = new WeakMap<BookView, BandTitle>()

/**
 * Finds the lines of a title: one line when its letters have at least 11 px in a window of 1150 × 650, then two lines with the largest letters. The wide
 * font comes first, and the narrow one is for a title that would be too small in it. Only a very long title has three lines, or an ellipsis.
 */
export function titleOf(context: CanvasRenderingContext2D, film: BookView): BandTitle {
  const before = known.get(film)
  if (before) return before
  const length = BAND.title.to - BAND.title.from
  const text = film.title.toUpperCase()
  const words = text.split(/\s+/).filter(Boolean).join(' ')
  context.save()
  const fit = (count: number) => {
    let best: BandTitle | null = null
    for (const token of FONTS) {
      const font = familyOf(token)
      setFont(context, font, text)
      const measure = remember((value) => context.measureText(value).width / FONT_PX)
      const highest = Math.min(LARGEST_MM, innerWidth(film) / ((count - 1) * LINE + CAPITALS))
      const lines = breakLines(text, length / SMALLEST_MM, count, measure)
      // A shorter title is worse than small letters.
      if (lines.join(' ') !== words && token !== FONTS[1]) continue
      const size = Math.min(highest, length / Math.max(...lines.map(measure), 0.01))
      if (!best || size > best.size * 1.02) best = { font, lines, size }
      if (size >= GOOD_MM) break
    }
    return best ?? { font: familyOf(FONTS[1]), lines: [text], size: 0 }
  }
  const isWhole = ({ lines }: BandTitle) => lines.join(' ') === words
  let title = fit(1)
  if (title.size < GOOD_MM || !isWhole(title)) {
    title = fit(2)
    if (title.size < TWO_LINES_MM || !isWhole(title)) {
      const third = fit(3)
      if (third.size >= SMALLEST_MM && ((isWhole(third) && !isWhole(title)) || (isWhole(third) === isWhole(title) && third.size > title.size))) title = third
    }
  }
  context.restore()
  known.set(film, title)
  return title
}

/** The sticker with the rating. The number in it is as large as the year. */
export function canSticker(film: Pick<BookView, 'thicknessMm'>): Sticker {
  const size = Math.min(STICKER_MM, innerWidth(film))
  return { width: size, height: size, bottom: 0, text: GOOD_MM }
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

/** Writes a text in the middle of a point. One unit is one millimeter. */
function write(context: CanvasRenderingContext2D, font: FontFamily, text: string, size: number, x: number, y: number, angle: number, align: 'left' | 'right' | 'center') {
  context.save()
  context.translate(x, y)
  context.rotate(angle)
  context.scale(size / FONT_PX, size / FONT_PX)
  setFont(context, font, text)
  context.textAlign = align
  context.textBaseline = 'alphabetic'
  // The middle of the capital letters is on the line.
  const { actualBoundingBoxAscent: ascent } = context.measureText('H')
  context.fillText(text, 0, ascent / 2)
  context.restore()
}

/**
 * Draws the texts of a band: the title from the top to the bottom, a thin rule, the year, and the sticker with the rating. The paper and the picture
 * come from the shader. The cell is as high as the can, and its middle is the front of the can.
 */
export function paintBand(context: CanvasRenderingContext2D, film: BookView) {
  const { thicknessMm: width, heightMm: height } = film
  const middle = height / 2
  context.beginPath()
  context.rect(0, 0, width, height)
  context.clip()
  context.fillStyle = bandColors(film).ink
  const { font, lines, size } = titleOf(context, film)
  const isRightToLeft = directionOf(film.title) === 'rtl'
  lines.forEach((line, index) => {
    // The first line is at the right, because the text is turned.
    const x = width / 2 - (index - (lines.length - 1) / 2) * size * LINE
    write(context, font, line, size, x, middle + (isRightToLeft ? BAND.title.to : BAND.title.from), Math.PI / 2, isRightToLeft ? 'right' : 'left')
  })
  context.fillRect(width * 0.2, middle + BAND.rule, width * 0.6, 0.35)
  if (film.year !== null && film.year !== undefined) write(context, familyOf(FONTS[1]), String(film.year), Math.min(GOOD_MM, innerWidth(film) / YEAR_WIDTH), width / 2, middle + BAND.year, 0, 'center')
  if (!film.shelfRating) return
  const sticker = canSticker(film)
  context.save()
  context.translate(0, middle + BAND.rating - (height - sticker.bottom - sticker.height / 2))
  paintSticker(context, film, film.shelfRating, sticker)
  context.restore()
}

/** Draws the lid label of a film without a picture: the title and the year on the paper of its band. It covers the complete picture. */
export function drawLabel(context: CanvasRenderingContext2D, film: BookView, width: number, height: number) {
  const { paper, ink } = bandColors(film)
  context.save()
  context.fillStyle = paper
  context.fillRect(0, 0, width, height)
  context.strokeStyle = context.fillStyle = ink
  context.lineWidth = width * 0.012
  context.strokeRect(width * 0.06, width * 0.06, width * 0.88, height - width * 0.12)
  const font = familyOf(FONTS[0])
  setFont(context, font, film.title)
  const size = width * 0.12
  const lines = breakLines(film.title.toUpperCase(), (width * 0.76) / size, 5, remember((value) => context.measureText(value).width / FONT_PX))
  lines.forEach((line, index) => { write(context, font, line, size, width / 2, height * 0.42 + (index - (lines.length - 1) / 2) * size * 1.2, 0, 'center') })
  if (film.year !== null && film.year !== undefined) write(context, font, String(film.year), size * 0.8, width / 2, height * 0.84, 0, 'center')
  context.restore()
}
