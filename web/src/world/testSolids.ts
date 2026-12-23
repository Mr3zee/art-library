import { Matrix4 } from 'three'
import { tokens } from '../design/design.ts'
import type { Engine } from './Engine.ts'
import { boxFrom, depthOfOverlap, type Box3D } from './testBoxes.ts'

/** The moldings of the furniture are this much in front of its boards. */
const MOLDING = 7
/** The front of an open drawer, from the bookcase. */
const DRAWER_FRONT = { from: 73, to: 86 }
/** A place where two things touch isn't a problem, and the springs of the neighbors have a rest. */
const CONTACT = 1

interface Solid {
  name: string
  box: Box3D
}

/**
 * The solid things that some moving books are inside of, in this frame: boards, uprights, the front of the furniture, the edge
 * of a drawer, the books that stand on the boards, and each other.
 */
export function findCrossings(engine: Engine, itemIds: ReadonlySet<string>, drawer: number): string[] {
  const books = engine.field.visible.map(({ place, matrix, size, mode, isAway }) => ({ itemId: place.book.itemId, name: place.book.title.slice(0, 24), isStanding: mode === 'shelf' && !isAway, box: boxFrom(matrix, size) }))
  const moving = books.filter(({ itemId, isStanding }) => itemIds.has(itemId) && !isStanding)
  if (moving.length === 0) return []
  const solids: Solid[] = [...furnitureOf(engine), ...books.filter(({ itemId, isStanding }) => isStanding && !itemIds.has(itemId)), ...books.filter(({ itemId, isStanding }) => isStanding && itemIds.has(itemId))]
  const problems: string[] = []
  const check = (first: Solid, second: Solid) => {
    const depth = depthOfOverlap(first.box, second.box)
    if (depth > CONTACT) problems.push(`${first.name} is ${depth.toFixed(1)} mm inside of ${second.name}`)
  }
  const { x, width, top } = engine.objects.drawers.spaceOf(drawer)
  moving.forEach((book, index) => {
    for (const solid of solids) check(book, solid)
    for (const other of moving.slice(index + 1)) check(book, other)
    // The part of the book in the drawer is between its sides, and behind its front.
    const inside = book.box.corners.filter((corner) => corner.y < top - CONTACT && Math.abs(corner.x - x) < width && corner.z < DRAWER_FRONT.to)
    if (inside.some((corner) => Math.abs(corner.x - x) > width / 2 + CONTACT || corner.z > DRAWER_FRONT.from + CONTACT)) problems.push(`${book.name} goes through the edge of the drawer`)
  })
  return problems
}

function furnitureOf({ room, cart, travels }: Engine): Solid[] {
  const depth = tokens['size.board-depth']
  const { opening, bookcase, bays, row, plank } = room
  const solid = (name: string, left: number, right: number, bottom: number, top: number, front = 0): Solid => ({
    name,
    box: boxFrom(new Matrix4().makeTranslation(left, bottom, front).elements, [right - left, top - bottom, depth + front]),
  })
  const boards = (name: string, spans: readonly { left: number; right: number }[], bottom: number, top: number, position: number) => {
    const first = Math.floor(position / row)
    return Array.from({ length: Math.ceil((top - bottom) / row) + 1 }, (_, index) => top - (first + index + 1) * row + position).flatMap((under) => {
      const [low, high] = [Math.max(bottom, under), Math.min(top, under + plank)]
      return high > low ? spans.map(({ left, right }) => solid(name, left, right, low, high)) : []
    })
  }
  const uprights = [...bays.map(({ left }, index) => ({ left: bays[index - 1]?.right ?? bookcase.left, right: left })), { left: bays.at(-1)?.right ?? bookcase.right, right: bookcase.right }]
  const shelf = { left: room.cart.boardLeft, right: room.cart.boardLeft + room.cart.boardWidth }
  return [
    ...boards('a board', bays, opening.bottom, opening.top, travels.bookcase.position),
    ...uprights.map(({ left, right }) => solid('an upright', left, right, opening.bottom, opening.top)),
    solid('the base', bookcase.left, bookcase.right, bookcase.bottom, opening.bottom, MOLDING),
    solid('the cornice', bookcase.left, bookcase.right, opening.top, bookcase.top, MOLDING),
    ...boards('a board of the cart', [shelf], cart.bottom, cart.top, travels.cart.position),
    solid('a post of the cart', room.cart.left, shelf.left, cart.bottom, cart.top),
    solid('a post of the cart', shelf.right, room.cart.right, cart.bottom, cart.top),
  ]
}
