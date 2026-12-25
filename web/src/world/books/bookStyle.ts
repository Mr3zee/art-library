import type { BookView } from 'art-library-client'
import { Color } from 'three'
import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'
import type { Binding } from './caseGeometry.ts'
import { colorsOfBook } from './paintSpine.ts'

type BuiltInStatus = 'not_started' | 'in_progress' | 'finished' | 'postponed' | 'dropped'

export function bindingOf(book: BookView): Binding {
  return book.binding === 'LEATHER' || book.binding === 'PAPER' ? book.binding : 'CLOTH'
}

/** A stable value from 0 to 1 for an edition. Each `purpose` has its own value. */
export function chance(book: BookView, purpose: number): number {
  return hash(book.variation, purpose, 71)
}

/** The distance from the front of the board to the spine in millimeters. No two books are equally far in. */
export function depthOf(book: BookView): number {
  return tokens['size.setback'] + (chance(book, 6) - 0.5) * tokens['size.misalignment']
}

/** A paperback wears out faster than cloth. Most books have only a little wear. */
export function wearOf(book: BookView): number {
  return Math.min(1, chance(book, 1) ** 1.7 * (book.binding === 'PAPER' ? 1 : 0.8) + 0.12)
}

/** The width of a book on its board. The deepest place is a little less than the board, so a very wide book touches the back of the bookcase. */
export function drawnWidth(book: BookView): number {
  return Math.min(book.widthMm, tokens['size.board-depth'] - tokens['size.setback'] - 8)
}

const HEAVY_BOOK_MM3 = 2_100_000

/** The weight of a book from 0 to 1. A book of 1,200 pages has about 1. */
export function weightOf(book: BookView): number {
  return Math.min(1, (book.thicknessMm * book.heightMm * book.widthMm) / HEAVY_BOOK_MM3)
}

export function clothColor(book: BookView, target: Color): Color {
  return target.set(colorsOfBook(book).cloth)
}

export function ribbonColor(book: BookView, target: Color): Color | null {
  const { ribbon } = book
  if (!ribbon) return null
  const name = `color.ribbon.${(ribbon.status ?? 'NOT_STARTED').toLowerCase()}`
  return target.set(ribbon.color ?? (tokens[name as `color.ribbon.${BuiltInStatus}`]))
}

/** The length of the ribbon in front of the spine. An unread book shows only a short end. */
export function ribbonLength(book: BookView): number {
  return book.ribbon?.status === 'NOT_STARTED' ? tokens['size.ribbon-drop'] * 0.22 : tokens['size.ribbon-drop']
}
