import type { BlockView, HiddenBookView } from 'art-library-client'
import { TAB } from './bookPlan.ts'

/** What the layout needs to know about a card. */
export interface CardText {
  id: string
  /** The name of a friend, or the address of a sent request. The cards are in its order. */
  sortName: string
  /** The height of the visible part of the card, in CSS pixels. */
  height: number
}

/** The place of a card on its page, in CSS pixels from the upper edge of the page. */
export interface PlacedCard {
  id: string
  top: number
  height: number
}

export type Leaf =
  /** The inner side of the front cover, with the pocket for the calling cards. */
  | { kind: 'cover' }
  /** The card "What friends see". */
  | { kind: 'sharing' }
  /** The part of this card about the rooms, when the page is too small for the complete card. */
  | { kind: 'rooms' }
  | { kind: 'hidden'; books: readonly HiddenBookView[]; isLast: boolean }
  /** @property isNobody the page of a book without friends: only the empty card, below some words */
  | { kind: 'cards'; cards: readonly PlacedCard[]; isNobody?: boolean }
  | { kind: 'blocked'; blocks: readonly BlockView[]; isFirst: boolean }

export interface Tab {
  letter: string
  /** The index of the page with the first card of the letter. */
  page: number
}

export interface AddressPages {
  pages: readonly Leaf[]
  tabs: readonly Tab[]
  /** The first page of each letter, also of a letter without a tab. */
  letters: readonly Tab[]
}

/** The ID of the empty cards. They lie in a pile before the first friend. */
export const EMPTY_CARD = 'empty'
/** The words above the empty card in a book without friends. */
export const NOBODY_HEAD = 120
/** The free space of a page above and below its cards. */
export const PAGE_HEAD = 30
export const PAGE_FOOT = 34
export const CARD_GAP = 5
/** A line of the list of hidden books, and of the list of blocks, with its word. */
export const LINE = { hidden: 44, blocked: 46 }
/** The title and the first sentence of these lists. */
const LIST_HEAD = 74
/** A tab isn't lower than this, so its letter has a size for reading. */
const LEAST_TAB = 18

function chunks<T>(all: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(all.length / size) }, (_, index) => all.slice(index * size, (index + 1) * size))
}

/** The first letter of a name. All names without a letter have one tab. */
export function initialOf(name: string): string {
  const first = /^\P{L}*$/u.test(name) ? '' : (Array.from(name.trim())[0] ?? '')
  return /\p{L}/u.test(first) ? first.toUpperCase() : '#'
}

interface Contents {
  cards: readonly CardText[]
  hidden: readonly HiddenBookView[]
  blocks: readonly BlockView[]
  /** The height of the empty card. */
  empty: number
  /** The card "What friends see" needs two pages. */
  isSplit: boolean
}

/**
 * Lays out all pages of the book.
 *
 * @param height the height of a page in CSS pixels
 * @param compare the alphabet of the language. Two letters that are equal in it have one tab.
 */
export function layOutPages({ cards, hidden, blocks, empty, isSplit }: Contents, height: number, compare: (one: string, other: string) => number): AddressPages {
  const isNobody = cards.length === 0
  // Without friends, the empty card is beside the pocket with the calling cards.
  const pages: Leaf[] = [{ kind: 'cover' }, ...(isNobody ? [{ kind: 'cards', cards: [{ id: EMPTY_CARD, top: NOBODY_HEAD, height: empty }], isNobody } as const] : []), { kind: 'sharing' }, ...(isSplit ? [{ kind: 'rooms' } as const] : [])]
  const linesOf = (line: number) => Math.max(1, Math.floor((height - LIST_HEAD - PAGE_FOOT) / line))
  const lists = chunks(hidden, linesOf(LINE.hidden))
  lists.forEach((books, index) => pages.push({ kind: 'hidden', books, isLast: index === lists.length - 1 }))
  const tabs: Tab[] = []
  let page: PlacedCard[] = isNobody ? [] : [{ id: EMPTY_CARD, top: PAGE_HEAD, height: empty }]
  let top = isNobody ? PAGE_HEAD : PAGE_HEAD + empty + CARD_GAP
  const end = height - PAGE_FOOT
  for (const card of cards) {
    if (page.length > 0 && top + card.height > end) {
      pages.push({ kind: 'cards', cards: page })
      page = []
      top = PAGE_HEAD
    }
    page.push({ id: card.id, top, height: card.height })
    top += card.height + CARD_GAP
    const letter = initialOf(card.sortName)
    const last = tabs.at(-1)
    if (!last || compare(last.letter, letter) !== 0) tabs.push({ letter, page: pages.length })
  }
  if (page.length > 0) pages.push({ kind: 'cards', cards: page })
  const listed = chunks(blocks, linesOf(LINE.blocked))
  ;(listed.length > 0 ? listed : [[]]).forEach((blocks, index) => pages.push({ kind: 'blocked', blocks, isFirst: index === 0 }))
  return { pages, tabs: thinOut(tabs, Math.floor(height / LEAST_TAB)), letters: tabs }
}

/** The tabs of an open book keep their letters and their places. Each one goes to the page that its first card has now. */
export function followCards(tabs: readonly Tab[], letters: readonly Tab[], compare: (one: string, other: string) => number): readonly Tab[] {
  return tabs.map(({ letter, page }) => ({ letter, page: letters.find((each) => compare(each.letter, letter) >= 0)?.page ?? letters.at(-1)?.page ?? page }))
}

/** Many alphabets together have more letters than the edge of the book. A tab then stands for the letters up to the next one. */
function thinOut(tabs: readonly Tab[], most: number): readonly Tab[] {
  const each = Math.ceil(tabs.length / Math.max(1, most))
  return each <= 1 ? tabs : tabs.filter((_, index) => index % each === 0)
}

/** The upper edge and the height of a tab on the edge of the page, in parts of the height of the page. */
export function placeTab(index: number, count: number, pageMm: number): { top: number; height: number } {
  const step = Math.min(TAB.most, (pageMm - 2 * TAB.inset) / Math.max(1, count))
  return { top: (TAB.inset + index * step) / pageMm, height: (step - TAB.gap) / pageMm }
}

/** The two pages in front of the reader, or one page in a narrow window. */
export function pagesOfSpread(spread: number, hasTwoPages: boolean): { left: number | null; right: number } {
  return hasTwoPages ? { left: 2 * spread, right: 2 * spread + 1 } : { left: null, right: spread }
}

export const spreadOfPage = (page: number, hasTwoPages: boolean) => (hasTwoPages ? Math.floor(page / 2) : page)
export const lastSpread = (pages: number, hasTwoPages: boolean) => spreadOfPage(pages - 1, hasTwoPages)

/** The leaf with this page lies at the right side of the fold. */
export const isAtRight = (page: number, spread: number, hasTwoPages: boolean) => page >= pagesOfSpread(spread, hasTwoPages).right

/** The number of the lines of a text that breaks at any letter. */
export function countLines(text: string, width: number, measure: (text: string) => number): number {
  let lines = 1
  let line = 0
  for (const letter of text) {
    const wide = measure(letter)
    if (line > 0 && line + wide > width) {
      lines++
      line = 0
    }
    line += wide
  }
  return lines
}

/**
 * The card that a typed letter jumps to: the next one with this letter after the last one, and then the first one again.
 *
 * @param from the ID of the card that the last letter found, or `null`
 */
export function findByLetter(cards: readonly Pick<CardText, 'id' | 'sortName'>[], letter: string, from: string | null, compare: (one: string, other: string) => number): string | null {
  const found = cards.filter(({ sortName }) => compare(initialOf(sortName), letter) === 0)
  const at = found.findIndex(({ id }) => id === from)
  return found[(at + 1) % Math.max(1, found.length)]?.id ?? null
}
