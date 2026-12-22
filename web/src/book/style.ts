import type { BookView, RibbonView } from 'art-library-client'
import { tokens } from '../design/design.ts'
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
  }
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
