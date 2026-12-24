import { tokens } from '../../design/design.ts'
import type { Room } from '../room.ts'
import type { BookOnTrap, Trap } from '../books/BookField.ts'
import { CRATE } from './crateLayout.ts'

/** A part of the floor, seen from above. */
export interface FloorPart {
  left: number
  right: number
  back: number
  front: number
}

/** The thickness of the boards of the floor. */
export const FLOOR_MM = 12
/** A book that leans to the right goes a little to the left while it falls. */
export const SHAFT = { depth: 900, lean: 48, side: 2 } as const
/** The bottom of the crate is a row of narrow boards. Each one has a hinge at its rear end. */
export const TRAP_BOARDS = 12
/** Between a board and the edge of the hole. */
const PLAY_MM = 0.6

/** The inner sides of the crate. The first hole has the full width, and the second one has the full depth between the posts. */
export function trapHoles({ crate }: Pick<Room, 'crate'>): FloorPart[] {
  const half = tokens['size.crate-width'] / 2 - CRATE.board
  const [back, front] = [CRATE.back + CRATE.board, CRATE.back + CRATE.depth - CRATE.board]
  return [
    { left: crate.x - half, right: crate.x + half, back: back + CRATE.post, front: front - CRATE.post },
    { left: crate.x - half + CRATE.post, right: crate.x + half - CRATE.post, back, front },
  ]
}

/** The boards of the trapdoor at rest. The posts of the crate stand on the floor beside the short ones. */
export function trapBoards(room: Pick<Room, 'crate'>): FloorPart[] {
  const [wide, deep] = trapHoles(room)
  if (!wide || !deep) return []
  const step = (wide.right - wide.left) / TRAP_BOARDS
  return Array.from({ length: TRAP_BOARDS }, (_, index) => {
    const [left, right] = [wide.left + index * step + PLAY_MM, wide.left + (index + 1) * step - PLAY_MM]
    const { back, front } = left < deep.left || right > deep.right ? wide : deep
    return { left, right, back: back + HINGE_MM, front: front - PLAY_MM }
  })
}

/** An open board hangs down behind its hinge, so it needs its own thickness there. */
const HINGE_MM = CRATE.board + PLAY_MM

/** The rest of a board of the floor around some holes. */
export function cutHoles(board: FloorPart, holes: readonly FloorPart[]): FloorPart[] {
  return holes.reduce((parts, hole) => parts.flatMap((part) => cutHole(part, hole)), [board])
}

function cutHole(part: FloorPart, hole: FloorPart): FloorPart[] {
  const [left, right] = [Math.max(part.left, hole.left), Math.min(part.right, hole.right)]
  const [back, front] = [Math.max(part.back, hole.back), Math.min(part.front, hole.front)]
  if (left >= right || back >= front) return [part]
  return [
    { ...part, right: left },
    { ...part, left: right },
    { left, right, back: part.back, front: back },
    { left, right, back: front, front: part.front },
  ].filter((each) => each.right - each.left > 0.1 && each.front - each.back > 0.1)
}

/** The first pull lowers the boards by this way. */
export const GAP_MM = 25
/** The weight of the books pulls a board down. A counterweight brings it back. In radians for each second. */
const SWING = 160
const RETURN = 7
const RISE_MM = 160
/** The largest angle. The board hangs straight down then. */
const HANGING = Math.PI / 2

interface TrapBoard {
  left: number
  right: number
  /** How far it is below its usual place. */
  depth: number
  angle: number
  speed: number
}

/**
 * The boards under the books. They go down level first, so each book sinks by the same way. Then each board turns on its hinge when a book on it
 * falls, and all of them come back when the last book is gone.
 */
export class Trapdoor implements Trap {
  readonly boards: readonly TrapBoard[]

  constructor(boards: readonly Pick<FloorPart, 'left' | 'right'>[]) {
    this.boards = boards.map(({ left, right }) => ({ left, right, depth: 0, angle: 0, speed: 0 }))
  }

  get isShut(): boolean {
    return this.boards.every(({ depth, angle }) => depth === 0 && angle === 0)
  }

  isOpen(left: number, right: number): boolean {
    return this.boards.every((board) => board.angle === HANGING || !isOver(board, left, right))
  }

  step(seconds: number, books: readonly BookOnTrap[], isGap: boolean): boolean {
    const hasFalling = books.some(({ isFalling }) => isFalling)
    const deepest = Math.max(0, ...books.map(({ depth }) => depth))
    let isMoving = false
    for (const board of this.boards) {
      const { depth, angle } = board
      const above = books.filter(({ left, right }) => isOver(board, left, right))
      if (above.some(({ isFalling }) => isFalling)) {
        board.speed += SWING * seconds
        board.angle = Math.min(HANGING, angle + board.speed * seconds)
      } else {
        board.speed = 0
        if (angle > 0 && !hasFalling) board.angle = Math.max(0, angle - RETURN * seconds)
      }
      // A book pushes its boards down. Without a book, a board follows the other ones, or it comes back.
      const pushed = above.length > 0 ? Math.max(...above.map((book) => book.depth)) : isGap ? deepest : 0
      if (board.angle === 0 || pushed > depth) board.depth = pushed >= depth ? pushed : Math.max(pushed, depth - RISE_MM * seconds)
      isMoving ||= board.depth !== depth || board.angle !== angle || (board.angle > 0 && !hasFalling)
    }
    return isMoving
  }
}

const isOver = (board: Pick<TrapBoard, 'left' | 'right'>, left: number, right: number) => board.left < right && left < board.right
