import { getCartRowId, type BookcaseView, type PlacedBookView, type RowView } from 'art-library-client'
import type { Tokens } from '../design/schema.ts'
import { MAX_CART_BOARDS, type Geometry } from './geometry.ts'

export const CART = getCartRowId()

/** A named shelf in the bookcase. A shelf fills one bay from `start` down. */
export interface Section {
  row: RowView
  bay: number
  /** The number of the first board in the bay, from 0 at the top. */
  start: number
}

/** The shelves go to the bays in turn, so a shelf with more boards never moves a shelf to another bay. */
export function placeSections(shelves: RowView[], bays: number): { sections: Section[]; ends: number[] } {
  const ends = Array.from({ length: bays }, () => 0)
  const sections = shelves.map((row, index) => {
    const bay = index % bays
    const start = ends[bay] ?? 0
    ends[bay] = start + row.boards
    return { row, bay, start }
  })
  return { sections, ends }
}

/**
 * A point in the scrolled content of the bookcase or the cart: the left end of the foot of a book. It
 * stays valid when the content scrolls or when the book moves to another row.
 */
export interface Spot {
  area: 'bookcase' | 'cart'
  x: number
  y: number
}

export interface Scene {
  geometry: Geometry
  tokens: Tokens
  sections: Section[]
  view: BookcaseView
}

export function findSpot(scene: Scene, itemId: string): (Spot & { placed: PlacedBookView; row: RowView }) | null {
  const { geometry, sections, view, tokens } = scene
  const plank = tokens['size.plank'] * geometry.mm
  for (const { row, bay, start } of sections) {
    const placed = row.books.find((each) => each.book.itemId === itemId)
    if (placed) {
      return {
        area: 'bookcase',
        x: geometry.bayLeft(bay) + placed.offsetMm * geometry.mm,
        y: (start + placed.board + 1) * geometry.rowHeight - plank,
        placed,
        row,
      }
    }
  }
  const placed = view.cart.books.find((each) => each.book.itemId === itemId)
  if (!placed) return null
  return {
    area: 'cart',
    x: placed.offsetMm * geometry.mm,
    y: (placed.board + 1) * geometry.rowHeight - plank,
    placed,
    row: view.cart,
  }
}

/** The top of the boards of the cart on the screen. */
export function cartBoardsTop(geometry: Geometry, boards: number, tokens: Tokens): number {
  const visible = Math.min(MAX_CART_BOARDS, boards)
  return geometry.cart.bottom - cartUndercarriage(boards, tokens) * geometry.mm - visible * geometry.rowHeight
}

/** The height of the casters and of the low deck, in millimeters. A cart with two boards has no low deck. */
export function cartUndercarriage(boards: number, tokens: Tokens): number {
  return tokens['size.caster'] + (boards > 1 ? 0 : LOW_DECK_MM)
}

export const LOW_DECK_MM = 78

export interface Scrolls {
  bookcase: number
  cart: number
}

export function toScreen(scene: Scene, spot: Spot, scrolls: Scrolls): { x: number; y: number } {
  const { geometry, view, tokens } = scene
  if (spot.area === 'cart') {
    return {
      x: geometry.cart.boardLeft + spot.x,
      y: cartBoardsTop(geometry, view.cart.boards, tokens) + spot.y - scrolls.cart,
    }
  }
  return { x: geometry.opening.left + spot.x, y: geometry.opening.top + spot.y - scrolls.bookcase }
}

export interface Hit {
  rowId: string
  board: number
  offsetMm: number
}

/** Returns the board under a point of the screen. */
export function locate(scene: Scene, x: number, y: number, scrolls: Scrolls): Hit | null {
  const { geometry, view, sections, tokens } = scene
  const { cart, opening, mm } = geometry
  const slack = tokens['size.aisle'] * mm * 0.4
  const cartTop = cartBoardsTop(geometry, view.cart.boards, tokens)
  if (x > cart.left - slack && x < cart.left + cart.width + slack && y > cartTop - slack && y < cart.bottom) {
    const board = Math.floor((y - cartTop + scrolls.cart) / geometry.rowHeight)
    return {
      rowId: CART,
      board: Math.min(view.cart.boards - 1, Math.max(0, board)),
      offsetMm: (x - cart.boardLeft) / mm,
    }
  }
  if (x < opening.left - slack || x > opening.left + opening.width + slack) return null
  if (y < opening.top - slack || y > opening.top + opening.height + slack) return null
  const stile = tokens['size.stile'] * mm
  const bay = clamp(Math.floor((x - opening.left - stile / 2) / (geometry.bayWidth + stile)), geometry.bays - 1)
  const inside = clamp(y - opening.top, opening.height - 1) + scrolls.bookcase
  const board = Math.floor(inside / geometry.rowHeight)
  const section = sections.find((each) => each.bay === bay && board >= each.start && board < each.start + each.row.boards)
  if (!section) return null
  return {
    rowId: section.row.id,
    board: board - section.start,
    offsetMm: (x - opening.left - geometry.bayLeft(bay)) / mm,
  }
}

function clamp(value: number, max: number) {
  return Math.min(max, Math.max(0, value))
}
