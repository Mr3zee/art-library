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
/** The usual distance from one line to the next one, in parts of the size of the letters. */
const LINE = 1
/** The least space between the ink of two lines, in parts of the size of the letters. */
const GAP = 0.07
/** The size of the letters leaves so much space at each edge and between two lines, in parts of that size. Only the smallest letters have less. */
const OPEN = 0.12
/** The height of a line with the accents over its capital letters, in parts of the size of the letters. */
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
/** The usual space between a lip and the year. On a thin can, the numbers come nearer to the lip before they get narrower than `NARROWEST_YEAR`. */
const YEAR_AIR_MM = 1.4
/** A year that needs narrower numbers than this isn't on the band. Only the thin can of a series has no space for it. */
const NARROWEST_YEAR = 0.8

export interface BandTitle {
  font: FontFamily
  lines: string[]
  /** The size of the letters in millimeters. */
  size: number
  /** The width of the letters, in parts of their usual width. */
  narrow: number
  /** The middle of the capital letters of each line, in millimeters below the middle of the space. */
  places: number[]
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
  /** Accents, commas, and tails can use this much more than the height. The letters don't get larger with it. */
  spare?: number
  /** The largest size of the letters. */
  largest: number
  /** The most lines. */
  lines: number
  /** There is space for more than the smallest letters, so the style with the largest ones wins. Without it, the first style in which the title is complete. */
  isLarge?: true
}

const isWhole = (title: string, lines: readonly string[]) => lines.join('').replace(/\s/g, '') === title.replace(/\s/g, '')

/** How far the ink of a line goes up and down from the middle of its capital letters, in parts of the size. An accent, a comma, and a "Q" count. */
function inkOf(context: CanvasRenderingContext2D, line: string): { up: number; down: number } {
  const half = context.measureText('H').actualBoundingBoxAscent / 2
  const { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = context.measureText(line)
  return { up: Math.max(half, ascent - half) / FONT_PX, down: Math.max(half, descent + half) / FONT_PX }
}

/**
 * Places the lines by their ink, so no line touches another one, and nothing goes over the edge. The free space is the same at both edges and between
 * the lines, but the lines never go further apart than usual.
 *
 * @param largest the largest size that the length of the lines permits
 * @returns `null` when the ink of the smallest letters needs more than the height
 */
function placeLines(inks: readonly { up: number; down: number }[], { height, spare = 0 }: TitleRoom, largest: number): Pick<BandTitle, 'size' | 'places'> | null {
  const touching = inks.slice(1).map(({ up }, index) => (inks[index]?.down ?? 0) + up)
  const [above, below] = [inks[0]?.up ?? 0, inks.at(-1)?.down ?? 0]
  const sum = (steps: readonly number[]) => steps.reduce((total, step) => total + step, 0)
  const ink = above + sum(touching) + below
  if ((ink + touching.length * GAP) * LEAST_MM > height + spare) return null
  const size = Math.max(LEAST_MM, Math.min(largest, height / (ink + (inks.length + 1) * OPEN)))
  const most = (height + spare) / size
  const open = (most - ink) / (inks.length + 1)
  const steps = touching.map((step) => Math.min(step + Math.max(GAP, open), Math.max(LINE, step + 2 * GAP)))
  const length = sum(steps)
  // The capital letters are in the middle, if their accents and commas have space there.
  const reach = most / 2 - Math.min(open, (most - above - length - below) / 2)
  const first = Math.max(above - reach, Math.min(reach - below - length, -length / 2))
  return { size, places: inks.map((_, index) => (first + sum(steps.slice(0, index))) * size) }
}

/**
 * Finds the lines of a title: the first style in which the complete title has letters of 11 px in a window of 1150 × 650, and the ink of all lines has
 * space. A title that is too long for all of them ends with an ellipsis. The open item shows it in full.
 */
export function fitTitle(context: CanvasRenderingContext2D, text: string, room: TitleRoom): BandTitle {
  const { length, largest, lines: most, isLarge } = room
  const counts = Array.from({ length: most }, (_, index) => index + 1)
  let cut: BandTitle | null = null
  let best: BandTitle | null = null
  context.save()
  for (const { token, narrow, lines: count } of [...counts.flatMap((lines) => STYLES.map((style) => ({ ...style, lines }))), ...counts.toReversed().map((lines) => ({ ...NARROW_STYLE, lines }))]) {
    if (best && narrow < 1) break
    const font = familyOf(token)
    setFont(context, font, text)
    const measure = remember((value) => context.measureText(value).width / FONT_PX)
    const lines = breakLines(text, length / LEAST_MM / narrow, count, measure, true)
    const width = Math.max(...lines.map(measure), 0.01)
    const placed = placeLines(lines.map((line) => inkOf(context, line)), room, Math.min(largest, length / width))
      ?? (count === 1 ? { size: LEAST_MM, places: [0] } : null)
    if (!placed) continue
    const title: BandTitle = { font, lines, ...placed, narrow: Math.min(1, length / (width * placed.size)) }
    if (!isWhole(text, lines)) {
      // The narrow letters show the most of a long title, and they start with the most lines.
      if (narrow < 1) cut ??= title
      continue
    }
    if (!best || title.size > best.size + 0.5) best = title
    if (!isLarge) break
  }
  context.restore()
  return best ?? cut ?? { font: familyOf('font.spine.condensed'), lines: [text], size: LEAST_MM, narrow: 1, places: [0] }
}

/** The lines of a title on the band of a can. */
export function titleOf(context: CanvasRenderingContext2D, film: BookView): BandTitle {
  let title = known.get(film)
  if (!title) known.set(film, (title = fitTitle(context, toCapitals(film.title), { length: BAND.title.to - BAND.title.from, height: innerWidth(film), spare: AIR_MM, largest: LARGEST_MM, lines: 2 })))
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
  const usual = LEAST_MM * context.measureText(year).width / FONT_PX
  if (innerWidth(film) / usual < NARROWEST_YEAR) return
  const narrow = Math.min(1, Math.max(NARROWEST_YEAR, (innerWidth(film) - 2 * (YEAR_AIR_MM - AIR_MM)) / usual))
  write(context, font, year, [LEAST_MM * narrow, high], film.thicknessMm / 2, y, 0, 'center')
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
  const { font, lines, size, narrow, places } = titleOf(context, film)
  const isRightToLeft = directionOf(film.title) === 'rtl'
  lines.forEach((line, index) => {
    // The first line is at the right, because the text is turned.
    const x = width / 2 - (places[index] ?? 0)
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
