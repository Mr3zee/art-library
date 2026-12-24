import type { BufferGeometry } from 'three'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { isAtRight, pagesOfSpread, placeTab, type AddressPages, type Leaf } from './addressPages.ts'
import { BOOK, TAB, type BookPlan } from './bookPlan.ts'

/** The paper on one side of a page, in millimeters from the fold and from the lower edge of the page. */
export interface Face {
  cards: readonly { x: number; y: number; width: number; height: number }[]
  tabs: readonly { y: number; height: number }[]
}

/** The sides that the reader can see: the two pages that lie, and the two sides of the leaf that turns. */
export const SIDES = ['left', 'right', 'front', 'back'] as const
export type Side = (typeof SIDES)[number]
export type Faces = Record<Side, Face | null>

/** The free space beside a card. The side at the fold is wider. */
export const CARD_X = { fold: 5, edge: 3.5 }
export const CARD_WIDTH = BOOK.width - CARD_X.fold - CARD_X.edge
/** The pocket for the calling cards on the inner side of the cover. */
export const POCKET = { height: 34, bottom: 5 }

/** Which page and which tabs are on each side. During a turn, the leaf lies between `from` and `to`. */
export function sidesOf(from: number, to: number, hasTwoPages: boolean) {
  const [low, high] = [Math.min(from, to), Math.max(from, to)]
  const [first, last] = [pagesOfSpread(low, hasTwoPages), pagesOfSpread(high, hasTwoPages)]
  const isTurning = low !== high
  return {
    page: { left: first.left, right: last.right, front: isTurning ? first.right : null, back: isTurning ? last.left : null } satisfies Record<Side, number | null>,
    /** The sides where the tab of a page is. The tab of the leaf is visible from both sides. */
    hasTab: (side: Side, page: number): boolean => {
      const [atLow, atHigh] = [isAtRight(page, low, hasTwoPages), isAtRight(page, high, hasTwoPages)]
      if (side === 'left') return !atLow
      if (side === 'right') return atHigh
      return isTurning && atLow && !atHigh
    },
  }
}

/** @param taken the card that isn't in its slits */
export function facesOf({ pages, tabs }: AddressPages, from: number, to: number, { unit, hasTwoPages }: BookPlan, taken: ReadonlySet<string>): Faces {
  const { page, hasTab } = sidesOf(from, to, hasTwoPages)
  const face = (side: Side): Face | null => {
    const isLeaf = side === 'front' || side === 'back'
    if (isLeaf && from === to) return null
    const index = page[side]
    const isLeftHand = side === 'left' || side === 'back'
    return {
      cards: index === null ? [] : cardsOf(pages[index], unit, isLeftHand, taken),
      tabs: tabs.flatMap((tab, at) => {
        if (!hasTab(side, tab.page)) return []
        const { top, height } = placeTab(at, tabs.length, BOOK.height)
        return [{ y: BOOK.height * (1 - top - height), height: BOOK.height * height }]
      }),
    }
  }
  return { left: face('left'), right: face('right'), front: face('front'), back: face('back') }
}

function cardsOf(leaf: Leaf | undefined, unit: number, isLeftHand: boolean, taken: ReadonlySet<string>): Face['cards'] {
  const x = isLeftHand ? CARD_X.edge - BOOK.width : CARD_X.fold
  if (leaf?.kind === 'cover') return [{ x, y: POCKET.bottom, width: CARD_WIDTH, height: POCKET.height }]
  if (leaf?.kind !== 'cards') return []
  return leaf.cards.flatMap(({ id, top, height }) => (taken.has(id) ? [] : [{ x, y: BOOK.height - (top + height) / unit, width: CARD_WIDTH, height: height / unit }]))
}

/** The cards and the tabs of a side in one geometry. The page is the plane z = 0, and it looks to +Z. */
export function buildFace({ cards, tabs }: Face, isLeftHand: boolean): BufferGeometry {
  const paper = new SolidBuilder()
  for (const [index, card] of cards.entries()) paper.block({ ...card, z: -0.1, depth: 0.45, bevel: 0.12, grain: 'x', seed: 61 + index })
  for (const [index, { y, height }] of tabs.entries()) {
    paper.block({ x: isLeftHand ? -BOOK.width - TAB.out : BOOK.width - 2, y, z: -0.3, width: TAB.out + 2, height, depth: 0.4, bevel: 0.12, grain: 'x', seed: 91 + index })
  }
  return paper.build()
}
