import { tokens } from '../../design/design.ts'
import { FRONT_TRAYS, isWhole, loadedAt, reachOf, trayAt, type Ledge, type WheelSize, type WheelWay } from '../objects/wheelPlan.ts'

/** The numbers of some boards, from the first one to the last one. In a far jump of a reading wheel, they aren't neighbors. */
export type BoardList = readonly number[]

const listFrom = (first: number, last: number): BoardList => Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index)

/** The space where the boards of one piece of furniture are visible. Its edges cut everything else. */
export interface Opening {
  top: number
  bottom: number
}

/** The part of the room that a piece of furniture needs in front of the plane of the bookcase, also while its boards move. */
export interface Reach {
  left: number
  right: number
  front: number
}

/**
 * How the boards of one piece of furniture stand and move. Everything else asks here for the place of a board. A position is the way of the
 * boards in millimeters: with `board * row`, this board is the first one that the reader sees.
 */
export interface Rack {
  /** The number of the boards that the reader sees at rest. */
  readonly rows: number
  readonly opening: Opening
  readonly reach: Reach
  /** The front edge of the boards that the reader sees at rest. */
  readonly depth: number
  ledgeAt: (board: number, position: number) => Ledge
  /** The number of the board nearest to a place in the room. */
  boardAt: (place: Ledge, position: number) => number
  /** The boards with things that the room draws: the visible ones, and one more at each end. */
  nearAt: (position: number) => BoardList
  /** The boards with a visible part. */
  viewAt: (position: number) => BoardList
  /** The reader sees the whole space of a board from `low` to `high`, and it is where it stands at rest. The heights count from the floor of the room. */
  showsWhole: (board: number, position: number, low: number, high: number) => boolean
  /** The boards that a motion from this rest can bring next, on both sides. */
  nextTo: (board: number) => BoardList
}

/** Boards one above the other. They move up and down behind an opening. */
export class ShelfRack implements Rack {
  readonly rows: number
  readonly opening: Opening
  readonly reach: Reach
  readonly depth = 0
  private readonly row: number

  /**
   * @param row the height of a board with its items
   * @param reach a piece of furniture on the plane of the bookcase needs no space in front of it
   */
  constructor(row: number, opening: Opening, reach: Reach = { left: 0, right: 0, front: 0 }) {
    this.row = row
    this.opening = opening
    this.reach = reach
    this.rows = Math.round((opening.top - opening.bottom) / row)
  }

  ledgeAt(board: number, position: number): Ledge {
    return { y: this.opening.top - (board + 1) * this.row + tokens['size.plank'] + position, z: 0 }
  }

  boardAt({ y }: Ledge, position: number): number {
    return Math.round((this.ledgeAt(0, position).y - y) / this.row)
  }

  nearAt(position: number): BoardList {
    const first = Math.floor(position / this.row + 0.001) - 1
    return listFrom(Math.max(0, first), Math.ceil(position / this.row + this.rows - 0.001))
  }

  viewAt(position: number): BoardList {
    const first = position / this.row
    return listFrom(Math.floor(first - 0.99) + 1, Math.ceil(first + this.rows - 0.01) - 1)
  }

  showsWhole(_board: number, _position: number, low: number, high: number): boolean {
    return low > this.opening.bottom - 1 && high < this.opening.top + 1
  }

  nextTo(board: number): BoardList {
    return [board - 1, board + this.rows].filter((each) => each >= 0)
  }
}

/** A wheel cuts nothing, so the edges of its opening are far outside of the room. The shader of the things gets these numbers. */
const NO_EDGES: Opening = { top: 1e5, bottom: -1e5 }

/** The trays of a reading wheel. Here a position is the turn of the wheel: `turn * row`. The way of the wheel knows which board lies on which tray. */
export class WheelRack implements Rack {
  readonly rows = FRONT_TRAYS
  readonly opening = NO_EDGES
  readonly reach: Reach
  readonly depth: number
  private readonly row: number
  private readonly size: WheelSize
  private readonly way: WheelWay

  /** @param sides the part of the room between the outer sides of the stand and its crank */
  constructor(row: number, size: WheelSize, way: WheelWay, sides: { left: number; right: number }) {
    this.row = row
    this.size = size
    this.way = way
    this.reach = { left: sides.left, right: sides.right, front: reachOf(size) }
    this.depth = trayAt(size, 0, 0).z
  }

  ledgeAt(board: number, position: number): Ledge {
    const turn = position / this.row
    return trayAt(this.size, this.way.trayOf(board, turn) ?? this.placeBehind(board, turn), turn)
  }

  /** A board that isn't on the wheel now comes from behind the front trays, from below or over the top. */
  private placeBehind(board: number, turn: number): number {
    return board < this.way.positionAt(turn) ? Math.floor(turn) - 1 : Math.floor(turn) + FRONT_TRAYS
  }

  boardAt({ y, z }: Ledge, position: number): number {
    const turn = position / this.row
    const [first, last] = loadedAt(this.size, turn)
    let [nearest, best] = [first, Infinity]
    for (let tray = first; tray <= last; tray++) {
      const ledge = trayAt(this.size, tray, turn)
      const way = Math.hypot(ledge.y - y, ledge.z - z)
      if (this.way.boardOn(tray) === null || way >= best) continue
      best = way
      nearest = tray
    }
    return this.way.boardOn(nearest) ?? 0
  }

  nearAt(position: number): BoardList {
    const [first, last] = loadedAt(this.size, position / this.row)
    const boards = listFrom(first, last).map((tray) => (tray < this.way.emptyBelow ? null : this.way.boardOn(tray)))
    return boards.filter((board) => board !== null && board >= 0).sort((a, b) => (a ?? 0) - (b ?? 0)) as number[]
  }

  /** Nobody sees a tray behind the front ones at rest. While the wheel turns, a part of each tray can be visible. */
  viewAt(position: number): BoardList {
    return this.nearAt(position)
  }

  /** A thing goes only to a tray in front, and only while the wheel stands still at a whole tray. */
  showsWhole(board: number, position: number): boolean {
    return isWhole(position / this.row) && this.viewAt(position).includes(board)
  }

  nextTo(board: number): BoardList {
    return [board - 1, board + FRONT_TRAYS].filter((each) => each >= 0)
  }
}
