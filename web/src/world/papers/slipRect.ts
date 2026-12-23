import { tokens } from '../../design/design.ts'
import type { Rect } from './rect.ts'

const SLIP = { height: 112, margin: 14, least: 176 }

/** The slip has the same place for each removal: the lower right corner, beside or below the open book. */
export function slipRect(width: number, height: number, bookRight: number | null): Rect {
  const beside = bookRight === null ? width : width - bookRight - SLIP.margin * 1.6
  const wanted = Math.min(tokens['size.slip-width'], width - 2 * SLIP.margin)
  // A slip beside the book is a little narrower. When there is no place beside the book, it lies below the book.
  const size = beside >= SLIP.least + SLIP.margin ? Math.min(wanted, beside - SLIP.margin) : wanted
  const tall = size < tokens['size.slip-width'] * 0.9 ? SLIP.height * 1.2 : SLIP.height
  return { left: width - size - SLIP.margin, top: height - tall - SLIP.margin, width: size, height: tall }
}
