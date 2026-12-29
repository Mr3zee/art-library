/** The sizes of the ledger "Readers" in millimeters. `over`: the cover is so much larger than the pages. */
export const LEDGER = { width: 200, height: 260, thickness: 24, board: 3, over: 3.5 } as const
/** A thumb tab stands out of the edge of its leaf by `out`. `most` is its height with a gap to the next one, and `inset` is the free edge above and below all tabs. */
export const TAB = { out: 8, most: 9.2, gap: 0.6, inset: 4 } as const
/** The boards go over the tabs too, so the closed ledger hides them. */
export const COVER = LEDGER.width + TAB.out + LEDGER.over
/** The paper strip of one reader. `x` is from the fold to its nearer end, and `step` is from strip to strip. */
export const STRIP = { x: 14, width: 176, height: 19, step: 22 } as const
/** The slip of an open invite is a shorter strip after the last reader. In the lowest windows, it is as long as its words. */
export const SLIP = { width: 152 } as const
/** The title is above the strips, and the number of the page is below them. */
export const PAGE = { head: 26, foot: 12, strips: 10 } as const

const TWO_PAGES_PX = 700
const MARGIN = { x: 8, y: 21 }
/** In a low window, the margins above and below are this part of the height, so the lines of a strip have their place. */
const LOW_MARGIN = 1 / 31

/** The place of the open ledger on the window, in CSS pixels. */
export interface LedgerPlan {
  /** CSS pixels for one millimeter of the page. */
  unit: number
  hasTwoPages: boolean
  /** The fold between the pages, and the upper edge of the pages. */
  fold: number
  top: number
}

/** A window that is too narrow for two pages shows the right one. The other half of the ledger is outside of it. */
export function planLedger(width: number, height: number): LedgerPlan {
  const hasTwoPages = width >= TWO_PAGES_PX
  const marginY = Math.min(MARGIN.y, height * LOW_MARGIN)
  const unit = Math.min((height - 2 * marginY) / (LEDGER.height + 2 * LEDGER.over), (width - 2 * MARGIN.x) / (hasTwoPages ? 2 * COVER : COVER))
  return { unit, hasTwoPages, fold: hasTwoPages ? width / 2 : (width - COVER * unit) / 2, top: (height - LEDGER.height * unit) / 2 }
}

/** The ledger always has its two first pages, also with one reader. */
export const countPages = (readers: number): number => Math.max(2, Math.ceil(readers / PAGE.strips))

/** The strips on a page, as the places of their readers in the list of the server: from the first one to the one before `end`. */
export const stripsOn = (page: number, readers: number): { start: number; end: number } => ({
  start: Math.min(readers, page * PAGE.strips),
  end: Math.min(readers, (page + 1) * PAGE.strips),
})

/** The page of a reader, and the upper edge of the strip in millimeters below the upper edge of the page. */
export const placeStrip = (index: number): { page: number; top: number } => ({
  page: Math.floor(index / PAGE.strips),
  top: PAGE.head + (index % PAGE.strips) * STRIP.step,
})
