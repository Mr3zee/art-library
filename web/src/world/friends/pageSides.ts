import { isAtRight, pagesOfSpread } from './addressPages.ts'
import type { Side } from './bookPlan.ts'

/**
 * Which page and which tabs are on each side. During a turn, the leaf lies between the pair of pages at its left and the one at its right.
 *
 * @param low the number of the left pair, and `high` of the right one. In a relaid book, each number counts in the pages of its own pair.
 * @param isRelaid the pages get new places with this turn. The leaf then turns also when both pairs of pages have the same number.
 */
export function sidesOf(low: number, high: number, hasTwoPages: boolean, isRelaid = false) {
  const [first, last] = [pagesOfSpread(low, hasTwoPages), pagesOfSpread(high, hasTwoPages)]
  const isTurning = low !== high || isRelaid
  return {
    page: { left: first.left, right: last.right, front: isTurning ? first.right : null, back: isTurning ? last.left : null } satisfies Record<Side, number | null>,
    /**
     * The sides where the tab of a page is. The tab of the leaf is visible from both sides.
     *
     * @param page the page of the tab for the lower pair, and `highPage` for the higher one
     */
    hasTab: (side: Side, page: number, highPage = page): boolean => {
      const [atLow, atHigh] = [isAtRight(page, low, hasTwoPages), isAtRight(highPage, high, hasTwoPages)]
      if (side === 'left') return !atLow
      if (side === 'right') return atHigh
      return isTurning && atLow && !atHigh
    },
  }
}
