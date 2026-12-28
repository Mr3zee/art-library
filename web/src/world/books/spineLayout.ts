import type { BookView } from 'art-library-client'
import { fontFamilies, isFontFamily, type FontFamily } from '../../design/fonts.ts'
import type { TokenName, Tokens } from '../../design/schema.ts'
import { widthOfText, type Letters } from '../letters.ts'
import { surnames } from './text.ts'
import { toCapitals } from '../../texts/Formats.ts'

/** The lettering of a spine. All lengths are in millimeters. */
export interface SpineLayout {
  font: FontFamily
  isUppercase: boolean
  /** The lines of the title run across the spine. Otherwise the text runs from the top to the bottom. */
  isHorizontal: boolean
  top: number
  bottom: number
  title: { size: number; lines: number }
  /** `null` when the spine is too thin. */
  author: { text: string; size: number } | null
}

const FONT_TOKENS: Record<string, TokenName & `font.${string}`> = {
  OLD_STYLE: 'font.spine.old-style',
  MODERN: 'font.spine.modern',
  CONDENSED: 'font.spine.condensed',
  GEOMETRIC: 'font.spine.geometric',
}

const THIN_SPINE_MM = 13
const THICK_SPINE_MM = 34
/** The upper edge of the largest sticker with a rating, see `stickerOf`. */
const STICKER_MM = 18.5
/** The space between the last letter and the sticker. */
const BEFORE_STICKER_MM = 5
const GAP_MM = 7
/** The text needs a little less than its space. */
const FIT = 0.93
const LETTER_SPACING = 0.03
const ORNAMENT_MM: Record<string, number> = {
  NONE: 6,
  RULES: 11,
  DOUBLE_RULES: 13,
  PANEL: 11,
  RAISED_BANDS: 7,
}

export function layOutSpine(book: BookView, tokens: Tokens): SpineLayout {
  const family = tokens[FONT_TOKENS[book.typeface] ?? 'font.spine.old-style']
  const font = isFontFamily(family) ? family : 'EB Garamond Variable'
  const isUppercase = book.typeface === 'CONDENSED' || book.typeface === 'GEOMETRIC'
  const thickness = book.thicknessMm
  // On the thinnest spines, the text is smaller than the token. Otherwise it is wider than the spine.
  const min = Math.min(tokens['size.spine-text.min'], thickness * 0.68)
  const max = tokens['size.spine-text.max']
  const widthOf = (text: string) => measure(isUppercase ? toCapitals(text) : text, font, isUppercase)

  // The text of a leather spine is between the inner bands, which are at a fifth of the height.
  const bands = book.ornament === 'RAISED_BANDS' ? book.heightMm * 0.2 : 0
  const ornament = bands + (ORNAMENT_MM[book.ornament] ?? 6)
  const hasRibbon = book.ribbon && book.ribbon.status !== 'NOT_STARTED'
  const top = Math.max(ornament, hasRibbon ? tokens['size.ribbon-drop'] + 5 : book.ribbon ? 13 : 11)
  const label = book.shelfRating ? STICKER_MM + BEFORE_STICKER_MM : 0
  const bottom = Math.max(ornament, label)
  const length = book.heightMm - top - bottom
  const common = { font, isUppercase, top, bottom }

  const words = book.title.split(/\s+/)
  if (thickness >= THICK_SPINE_MM) {
    const inner = thickness * 0.8
    const size = Math.min(max, inner / Math.max(...words.map(widthOf)))
    if (size >= min * 1.15 && words.length * size * 1.1 < length * 0.6) {
      const text = surnames(book.authors)
      const authorSize = Math.min(size * 0.7, max * 0.55, inner / Math.max(1, widthOf(text)))
      return {
        ...common,
        isHorizontal: true,
        title: { size, lines: words.length },
        author: text && authorSize >= min * 0.7 ? { text, size: authorSize } : null,
      }
    }
  }

  const fit = (available: number, largest: number) =>
    clamp((available * FIT) / widthOf(book.title), min * 0.9, Math.max(min, Math.min(largest, max)))

  if (thickness < THIN_SPINE_MM || book.authors.length === 0) {
    return { ...common, isHorizontal: false, title: { size: fit(length, thickness * 0.66), lines: 1 }, author: null }
  }

  const largestAuthor = clamp(thickness * 0.36, min * 0.86, max * 0.58)
  const names = [
    ...(book.authors.length === 1 ? book.authors : []),
    surnames(book.authors),
    surnames(book.authors.slice(0, 1)),
  ]
  const smallestAuthor = min * 0.78
  const fits = (size: number) => names.find((name) => widthOf(name) * size <= length * 0.38 * FIT)
  const authorText = fits(largestAuthor) ?? fits(smallestAuthor) ?? names.at(-1) ?? ''
  const authorSize = Math.max(smallestAuthor, Math.min(largestAuthor, (length * 0.38 * FIT) / widthOf(authorText)))
  const titleLength = length - Math.min(length * 0.4, (widthOf(authorText) * authorSize) / FIT) - GAP_MM

  const oneLine = fit(titleLength, thickness * 0.54)
  const splits = words.slice(1).map((_, index) =>
    Math.max(widthOf(words.slice(0, index + 1).join(' ')), widthOf(words.slice(index + 1).join(' '))),
  )
  const twoLines = Math.min(thickness * 0.38, max, (titleLength * FIT) / Math.min(...splits))
  const hasTwoLines = words.length > 2 && twoLines >= min * 0.9 && twoLines > oneLine * 1.1
  return {
    ...common,
    isHorizontal: false,
    title: hasTwoLines ? { size: twoLines, lines: 2 } : { size: oneLine, lines: 1 },
    author: { text: authorText, size: authorSize },
  }
}

/** The width of each measured text. A scroll through a large library asks for the same words again and again. */
const widths = new Map<string, number>()
const MAX_WIDTHS = 20_000

/** A font arrived, so the measured widths are out of date. */
export function forgetWidths() {
  widths.clear()
}

/** The letters of the title and of the author. Capitals have more space between them. */
export const lettersOf = ({ font, isUppercase }: Pick<SpineLayout, 'font' | 'isUppercase'>): Letters => ({ family: `"${font}", ${fontFamilies[font]}`, weight: 600, spacing: isUppercase ? LETTER_SPACING : 0 })

/** Returns the width of a text in em. */
function measure(text: string, font: FontFamily, isUppercase: boolean): number {
  const key = `${font}|${text}`
  const known = widths.get(key)
  if (known !== undefined) return known
  const width = widthOfText(lettersOf({ font, isUppercase }), text)
  if (widths.size >= MAX_WIDTHS) widths.clear()
  widths.set(key, width)
  return width
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}
