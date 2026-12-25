import { useState } from 'react'
import { tokens } from '../../design/design.ts'
import { t } from '../../texts/texts.ts'
import type { FoundCard } from './catalogKind.ts'

export const STRIP = tokens['size.near-strip']
export const PER_PAGE = 4

export type Cards = readonly FoundCard[]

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
  return first + PER_PAGE < cards.length ? t('catalog.more', { page: first / PER_PAGE + 1, pages }) : t('catalog.first')
}

/** The cards that stand in the drawer now. A new search starts with its first card. The place of an owned item can change without a search. */
export function useResultPage(cards: Cards): [ResultPage, (page: ResultPage) => void] {
  const [page, setPage] = useState({ cards, first: 0 })
  if (page.cards !== cards) setPage({ cards, first: isSameSearch(page.cards, cards) ? page.first : 0 })
  return [page, setPage]
}

export const isSameSearch = (before: Cards, now: Cards): boolean =>
  before.length === now.length && before.every((card, index) => card.title === now[index]?.title && card.id === now[index].id)
