import { getCartRowId, type BookcaseView, type RowView } from 'art-library-client'
import type { Room } from './room.ts'

export const CART = getCartRowId()

/** A named shelf in the bookcase. A shelf fills one bay from `start` down. */
export interface Section {
  row: RowView
  bay: number
  /** The number of the first board in the bay, from 0 at the top. */
  start: number
}

export interface Shelving {
  sections: Section[]
  /** The first free board of each bay. */
  ends: number[]
  /** The number of the boards of the highest bay. At least the visible ones. */
  rows: number
}

/** The shelves go to the bays in turn, so a shelf with more boards never moves a shelf to another bay. */
export function planShelving(view: BookcaseView, room: Pick<Room, 'visibleRows'>): Shelving {
  const ends = Array.from({ length: view.shape.bays }, () => 0)
  const sections = view.shelves.map((row, index) => {
    const bay = index % ends.length
    const start = ends[bay] ?? 0
    ends[bay] = start + row.boards
    return { row, bay, start }
  })
  return { sections, ends, rows: Math.max(room.visibleRows, ...ends) }
}

export interface Hit {
  rowId: string
  board: number
  offsetMm: number
}

/**
 * The board at a point of the plane where the boards there stand, or `null` beside the furniture.
 *
 * @param cart the space of the wishlist, and the number of its board at a height
 * @param scroll the way of the boards of the bookcase
 */
export function locate(room: Room, plan: Shelving, cart: { boards: number; top: number; bottom: number; boardAt: (y: number) => number }, x: number, y: number, scroll: number): Hit | null {
  const slack = (room.cart.left - room.bookcase.right) * 0.35
  if (x > room.cart.left - slack && x < room.cart.right + slack && y < cart.top + slack && y > cart.bottom - slack * 2) {
    return { rowId: CART, board: Math.min(cart.boards - 1, Math.max(0, cart.boardAt(y))), offsetMm: x - room.cart.boardLeft }
  }
  const { opening } = room
  if (x < opening.left - slack || x > opening.right + slack || y > opening.top + slack || y < opening.bottom - slack) return null
  const inside = Math.max(0, Math.min(opening.top - opening.bottom - 1, opening.top - y)) + scroll
  const board = Math.floor(inside / room.row)
  const bay = room.bays.reduce((best, each, index) => {
    const middle = (each.left + each.right) / 2
    const known = room.bays[best]
    return known && Math.abs(middle - x) < Math.abs((known.left + known.right) / 2 - x) ? index : best
  }, 0)
  const section = plan.sections.find((each) => each.bay === bay && board >= each.start && board < each.start + each.row.boards)
  const left = room.bays[bay]?.left ?? 0
  return section ? { rowId: section.row.id, board: board - section.start, offsetMm: x - left } : null
}
