import type { Rect } from '../../papers/rect.ts'
import { LEDGER, PAGE, type LedgerPlan } from '../ledgerPlan.ts'
import type { SheetSize } from './stripForm.ts'

/** Nearer to the reader, the strip is a little larger. */
const NEARER = 1.07
const MARGIN = 12
/** The least size of a millimeter of the strip in CSS pixels. With it, the words have space on the strip in letters of the least size. */
const LEAST_UNIT = 2

/**
 * The place on the opposite page. In a narrow window, the ledger has one page, and the strip lies on it. In a low window, the page is too small for the
 * words of the strip. So the strip comes nearer to the reader, and it goes past the outer edge of the page, but never over the fold.
 */
export function placeInHand({ unit, hasTwoPages, fold, top }: LedgerPlan, size: SheetSize, slot: Rect, isLeftHand: boolean, screen: { width: number; height: number }): Rect {
  const wide = LEDGER.width * unit
  const isOnLeft = hasTwoPages && !isLeftHand
  const [from, to] = [hasTwoPages && !isOnLeft ? fold : MARGIN, isOnLeft ? fold : screen.width - MARGIN]
  const near = Math.max(NEARER * unit, Math.min(LEAST_UNIT, (to - from) / size.width, (screen.height - 2 * MARGIN) / size.height))
  const [width, height] = [size.width * near, (size.height / size.panels) * near]
  const middle = fold + (isOnLeft ? -0.5 : 0.5) * wide
  const left = Math.max(from, Math.min(to - width, middle - width / 2))
  // The number of the page and the words beside it stay free.
  const most = Math.min(screen.height - MARGIN, top + (LEDGER.height - PAGE.foot) * unit) - height * size.panels
  return { left: Math.round(left), top: Math.round(Math.max(MARGIN, Math.min(most, top + slot.top - height))), width, height }
}
