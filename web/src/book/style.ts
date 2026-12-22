import type { BookView, RibbonView } from 'art-library-client'
import { tokens } from '../design/design.ts'
import { hash } from '../design/noise.ts'
import { colorsOfSpine } from './spineColors.ts'

export function mm(value: number): string {
  return `calc(var(--mm) * ${String(value)})`
}

/** The colors and the size of a book, for the element that holds its faces. */
export function bookStyle(book: BookView): Record<`--${string}`, string> {
  const colors = book.isPlaceholder
    ? colorsOfSpine(
        {
          spineColor: tokens['color.placeholder.cloth'],
          textColor: tokens['color.placeholder.text'],
          binding: book.binding,
        },
        tokens,
      )
    : colorsOfSpine(book, tokens)
  return {
    '--book-thickness': mm(book.thicknessMm),
    '--book-height': mm(book.heightMm),
    '--book-width': mm(book.widthMm),
    '--book-cloth': colors.cloth,
    '--book-ink': colors.ink,
    '--book-panel': colors.panel,
    ...individualStyle(book),
  }
}

/** The small differences between two books of the same design. They are the same each time. */
function individualStyle(book: BookView): Record<`--${string}`, string> {
  // A paperback wears out faster than cloth. Most books have only a little wear.
  const wear = chance(book, 1) ** 1.7 * (book.binding === 'PAPER' ? 1 : 0.85) + 0.12
  return {
    '--wear': wear.toFixed(2),
    '--fade': (chance(book, 2) ** 2 * 0.2).toFixed(3),
    '--tile-x': mm(-Math.round(chance(book, 3) * 200)),
    '--tile-y': mm(-Math.round(chance(book, 4) * 200)),
    '--sticker-angle': `${(chance(book, 5) * 2.4 - 1.2).toFixed(2)}deg`,
  }
}

/** A stable value from 0 to 1 for an edition. Each `purpose` has its own value. */
export function chance(book: BookView, purpose: number): number {
  return hash(book.variation, purpose, 71)
}

/** A CSS variable for the `style` of a Motion component, which has no type for it. */
export function cssVariable(name: `--${string}`, value: string): Record<string, string> {
  return { [name]: value }
}

export function ribbonColor(ribbon: RibbonView): string {
  return ribbon.color ?? `var(--color-ribbon-${(ribbon.status ?? 'unread').toLowerCase()})`
}

/** The depth of a book between its neighbors, which hide its sides. A browser doesn't draw a depth of 0. */
export const FLAT = 0.002

/** The lettering is gold leaf. */
export function isGilded(book: BookView): boolean {
  return !book.isPlaceholder && colorsOfSpine(book, tokens).ink === tokens['color.ink.gold']
}

/** The distance from the front of the board to the spine, in millimeters. No two books are equally far in. */
export function depthOf(book: BookView): number {
  return tokens['size.setback'] + (chance(book, 6) - 0.5) * tokens['size.misalignment']
}

/**
 * The place and the strength of the highlight on a round spine.
 *
 * @param lampSide the direction to the lamp, from -1 at the left to 1 at the right
 * @param occlusion how far the right neighbor stands in front of the book, in millimeters
 */
export function lightOn(lampSide: number, occlusion = 0): Record<`--${string}`, string> {
  return {
    '--hot': `${(50 + lampSide * 21).toFixed(0)}%`,
    '--lit': (1 - Math.abs(lampSide) * 0.5).toFixed(2),
    '--occlusion': occlusion.toFixed(1),
  }
}

/** The weight of a book from 0 to 1. A book of 1,200 pages has about 1. */
export function weightOf(book: BookView): number {
  return Math.min(1, (book.thicknessMm * book.heightMm * book.widthMm) / HEAVY_BOOK_MM3)
}

const HEAVY_BOOK_MM3 = 2_100_000
