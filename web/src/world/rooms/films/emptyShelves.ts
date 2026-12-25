import type { BookcaseView, RowView } from 'art-library-client'

/** The same object with other values for some of its members. The views of the client have their members on the prototype, so a copy would lose them. */
const change = <T extends object>(view: T, values: Partial<T>): T => Object.create(view, Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value, enumerable: true }]))) as T

const empty = (row: RowView): RowView => change(row, { books: [], boards: 1 })

/** The shelves of the reader with their names, one board for each of them, and nothing on the boards. */
export const withoutItems = (view: BookcaseView): BookcaseView => change(view, { shelves: view.shelves.map(empty), cart: empty(view.cart) })
