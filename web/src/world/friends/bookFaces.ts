import type { BufferGeometry } from 'three'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { isAtRight, pagesOfSpread, placeTab, type AddressPages, type Leaf } from './addressPages.ts'
import { BOOK, TAB, type BookPlan, type Side } from './bookPlan.ts'

/** The paper on one side of a page, in millimeters from the fold and from the lower edge of the page. */
export interface Face {
  cards: readonly { x: number; y: number; width: number; height: number; depth?: number }[]
  tabs: readonly { y: number; height: number }[]
}

export type Faces = Record<Side, Face | null>

/** The free space beside a card. The side at the fold is wider. */
export const CARD_X = { fold: 5, edge: 3.5 }
export const CARD_WIDTH = BOOK.width - CARD_X.fold - CARD_X.edge
/** The pocket for the calling cards on the inner side of the cover. */
export const POCKET = { height: 34, bottom: 5, depth: 1.3 }
/** A card in its slits, and the width of the dark line below it. */
const CARD = { depth: 0.45, shade: 0.55 }
/** The part of a blank calling card above the pocket. */
export const BLANK = { height: 4.5, aside: 6 }
/** The ID of the blank calling cards. */
export const CALLING_CARD = 'calling'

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

/** The pages of the lower and of the higher pair. They differ only while a leaf turns to pages that got new places. */
export interface TurnedPages {
  low: AddressPages
  high: AddressPages
}

/** The left page and the front of the leaf belong to the lower pair. */
export const pagesOn = (side: Side, { low, high }: TurnedPages) => (side === 'left' || side === 'front' ? low : high)

/** @param taken the cards that aren't in their slits */
export function facesOf(turned: TurnedPages, low: number, high: number, { unit, hasTwoPages }: BookPlan, taken: ReadonlySet<string>): Faces {
  const isRelaid = turned.low !== turned.high
  const { page, hasTab } = sidesOf(low, high, hasTwoPages, isRelaid)
  const { tabs } = turned.low
  const face = (side: Side): Face | null => {
    const isLeaf = side === 'front' || side === 'back'
    if (isLeaf && low === high && !isRelaid) return null
    const index = page[side]
    const isLeftHand = side === 'left' || side === 'back'
    return {
      cards: index === null ? [] : cardsOf(pagesOn(side, turned).pages[index], unit, isLeftHand, taken),
      tabs: tabs.flatMap((tab, at) => {
        if (!hasTab(side, tab.page, turned.high.tabs[at]?.page)) return []
        const { top, height } = placeTab(at, tabs.length, BOOK.height)
        return [{ y: BOOK.height * (1 - top - height), height: BOOK.height * height }]
      }),
    }
  }
  return { left: face('left'), right: face('right'), front: face('front'), back: face('back') }
}

function cardsOf(leaf: Leaf | undefined, unit: number, isLeftHand: boolean, taken: ReadonlySet<string>): Face['cards'] {
  const x = isLeftHand ? CARD_X.edge - BOOK.width : CARD_X.fold
  if (leaf?.kind === 'cover') {
    const blank = { x: x + BLANK.aside, y: POCKET.bottom + POCKET.height, width: CARD_WIDTH - 2 * BLANK.aside, height: BLANK.height, depth: 0.3 }
    return [{ x, y: POCKET.bottom, width: CARD_WIDTH, height: POCKET.height, depth: POCKET.depth }, ...(taken.has(CALLING_CARD) ? [] : [blank])]
  }
  if (leaf?.kind !== 'cards') return []
  return leaf.cards.flatMap(({ id, top, height }) => (taken.has(id) ? [] : [{ x, y: BOOK.height - (top + height) / unit, width: CARD_WIDTH, height: height / unit }]))
}

/** The cards and the tabs of a side in one geometry. The page is the plane z = 0, and it looks to +Z. */
function buildFace({ cards, tabs }: Face, isLeftHand: boolean): BufferGeometry {
  const paper = new SolidBuilder()
  for (const [index, card] of cards.entries()) {
    const { x, y, width, height, depth = CARD.depth } = card
    paper.block({ x, y, width, height, depth, z: -0.1, bevel: Math.min(0.3, depth * 0.27), grain: 'x', seed: 61 + index })
    if (depth < CARD.depth) continue
    // The dark line below a card shows that it lies on the page.
    paper.block({ x: x - CARD.shade / 2, y: y - CARD.shade, width: width + CARD.shade, height: height + CARD.shade, depth: 0.14, z: -0.1, bevel: 0.02, grain: 'x', seed: 61, tint: 0.6 })
    // At the mouth of a pocket, it is dark behind its edge.
    if (depth > CARD.depth) paper.block({ x, y: y + height - 0.4, width, height: 1.1, depth: 0.5, z: -0.1, bevel: 0.02, grain: 'x', seed: 61, tint: 0.5 })
  }
  for (const [index, { y, height }] of tabs.entries()) {
    paper.block({ x: isLeftHand ? -BOOK.width - TAB.out : BOOK.width, y, z: -0.3, width: TAB.out, height, depth: 0.4, bevel: 0.12, grain: 'x', seed: 91 + index })
  }
  return paper.build()
}

export const buildFaces = ({ left, right, front, back }: Faces): Record<Side, BufferGeometry | null> => ({
  left: left && buildFace(left, true),
  right: right && buildFace(right, false),
  front: front && buildFace(front, false),
  back: back && buildFace(back, true),
})
