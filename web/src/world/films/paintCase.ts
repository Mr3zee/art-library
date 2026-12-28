import type { BookView } from 'art-library-client'
import { t } from '../../texts/texts.ts'
import { paintSticker, type Sticker } from '../books/paintSpine.ts'
import { directionOf } from '../books/textFit.ts'
import { bandColors, CAPITALS, familyOf, fitTitle, FONT_PX, LEAST_MM, setFont, STICKER_CORNER_MM, STICKER_MM, write, type BandTitle } from './paintBand.ts'
import { PANEL, panelSize, PICTURE, pictureOf } from './travelCaseForm.ts'
import { toCapitals } from '../../texts/Formats.ts'

/** From the frame to the letters. */
const AIR_MM = PANEL.frame + 1.6
const ROW_MM = LEAST_MM * CAPITALS
const STICKER: Sticker = { width: STICKER_MM, height: STICKER_MM, bottom: 0, text: LEAST_MM, corner: STICKER_CORNER_MM }
/** The width of a year, and the least space between it and the sticker beside it. */
const YEAR = { width: 31, air: 3.4 }
/** From the picture or the frame to the texts of a wide panel. */
const BESIDE_MM = 5
/** From one dot to the next one. */
const DOT_MM = { usual: 9, least: 6 }
/** The mark of the specials is this much farther from the seasons, in parts of the distance of two dots. */
const SPECIALS_APART = 0.35
/** A turned title begins this much farther below the picture, so its first letter stays off the line there. */
const TURNED_MM = 1.2
/** From the picture to the title below it. */
const BELOW_MM = { joined: 1, apart: 3 }
/** The letters of the lines below the title, in parts of their usual width, at least. */
const NARROWEST = 0.72

/** The texts of the panel have their places here, in millimeters from its left upper corner. */
interface CasePlan {
  title: BandTitle & { x: number; y: number; angle: number }
  /** The number of seasons, or the seasons in this one of several cases. Its middle is at `x`. */
  count: { text: string; x: number; y: number; width: number }
  dots: { x: number; y: number; step: number } | null
  year: { text: string; x: number; y: number; width: number }
  /** The middle of the sticker with the rating. */
  rating: { x: number; y: number }
}

/** The words for the seasons in a case. */
export function seasonsText({ case: own }: BookView): string {
  if (!own) return ''
  const { firstSeason, lastSeason, seasons, count } = own
  if (count === 1) return seasons === 0 ? '' : t('series.seasons', { count: seasons })
  if (firstSeason == null || lastSeason == null) return t('series.specials')
  return firstSeason === lastSeason ? t('series.season', { number: String(firstSeason) }) : t('series.seasons.range', { from: String(firstSeason), to: String(lastSeason) })
}

let known = new WeakMap<BookView, CasePlan>()

/** The part of a wide panel for the texts, with the same air at the picture and at the frame. */
function besidePicture(width: number): { middle: number; width: number } {
  const left = width * PICTURE.wide.share + BESIDE_MM
  const right = width - PANEL.frame - BESIDE_MM
  return { middle: (left + right) / 2, width: right - left }
}

/** The lines at the lower end of the panel, around the middle of a place with this width. */
function linesBelow(series: BookView, middle: number, width: number, bottom: number): Pick<CasePlan, 'count' | 'dots' | 'year' | 'rating'> {
  const cans = series.case?.cans ?? []
  const long = cans.length - 1 + (cans.length > 1 && cans.some(isSpecials) ? SPECIALS_APART : 0)
  const step = Math.min(DOT_MM.usual, width / Math.max(1, long + 1))
  const year = series.year == null ? '' : String(series.year)
  const hasRating = series.shelfRating != null
  // The year and the sticker are side by side, or one of them is in the middle.
  const isNarrow = width < YEAR.width + YEAR.air + STICKER_MM
  const row = bottom - STICKER_MM / 2
  const isBeside = hasRating && year !== '' && !isNarrow
  const yearY = isNarrow && hasRating ? bottom - STICKER_MM - 2 - ROW_MM / 2 : hasRating ? row : bottom - ROW_MM / 2
  const dotsY = yearY - (isNarrow || !hasRating ? ROW_MM / 2 : STICKER_MM / 2) - 5
  const hasDots = step >= DOT_MM.least
  return {
    rating: { x: isBeside ? middle + (YEAR.width + YEAR.air) / 2 : middle, y: row },
    year: { text: year, x: isBeside ? middle - (STICKER_MM + YEAR.air) / 2 : middle, y: yearY, width: isBeside ? YEAR.width : width },
    dots: hasDots ? { x: middle - (long * step) / 2, y: dotsY, step } : null,
    count: { text: seasonsText(series), x: middle, y: (hasDots ? dotsY - 5 : dotsY + 3) - ROW_MM / 2 - 1, width },
  }
}

function planOf(context: CanvasRenderingContext2D, series: BookView): CasePlan {
  const before = known.get(series)
  if (before) return before
  const { width, height } = panelSize(series.thicknessMm)
  const picture = pictureOf(width, series.case?.cans.length ?? 0)
  const inner = width - 2 * AIR_MM
  const bottom = height - AIR_MM - 1
  let plan: CasePlan
  if (width >= PICTURE.middle.below) {
    const place = besidePicture(width)
    const { middle } = place
    const below = linesBelow(series, middle, place.width, bottom - 6)
    const space = below.count.y - ROW_MM / 2 - 4 - (AIR_MM + 6)
    const title = fitTitle(context, series.title, { length: place.width, height: space, largest: 30, lines: 3, isLarge: true })
    plan = { title: { ...title, x: middle, y: AIR_MM + 6 + space / 2, angle: 0 }, ...below }
  } else {
    const below = linesBelow(series, width / 2, inner, bottom)
    const top = picture.top + picture.height + (picture.top > 0 ? BELOW_MM.apart : BELOW_MM.joined)
    const space = below.count.y - ROW_MM / 2 - 3 - top
    if (width >= PICTURE.narrow.below) {
      const title = fitTitle(context, series.title, { length: inner, height: space, largest: 20, lines: 3, isLarge: true })
      plan = { title: { ...title, x: width / 2, y: top + space / 2, angle: 0 }, ...below }
    } else {
      // The letters stay off the frame at both sides.
      const title = fitTitle(context, toCapitals(series.title), { length: space - TURNED_MM, height: width - 2 * (PANEL.frame + 0.9), largest: 17, lines: 3 })
      plan = { title: { ...title, x: width / 2, y: top + TURNED_MM, angle: Math.PI / 2 }, ...below }
    }
  }
  known.set(series, plan)
  return plan
}

/** @returns `false` when the lines of this series are known */
export function planCase(context: CanvasRenderingContext2D, series: BookView): boolean {
  if (known.has(series)) return false
  planOf(context, series)
  return true
}

/** The fonts changed. */
export function forgetCases() {
  known = new WeakMap()
}

/** Writes a line around its middle. The letters get narrower when the line is too long. */
function writeLine(context: CanvasRenderingContext2D, text: string, { x, y, width }: { x: number; y: number; width: number }) {
  if (!text) return
  const usual = familyOf('font.spine.geometric')
  setFont(context, usual, text)
  const isWide = (context.measureText(text).width / FONT_PX) * LEAST_MM <= width
  const font = isWide ? usual : familyOf('font.spine.condensed')
  setFont(context, font, text)
  const narrow = Math.min(1, width / ((context.measureText(text).width / FONT_PX) * LEAST_MM))
  // Too long for this case: the number alone says the same.
  const [shown, wide] = narrow < NARROWEST ? [/\p{N}+/u.exec(text)?.[0] ?? text, 1] : [text, narrow]
  write(context, font, shown, [LEAST_MM * wide, LEAST_MM], x, y, 0, 'center')
}

const isSpecials = ({ number }: { number?: number | null | undefined }) => number === 0

/**
 * A dot for each season: full when you saw all of it, half while you watch it, and a ring before that. The specials are a can too, but the panel doesn't count
 * them as a season. So they have a diamond, a little apart.
 */
function paintDots(context: CanvasRenderingContext2D, series: BookView, { x, y, step }: { x: number; y: number; step: number }) {
  const radius = step * 0.32
  context.lineWidth = Math.max(0.5, radius * 0.28)
  series.case?.cans.forEach((can, index) => {
    const { state } = can
    const isApart = isSpecials(can)
    const middle = x + (index + (isApart && index > 0 ? SPECIALS_APART : 0)) * step
    if (isApart) {
      paintDiamond(context, middle, y, radius * 1.2, state)
      return
    }
    context.beginPath()
    context.arc(middle, y, radius - context.lineWidth / 2, 0, 2 * Math.PI)
    context.stroke()
    if (state === 'NOT_STARTED') return
    context.beginPath()
    if (state === 'FINISHED') context.arc(middle, y, radius, 0, 2 * Math.PI)
    else context.arc(middle, y, radius, Math.PI / 2, (3 * Math.PI) / 2)
    context.fill()
  })
}

function paintDiamond(context: CanvasRenderingContext2D, x: number, y: number, radius: number, state: string) {
  const trace = (right: number, size: number) => {
    context.beginPath()
    context.moveTo(x, y - size)
    context.lineTo(x + right, y)
    context.lineTo(x, y + size)
    context.lineTo(x - size, y)
    context.closePath()
  }
  const inner = radius - context.lineWidth * Math.SQRT1_2
  trace(inner, inner)
  context.stroke()
  if (state === 'NOT_STARTED') return
  trace(state === 'FINISHED' ? radius : 0, radius)
  context.fill()
}

/** Draws the texts on the front of a travel case. The paper and the poster come from the shader. */
export function paintCase(context: CanvasRenderingContext2D, series: BookView) {
  const { width, height } = panelSize(series.thicknessMm)
  const { title, count, dots, year, rating } = planOf(context, series)
  context.beginPath()
  context.rect(0, 0, width, height)
  context.clip()
  const { ink } = bandColors(series)
  context.fillStyle = context.strokeStyle = ink
  const isRightToLeft = directionOf(series.title) === 'rtl'
  title.lines.forEach((line, index) => {
    const across = title.places[index] ?? 0
    const size = [title.size * title.narrow, title.size] as const
    if (title.angle === 0) write(context, title.font, line, size, title.x, title.y + across, 0, 'center')
    else write(context, title.font, line, size, title.x - across, isRightToLeft ? count.y - ROW_MM / 2 - 3 : title.y, title.angle, isRightToLeft ? 'right' : 'left')
  })
  writeLine(context, count.text, count)
  if (dots) paintDots(context, series, dots)
  writeLine(context, year.text, year)
  if (!series.shelfRating) return
  context.save()
  context.translate(rating.x - series.thicknessMm / 2, rating.y - (series.heightMm - STICKER.height / 2))
  paintSticker(context, series, series.shelfRating, STICKER)
  context.restore()
}

/** The sticker on the panel, in millimeters from the left upper corner of the panel. */
export function stickerOnPanel(series: BookView): { x: number; y: number; width: number; height: number } {
  const { width, height } = panelSize(series.thicknessMm)
  const isWide = width >= PICTURE.middle.below
  const place = isWide ? besidePicture(width) : { middle: width / 2, width: width - 2 * AIR_MM }
  const { x, y } = linesBelow(series, place.middle, place.width, height - AIR_MM - 1 - (isWide ? 6 : 0)).rating
  return { x: x - STICKER.width / 2, y: y - STICKER.height / 2, width: STICKER.width, height: STICKER.height }
}
