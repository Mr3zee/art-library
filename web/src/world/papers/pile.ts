/** The highest pile of cards on the paper of a list. */
export const CARD_LIMIT = 40

/** The cards of the pile: one for each book, or for several books of a long list. The first book has a card already. */
export function cardsFor(books: number, total: number): number {
  if (books <= 0) return 0
  return total <= CARD_LIMIT ? Math.min(books, CARD_LIMIT) : Math.min(CARD_LIMIT, Math.max(1, Math.floor((books / total) * CARD_LIMIT)))
}

/** The number of the lines in the text of a list, as the view model counts them for plain ISBNs. */
export const countLines = (text: string): number => text.split(/[\n,;]/).filter((line) => line.trim() !== '').length
