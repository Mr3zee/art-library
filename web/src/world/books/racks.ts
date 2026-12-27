import { tokens } from '../../design/design.ts'

/** The place of a board in the room: the height of its upper side, and the depth of its front edge. */
export interface Ledge {
  y: number
  z: number
}

/** The first one and the last one of some boards. */
export type Range = [first: number, last: number]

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
  ledgeAt: (board: number, position: number) => Ledge
  /** The number of the board nearest to a place in the room. */
  boardAt: (place: Ledge, position: number) => number
  /** The boards with things that the room draws: the visible ones, and one more at each end. */
  nearAt: (position: number) => Range
  /** The boards with a visible part. */
  viewAt: (position: number) => Range
}

/** Boards one above the other. They move up and down behind an opening. */
export class ShelfRack implements Rack {
  readonly rows: number
  readonly opening: Opening
  readonly reach: Reach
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

  nearAt(position: number): Range {
    const first = Math.floor(position / this.row + 0.001) - 1
    return [Math.max(0, first), Math.ceil(position / this.row + this.rows - 0.001)]
  }

  viewAt(position: number): Range {
    const first = position / this.row
    return [Math.floor(first - 0.99) + 1, Math.ceil(first + this.rows - 0.01) - 1]
  }
}
