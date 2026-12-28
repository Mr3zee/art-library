import type { BookcaseView, RowView } from 'art-library-client'
import { change } from './change.ts'

/** The things of the wheel that another thing moves, with their trays before and after. The reader moves the thing in the hand and the one that it puts down. */
function moved(before: BookcaseView, after: BookcaseView): { from: number; to: number }[] {
  const own = [before.heldItemId, after.heldItemId, after.lastPlaced?.itemId]
  const trays = new Map(before.cart.books.map(({ book, board }) => [book.itemId, board]))
  return after.cart.books.flatMap(({ book: { itemId }, board }) => {
    const from = trays.get(itemId)
    return from === undefined || own.includes(itemId) ? [] : [{ from, to: board }]
  })
}

/**
 * The number of a new tray between two others (P-242), or `null`. All things from there on have the next number, and no thing on the trays before it goes further than
 * to the new tray.
 */
export function newTrayIn(before: BookcaseView, after: BookcaseView): number | null {
  const things = moved(before, after)
  const trays = [...new Set(things.map(({ from }) => from))].sort((a, b) => a - b)
  return trays.find((tray) => things.every(({ from, to }) => (from >= tray ? to === from + 1 : to === from || to === tray))) ?? null
}

/** The library with one more tray that is empty. Each thing is still on the same tray, which has another number now. */
export function withNewTray(view: BookcaseView, tray: number): BookcaseView {
  const cart: RowView = change(view.cart, {
    boards: view.cart.boards + 1,
    books: view.cart.books.map((placed) => (placed.board < tray ? placed : change(placed, { board: placed.board + 1 }))),
  })
  return change(view, { cart })
}

/** The tray that gets the last things of a full one, or `null`. A change of the whole wishlist has no such tray. */
export function crossedTrayIn(before: BookcaseView, after: BookcaseView): number | null {
  const [first, ...others] = moved(before, after).filter(({ from, to }) => from !== to)
  return first && first.to === first.from + 1 && others.every(({ from, to }) => from === first.from && to === first.to) ? first.to : null
}
