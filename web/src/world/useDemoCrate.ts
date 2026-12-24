import type { BookcaseView, createBookcaseViewModel, RowView } from 'art-library-client'
import { useMemo, useState } from 'react'
import { isDemo } from '../gateway.ts'
import { rowsOf } from './library.ts'
import { crateSpace } from './objects/CrateObject.ts'
import { fitsInCrate, planCrate, type CrateSpace } from './objects/crateLayout.ts'
import type { Room } from './room.ts'
import type { CratedBook, CrateFeed } from './useCrate.ts'

interface DemoState {
  crated: readonly CratedBook[]
  /** The books that fell. They come back with a reload of the page. */
  gone: readonly string[]
  /** The book that the hand took out of the crate. */
  liftedId: string | null
}

type Model = ReturnType<typeof createBookcaseViewModel>

const wanted = isDemo ? new URLSearchParams(window.location.search).get('crate') : null
const FULL = 'full'

/**
 * The crate with books of the demo library: `?crate=5` starts with 5 books, and `?crate=full` with as many as fit. It only hides
 * the books from the view, and changes nothing in the library. The view model of the crate replaces it.
 */
export function useDemoCrate(view: BookcaseView, model: Model, room: Room): { view: BookcaseView; feed: CrateFeed | null } {
  const [state, setState] = useState<DemoState | null>(null)
  if (wanted !== null && state === null && view.isLoaded) setState({ crated: firstBooks(view, crateSpace(room)), gone: [], liftedId: null })
  const heldId = view.heldItemId ?? null
  // The hand put the book on a shelf.
  if (state?.liftedId != null && state.liftedId !== heldId) setState({ ...state, liftedId: null, crated: without(state.crated, [state.liftedId]) })
  const crated = state?.crated
  const gone = state?.gone
  const liftedId = state?.liftedId ?? null
  const shown = useMemo(() => {
    const hidden = new Set([...(crated ?? []).map(({ book }) => book.itemId), ...(gone ?? [])])
    if (liftedId !== null) hidden.delete(liftedId)
    return hidden.size === 0 ? view : hide(view, hidden)
  }, [view, crated, gone, liftedId])
  if (wanted === null || !state) return { view, feed: null }
  const feed: CrateFeed = {
    books: state.crated,
    put: (itemId) => {
      // A book in the hand can be in no row, so it goes back to its old place first.
      model.putBack()
      const crated = state.crated.some(({ book }) => book.itemId === itemId) ? state.crated : [...state.crated, ...find(model.getSnapshot(), itemId)]
      setState({ ...state, crated, liftedId: null })
    },
    lift: (itemId) => {
      setState({ ...state, liftedId: itemId })
      model.pickUp(itemId)
    },
    takeBack: (itemId) => {
      setState({ ...state, crated: without(state.crated, [itemId]) })
    },
    empty: (itemIds) => {
      setState({ ...state, crated: without(state.crated, itemIds), gone: [...state.gone, ...itemIds] })
      return Promise.resolve(true)
    },
  }
  return { view: shown, feed }
}

const without = (books: readonly CratedBook[], itemIds: readonly string[]) => books.filter(({ book }) => !itemIds.includes(book.itemId))

function hide(view: BookcaseView, hidden: ReadonlySet<string>): BookcaseView {
  const rowOf = (row: RowView) =>
    row.books.some(({ book }) => hidden.has(book.itemId)) ? (Object.create(row, { books: { value: row.books.filter(({ book }) => !hidden.has(book.itemId)) } }) as RowView) : row
  return Object.create(view, { shelves: { value: view.shelves.map(rowOf) }, cart: { value: rowOf(view.cart) } }) as BookcaseView
}

function find(view: BookcaseView, itemId: string): CratedBook[] {
  return rowsOf(view).flatMap((row) => row.books.filter(({ book }) => book.itemId === itemId).map(({ book }) => describe(book, row, view)))
}

function describe(book: CratedBook['book'], row: RowView, view: BookcaseView): CratedBook {
  const reads = book.reads.length
  const details = [reads > 0 && `${String(reads)} ${reads === 1 ? 'read' : 'reads'}`, book.opinion && 'a private note'].filter(Boolean).join(', ')
  return { book, details: details || null, origin: row === view.cart ? 'the cart' : row.name }
}

/** The last books of the shelves in turn. The last place of a full crate gets the thickest book that fits. */
function firstBooks(view: BookcaseView, space: CrateSpace): CratedBook[] {
  const rows = view.shelves.map((row) => ({ row, books: row.books.map(({ book }) => book) }))
  const candidates = Array.from({ length: Math.max(0, ...rows.map(({ books }) => books.length)) }, (_, index) => rows.flatMap(({ row, books }) => {
    const book = books.at(-1 - index)
    return book ? [describe(book, row, view)] : []
  })).flat()
  const most = wanted === FULL ? Infinity : Math.max(0, Number(wanted) || 0)
  const chosen: CratedBook[] = []
  while (chosen.length < most) {
    const inside = chosen.map(({ book }) => book)
    const fitting = candidates.filter((each) => !chosen.includes(each) && fitsInCrate(inside, each.book, space))
    const isLast = wanted === FULL && planCrate(inside, space).free < LAST_PLACE_MM
    const next = isLast ? fitting.toSorted((a, b) => b.book.thicknessMm - a.book.thicknessMm)[0] : fitting[0]
    if (!next) break
    chosen.push(next)
  }
  return chosen
}

const LAST_PLACE_MM = 45
