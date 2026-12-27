/** The sizes of the address book in millimeters. It stands closed in its rack. Open, it has two pages of this size. */
export const BOOK = { width: 62, height: 82, thickness: 13, board: 1.5, /** The cover is so much larger than the pages. */ over: 2.2 }
/** The sides that the reader can see: the two pages that lie, and the two sides of the leaf that turns. */
export const SIDES = ['left', 'right', 'front', 'back'] as const
export type Side = (typeof SIDES)[number]
/** A thumb tab stands out of the edge of its leaf. */
export const TAB = { out: 4.6, most: 9, gap: 0.5, inset: 3 }
/** The boards go over the tabs too, as on each book with a thumb index. So the shut book hides its tabs, and they never have to come from nowhere. */
export const COVER_WIDTH = BOOK.width + TAB.out + BOOK.over

/** The upper edge and the height of a tab on the edge of the page, in parts of the height of the page. */
export function placeTab(index: number, count: number, pageMm: number): { top: number; height: number } {
  const step = Math.min(TAB.most, (pageMm - 2 * TAB.inset) / Math.max(1, count))
  return { top: (TAB.inset + index * step) / pageMm, height: (step - TAB.gap) / pageMm }
}

const TWO_PAGES_PX = 700
const MARGIN = { x: 12, y: 21 }
/** On a large window, the pages stay as large as a real book in the hand. */
const MAX_UNIT = 6.67

/** The place of the open book on the window, in CSS pixels. */
export interface BookPlan {
  /** CSS pixels for one millimeter of the page. */
  unit: number
  hasTwoPages: boolean
  /** The fold between the pages, and the upper edge of the pages. */
  fold: number
  top: number
  /** The size of a page. */
  width: number
  height: number
}

/** A window that is too narrow for two pages shows the right one. The other half of the book is outside of it. */
export function planBook(width: number, height: number): BookPlan {
  const hasTwoPages = width >= TWO_PAGES_PX
  const page = COVER_WIDTH
  const unit = Math.min(MAX_UNIT, (height - 2 * MARGIN.y) / BOOK.height, (width - 2 * MARGIN.x) / (hasTwoPages ? 2 * page : page))
  const size = { width: Math.round(BOOK.width * unit), height: Math.round(BOOK.height * unit) }
  return {
    unit,
    hasTwoPages,
    fold: Math.round(hasTwoPages ? width / 2 : (width - page * unit) / 2),
    top: Math.round((height - size.height) / 2),
    ...size,
  }
}
