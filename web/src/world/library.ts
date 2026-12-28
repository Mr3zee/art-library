import type { BookcaseView, PlacedBookView, RowView } from 'art-library-client'

export type Step = 'left' | 'right' | 'up' | 'down' | 'home' | 'end'

export const rowsOf = (view: BookcaseView): RowView[] => [...view.shelves, view.cart]

export const rowName = (row: RowView): string => row.name || 'the wishlist wheel'

/** The items of a row. A long series has more than one case on its boards, and it is one item. */
export const itemsOf = (row: RowView): PlacedBookView[] => row.books.filter(({ book }) => book.caseNumber === 0)

export function findBook(view: BookcaseView, itemId: string): { row: RowView; index: number; placed: PlacedBookView } | null {
  for (const row of rowsOf(view)) {
    const books = itemsOf(row)
    const index = books.findIndex(({ book }) => book.itemId === itemId)
    const placed = books[index]
    if (placed) return { row, index, placed }
  }
  return null
}

/** Returns the book that the arrow keys select next. Up and down go to the nearest book of the next board. */
export function findNeighbor(view: BookcaseView, itemId: string, step: Step): string | null {
  const found = findBook(view, itemId)
  if (!found) return null
  const { row, index, placed } = found
  const books = itemsOf(row)
  const id = (other: PlacedBookView | undefined) => other?.book.itemId ?? null
  switch (step) {
    case 'left':
      return id(books[index - 1])
    case 'right':
      return id(books[index + 1])
    case 'home':
      return id(books[0])
    case 'end':
      return id(books.at(-1))
    default: {
      const boards = rowsOf(view)
        .flatMap((each) => Array.from({ length: each.boards }, (_, board) => itemsOf(each).filter((other) => other.board === board)))
        .filter((onBoard) => onBoard.length > 0)
      const from = boards.findIndex((onBoard) => onBoard.includes(placed))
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
