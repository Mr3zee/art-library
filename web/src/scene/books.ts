import type { BookView, PlacedBookView, RowView } from 'art-library-client'
import { useMemo } from 'react'
import { findSpot, type Scene, type Spot } from './rows.ts'

export type Step = 'left' | 'right' | 'up' | 'down' | 'home' | 'end'

/** Returns the book that the arrow keys select next. Up and down go to the nearest book of the next board. */
export function findNeighbor({ view }: Scene, itemId: string, step: Step): string | null {
  const rows = [...view.shelves, view.cart]
  const row = rows.find((each) => each.books.some((placed) => placed.book.itemId === itemId))
  if (!row) return null
  const index = row.books.findIndex((placed) => placed.book.itemId === itemId)
  const current = row.books[index]
  if (!current) return null
  const id = (placed: PlacedBookView | undefined) => placed?.book.itemId ?? null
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
      const boards = rows
        .flatMap((each) =>
          Array.from({ length: each.boards }, (_, board) => each.books.filter((placed) => placed.board === board)),
        )
        .filter((books) => books.length > 0)
      const from = boards.findIndex((books) => books.includes(current))
      const next = boards[from + (step === 'up' ? -1 : 1)]
      if (!next) return null
      const distance = (placed: PlacedBookView) => Math.abs(placed.offsetMm - current.offsetMm)
      return id([...next].sort((a, b) => distance(a) - distance(b))[0])
    }
  }
}

/** Each row has one tab stop: the book that had the focus last, or the first book. */
export function findTabStop(books: PlacedBookView[], focused: string | undefined): string | null {
  return books.some((placed) => placed.book.itemId === focused) ? (focused ?? null) : null
}

/** Returns the books that are in another row than before. */
export function findMoved(before: Scene, after: Scene): { book: BookView; from: Spot }[] {
  // A row that is the same object has the same books. A step of a drag changes only one or two rows.
  const oldRows = new Set<RowView>([...before.view.shelves, before.view.cart])
  const newRows = new Set<RowView>([...after.view.shelves, after.view.cart])
  const rowOf = new Map<string, string>()
  for (const row of oldRows) {
    if (!newRows.has(row)) for (const { book } of row.books) rowOf.set(book.itemId, row.id)
  }
  return [...newRows].filter((row) => !oldRows.has(row)).flatMap((row) =>
    row.books.flatMap(({ book }) => {
      const old = rowOf.get(book.itemId)
      const from = old !== undefined && old !== row.id ? findSpot(before, book.itemId) : null
      return from ? [{ book, from }] : []
    }),
  )
}

export function useStableIds(ids: string[]): readonly string[] {
  const key = JSON.stringify(ids)
  return useMemo(() => JSON.parse(key) as string[], [key])
}
