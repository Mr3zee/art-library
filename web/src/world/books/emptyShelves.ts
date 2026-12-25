import type { BookcaseView, RowView } from 'art-library-client'
import type { RoomDescription } from '../rooms/RoomDescription.ts'

/** The same object with other values for some of its members. The views of the client have their members on the prototype, so a copy would lose them. */
const change = <T extends object>(view: T, values: Partial<T>): T => Object.create(view, Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value, enumerable: true }]))) as T

const empty = (row: RowView): RowView => change(row, { books: [], boards: 1 })

/** The shelves of the reader with their names, one board for each of them, and nothing on the boards. */
export const withoutItems = (view: BookcaseView): BookcaseView => change(view, { shelves: view.shelves.map(empty), cart: empty(view.cart) })

/**
 * The part of the library for a room with one kind of items. The view models have one library for the page, so in another room they still have the
 * items of the first one. Then the shelves are empty: a book must not stand there as a film can.
 */
export const onlyItems = (areInCans: boolean): Pick<RoomDescription, 'library' | 'crated'> => ({
  // All items of a library have the same kind, so the first item of each shelf is enough.
  library: (view) => ([...view.shelves, view.cart].some(({ books: [first] }) => first && first.book.isInCan !== areInCans) ? withoutItems(view) : view),
  crated: (books) => (books.every(({ book }) => book.isInCan === areInCans) ? books : books.filter(({ book }) => book.isInCan === areInCans)),
})
