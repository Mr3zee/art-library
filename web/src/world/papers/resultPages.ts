import type { CardCatalogView } from 'art-library-client'
import { tokens } from '../../design/design.ts'

export const STRIP = tokens['size.near-strip']
export const PER_PAGE = 4

export type Cards = CardCatalogView['cards']

/** The found cards that stand in the drawer now. */
export interface ResultPage {
  cards: Cards
  first: number
}

export const stripsOf = (cards: Cards): number => Math.min(PER_PAGE, cards.length) * STRIP
export const nextPage = ({ cards, first }: ResultPage): ResultPage => ({ cards, first: first + PER_PAGE < cards.length ? first + PER_PAGE : 0 })
/** The word that brings the next cards, or `null` when all of them are there. */
export function pageText({ cards, first }: ResultPage): string | null {
  const pages = Math.ceil(cards.length / PER_PAGE)
  if (pages <= 1) return null
  return first + PER_PAGE < cards.length ? `More cards (${String(first / PER_PAGE + 1)} of ${String(pages)})` : 'Back to the first cards'
}

export const isSameSearch = (before: Cards, now: Cards): boolean =>
  before.length === now.length && before.every((card, index) => card.title === now[index]?.title && card.isbn13 === now[index].isbn13)
