import type { BookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import { bindingOf } from './bookStyle.ts'
import { CURVE } from './caseGeometry.ts'

/**
 * The two pages of the open book. The 3D scene and the layer with the text take all places from here, so the text is
 * always on its page. X starts at the fold between the pages, and Y starts at the head and goes down.
 */
export interface Sheet {
  left: number
  top: number
  width: number
  height: number
}

/** The distance from the front of the spine to the fold. */
export function foldOf(book: BookView): number {
  return CURVE[bindingOf(book)] * book.thicknessMm + 1
}

export function pagesOf(book: BookView) {
  const width = book.widthMm - foldOf(book)
  const height = book.heightMm
  const card = { width: width * 0.76, height: height * 0.7 }
  const pocket = { width: width * 0.84, height: height * 0.2 }
  const tab = { width: Math.min(46, width * 0.4), height: 15 }
  return {
    width,
    height,
    /** The height with the tab below the book. */
    fullHeight: height + tab.height,
    card: { left: -(width + card.width) / 2, top: height * 0.06, ...card },
    pocket: { left: -(width + pocket.width) / 2, top: height * 0.72, ...pocket },
    tab: { left: width * 0.94 - tab.width, top: height - 1, ...tab },
  } satisfies Record<string, number | Sheet>
}

/** The place of the open book on the screen, in CSS pixels. */
export interface Spread {
  /** The fold, and the upper edge of the pages. */
  x: number
  y: number
  /** CSS pixels for one millimeter of the book. */
  scale: number
}

/** The middle of the book is a little above the middle of the window, because the tab and the ribbon hang below it. */
export const READING_Y = 0.485

export function spreadOf(book: BookView, width: number, height: number): Spread {
  const scale = readingScale(book, width, height)
  return { x: width / 2, y: height * READING_Y - (book.heightMm * scale) / 2, scale }
}

/** The size of the book in front of the reader in a view of any unit. */
export function readingScale(book: BookView, width: number, height: number): number {
  return Math.min((height * tokens['scene.reading-height']) / book.heightMm, (width * 0.94) / (2 * pagesOf(book).width))
}
