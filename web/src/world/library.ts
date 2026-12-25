import type { BookcaseView, PlacedBookView, RowView } from 'art-library-client'
import { t } from '../texts/texts.ts'
import { placedPosition } from './books/positions.ts'

export type Step = 'left' | 'right' | 'up' | 'down' | 'home' | 'end'

export const rowsOf = (view: BookcaseView): RowView[] => [...view.shelves, view.cart]

export const rowName = (row: RowView): string => row.name || 'the wishlist cart'

/** What a screen reader says after an item got its next position. */
export function turnedText(title: string, placed: PlacedBookView): string {
  const position = placedPosition(placed)
  return t('room.turn.spoken', { title, position: position === 'face-out' ? 'other' : position })
}

export function findBook(view: BookcaseView, itemId: string): { row: RowView; index: number; placed: PlacedBookView } | null {
  for (const row of rowsOf(view)) {
    const index = row.books.findIndex(({ book }) => book.itemId === itemId)
    const placed = row.books[index]
    if (placed) return { row, index, placed }
  }
  return null
}

/** Returns the book that the arrow keys select next. Up and down go to the nearest book of the next board. */
export function findNeighbor(view: BookcaseView, itemId: string, step: Step): string | null {
  const found = findBook(view, itemId)
  if (!found) return null
  const { row, index, placed } = found
  const id = (other: PlacedBookView | undefined) => other?.book.itemId ?? null
  switch (step) {
    case 'left':
      return id(row.books[index - 1])
    case 'right':
      return id(row.books[index + 1])
    case 'home':
      return id(row.books[0])
    case 'end':
      return id(row.books.at(-1))
    default: {
      const boards = rowsOf(view)
        .flatMap((each) => Array.from({ length: each.boards }, (_, board) => each.books.filter((other) => other.board === board)))
        .filter((books) => books.length > 0)
      const from = boards.findIndex((books) => books.includes(placed))
      const next = boards[from + (step === 'up' ? -1 : 1)]
      const distance = (other: PlacedBookView) => Math.abs(other.offsetMm - placed.offsetMm)
      return id(next?.reduce((best, other) => (distance(other) < distance(best) ? other : best)))
    }
  }
}

/** Returns the first book that is in another row than before. */
export function findMoved(before: BookcaseView, after: BookcaseView): string | null {
  // A row that is the same object has the same books. A step of a drag changes only one or two rows.
  const oldRows = new Set(rowsOf(before))
  const newRows = new Set(rowsOf(after))
  const rowOf = new Map<string, string>()
  for (const row of oldRows) if (!newRows.has(row)) for (const { book } of row.books) rowOf.set(book.itemId, row.id)
  for (const row of newRows) {
    if (oldRows.has(row)) continue
    for (const { book } of row.books) {
      const old = rowOf.get(book.itemId)
      if (old !== undefined && old !== row.id) return book.itemId
    }
  }
  return null
}
