import type { BookView, RibbonView } from 'art-library-client'

export function mm(value: number): string {
  return `calc(var(--mm) * ${String(value)})`
}

/** The colors and the size of a book, for the element that holds its faces. */
export function bookStyle(book: BookView): Record<`--${string}`, string> {
  const isDark = book.textColor === '#f7f0e0' || book.textColor === '#ffffff'
  const isGilded = book.binding !== 'PAPER' && isDark && luminance(book.spineColor) < 0.09
  return {
    '--book-thickness': mm(book.thicknessMm),
    '--book-height': mm(book.heightMm),
    '--book-width': mm(book.widthMm),
    '--book-cloth': book.isPlaceholder ? 'var(--color-placeholder-cloth)' : book.spineColor,
    '--book-ink': book.isPlaceholder
      ? 'var(--color-placeholder-text)'
      : isGilded
        ? 'var(--color-ink-gold)'
        : book.textColor,
  }
}

function luminance(color: string): number {
  const channel = (start: number) => (parseInt(color.slice(start, start + 2), 16) / 255) ** 2.2
  return 0.21 * channel(1) + 0.72 * channel(3) + 0.07 * channel(5)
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
