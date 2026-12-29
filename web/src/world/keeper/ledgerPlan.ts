/** The sizes of the ledger "Readers" in millimeters. `over`: the cover is so much larger than the pages. */
export const LEDGER = { width: 200, height: 260, thickness: 24, board: 3, over: 3.5 } as const
/** A thumb tab stands out of the edge of its leaf by `out`. `most` is its height with a gap to the next one, and `inset` is the free edge above and below all tabs. */
export const TAB = { out: 8, most: 9.2, gap: 0.6, inset: 4 } as const
/** The boards go over the tabs too, so the closed ledger hides them. */
export const COVER = LEDGER.width + TAB.out + LEDGER.over
/** The paper strip of one reader. `x` is from the fold to its nearer end, and `step` is from strip to strip. */
export const STRIP = { x: 14, width: 176, height: 19, step: 22 } as const
/** The slip of an open invite is a shorter strip on the pages after the last reader. In the lowest windows, it is as long as its words. */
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

/** What is in the ledger: first the strips of the readers, and then the slips of the open invites. */
export interface LedgerList {
  readers: number
  slips: number
  /** The first page of the slips. No reader is on it. */
  slipPage: number
}

/** @param slipPage the page where the slips begin at least. An open ledger keeps it, so the slips stay when the last strip of a page is gone. */
export const listOf = (readers: number, slips = 0, slipPage = 0): LedgerList => ({ readers, slips, slipPage: Math.max(slipPage, Math.ceil(readers / PAGE.strips)) })

/** The ledger always has its two first pages, also with one reader. @param hasNote a line stands at the place of the first slip */
export const countPages = ({ readers, slips, slipPage }: LedgerList, hasNote = false): number =>
  Math.max(2, Math.ceil(readers / PAGE.strips), slips > 0 || hasNote ? slipPage + Math.max(1, Math.ceil(slips / PAGE.strips)) : 0)

/** The strips on a page, as their places in the list: from the first one to the one before `end`. */
export function stripsOn(page: number, { readers, slips, slipPage }: LedgerList): { start: number; end: number } {
  const [first, count, row] = page < slipPage ? [0, readers, page * PAGE.strips] : [readers, slips, (page - slipPage) * PAGE.strips]
  return { start: first + Math.min(count, row), end: first + Math.min(count, row + PAGE.strips) }
}

/** The page of a strip, its row there, and its upper edge in millimeters below the upper edge of the page. */
export function placeStrip(index: number, { readers, slipPage }: LedgerList): { page: number; row: number; top: number } {
  const [first, place] = index < readers ? [0, index] : [slipPage, index - readers]
  const row = place % PAGE.strips
  return { page: first + Math.floor(place / PAGE.strips), row, top: PAGE.head + row * STRIP.step }
}
