/** The place of a board in the room: the height of its upper side, and the depth of its front edge. */
export interface Ledge {
  y: number
  z: number
}

/**
 * The plan of a reading wheel: level trays hang between two large wheels and go up in front, over the top, and down behind. Everything here is
 * numbers in millimeters of the room.
 *
 * A turn counts trays: with 0, the tray 0 is the upper one in front, and with 1, the tray 1 is there. The trays have numbers without an end, and
 * the wheel carries the trays n, n + trays, and so on in the same place, one after the other.
 */
export interface WheelSize {
  /** The number of the trays on the wheel. Two of them stand in front at rest. */
  trays: number
  axle: Ledge
  /** From the axle to the pins that the trays hang on. */
  radius: number
  /** From the upper side of a board up to its pins. */
  hang: number
  board: { depth: number; thickness: number }
  /** The highest thing on a tray. */
  load: number
  /** The back and the ends of a tray over its board. */
  back: number
  /** The outer radius of the wood of the wheels, without the teeth. */
  rim: number
  /** The height of the upper end of the post with the scale. The rim of a large wheel hides everything above it from the middle of the room. */
  post: number
}

const BOARD = { depth: 200, thickness: 10 }
/**
 * 268 is the space for a book, as between two boards of the bookcase. The backs of the film trays hide the loads behind them from a high camera,
 * so they are 14 higher than the largest case, and the wheel is large enough for them.
 */
export const BOOK_WHEEL: WheelSize = { trays: 3, axle: { y: 391, z: 71 }, radius: 210, hang: 129, board: BOARD, load: 262, back: 268, rim: 216, post: 487 }
export const FILM_WHEEL: WheelSize = { trays: 4, axle: { y: 365, z: 71 }, radius: 218, hang: 98, board: BOARD, load: 200, back: 214, rim: 276, post: 213 }

/**
 * The board of the sign on the still axle. It goes from one wheel to the other and closes the gap between the two trays in front.
 * Its sides count from the left side of the stand.
 */
export const SIGN_MM = { height: 86, depth: 10, left: 28, right: 230 }

/**
 * Where the parts of a reading wheel are on X, from the left side of its stand. Each tray hangs on two pins, which go through the spokes or the rims of both wheels.
 * The wheels turn on a still axle, and the legs of the stand carry it outside of the wheels.
 */
export const ACROSS = {
  leg: 11,
  /** The left sides of the two wheels, and their width. */
  wheels: [13, 233],
  wheel: 12,
  /** The left side of the board of a tray, and the thickness of its ends. */
  board: 36,
  boardWidth: 186,
  end: 4,
  /** The back of a tray stands out over its ends by this much. It closes the gap between a tray and its wheel for a reader in front of them. */
  wing: 5,
  rightLeg: 247,
  /** The right side of the stand, without the crank. */
  width: 258,
} as const

/**
 * The end of a tray is as high as the back in its back half. Then it goes down in a curve to a low front, as at the desks on the wheel of Ramelli.
 * The front is a part of the height of the back, and the curve begins at a part of the way to the front.
 */
const END = { front: 0.3, from: 0.5 }

/** The height of an end over its board. @param share the way from the back to the front, from 0 to 1 */
export function endHeightAt({ back }: Pick<WheelSize, 'back'>, share: number): number {
  const way = Math.min(1, Math.max(0, (share - END.from) / (1 - END.from)))
  return back - back * (1 - END.front) * way * way
}

/** The trays that stand in front at rest. */
export const FRONT_TRAYS = 2
/** A far jump has at most so many full turns. */
const MOST_TURNS = 2
/** A wheel this near to a whole tray is at rest there. */
const AT_REST = 1e-6

/** The angle of a tray around the axle, in radians: 0 is in front, and it grows up over the top. */
export const angleOf = ({ trays }: Pick<WheelSize, 'trays'>, tray: number, turn: number) => ((0.5 - (tray - turn)) * 2 * Math.PI) / trays

/** The upper side and the front edge of the board of a tray. It hangs on its pins, so it is level in each place. */
export function trayAt(size: WheelSize, tray: number, turn: number): Ledge {
  const angle = angleOf(size, tray, turn)
  return { y: size.axle.y + size.radius * Math.sin(angle) - size.hang, z: size.axle.z + size.radius * Math.cos(angle) + size.board.depth / 2 }
}

/** The highest place that the back of a tray reaches in a turn. */
export const topOf = ({ axle, radius, hang, back }: WheelSize) => axle.y + radius - hang + back

/** The largest depth that a tray reaches in a turn. */
export const reachOf = ({ axle, radius, board }: WheelSize) => axle.z + radius + board.depth / 2

export const isWhole = (turn: number) => Math.abs(turn - Math.round(turn)) < AT_REST

/**
 * The trays with a load that the room draws: the first one and the last one. At rest, only the trays in front have one, because nobody sees the
 * others. So each other tray can get its next load at this moment.
 */
export function loadedAt({ trays }: Pick<WheelSize, 'trays'>, turn: number): [first: number, last: number] {
  if (isWhole(turn)) return [Math.round(turn), Math.round(turn) + FRONT_TRAYS - 1]
  return [Math.floor(turn), Math.floor(turn) + trays - 1]
}

/** The next turn that the room draws. A wheel that passes a whole tray stops there for this one frame, because only there a load can change. */
export function nextTurn(from: number, to: number): number {
  const passed = to > from ? Math.floor(from + AT_REST) + 1 : Math.ceil(from - AT_REST) - 1
  return (to - passed) * (to - from) > 0 ? passed : to
}

/**
 * Which board of the pile lies on which tray. A step to the next board is a step of the wheel. A far jump has at most two full turns: the trays
 * that leave have the boards of the start, the ones that arrive have the boards of the goal, and the ones between them have boards of the way.
 */
export class WheelWay {
  readonly trays: number
  /** The trays before this one have no load, because the things leave the room. */
  emptyBelow = -Infinity
  /** The boards of the trays from `first` on, or `null` for an empty tray. Before and after them, the boards go on one by one. */
  private boards: (number | null)[] = [0]
  private first = 0
  /** The pointer goes the whole way, so it has a mark for each tray. */
  private marks: number[] = [0]

  constructor({ trays }: Pick<WheelSize, 'trays'>) {
    this.trays = trays
  }

  /** The board on a tray, also one before the start or after the end of the pile. */
  boardOn(tray: number): number | null {
    return this.at(this.boards, tray)
  }

  /** The tray with a board at this turn, or `null` when the wheel doesn't carry it now. */
  trayOf(board: number, turn: number): number | null {
    const [first, last] = loadedAt(this, turn)
    for (let tray = first; tray <= last; tray++) if (this.boardOn(tray) === board) return tray
    return null
  }

  /** The place of the pointer: the number of the upper board in front, also between two trays. */
  positionAt(turn: number): number {
    const tray = Math.floor(turn)
    const [from, to] = [this.at(this.marks, tray), this.at(this.marks, tray + 1)] as [number, number]
    return from + (to - from) * (turn - tray)
  }

  /** The turn that brings a board to the upper place in front, from the turn of now. */
  aim(board: number, turn: number): number {
    const most = MOST_TURNS * this.trays
    const [near, far] = [Math.ceil(turn - most), Math.floor(turn + most)]
    const known = Array.from({ length: far - near + 1 }, (_, index) => near + index).filter((tray) => [0, 1].every((step) => this.boardOn(tray + step) === board + step))
    const nearest = known.sort((a, b) => Math.abs(a - turn) - Math.abs(b - turn))[0]
    if (nearest !== undefined) return nearest
    return this.jump(board, turn, board >= this.positionAt(turn) ? 1 : -1)
  }

  private jump(board: number, turn: number, direction: 1 | -1): number {
    const [first, last] = loadedAt(this, turn)
    const goal = direction > 0 ? Math.floor(turn) + MOST_TURNS * this.trays : Math.ceil(turn) - MOST_TURNS * this.trays
    // The trays with a load that somebody can see keep it.
    const end = direction > 0 ? last : first
    const start = this.boardOn(end) ?? this.at(this.marks, end)
    const kept = Array.from({ length: last - first + 1 }, (_, index) => this.boardOn(first + index))
    const from = this.positionAt(turn)
    // The front trays of the goal, and the one after them.
    const arriving = direction > 0 ? board : board + FRONT_TRAYS - 1
    const count = Math.abs(goal - end) + (direction > 0 ? 0 : -(FRONT_TRAYS - 1))
    const between = Array.from({ length: count - 1 }, (_, index) => {
      // The last ones before the goal are its neighbors.
      const left = count - 1 - index
      const near = arriving - direction * left
      const share = Math.round(start + ((arriving - start) * (index + 1)) / count)
      const isRoom = (arriving - start) * direction > count
      return isRoom ? (left < this.trays ? near : share) : null
    })
    const next = [...between, ...Array.from({ length: FRONT_TRAYS }, (_, index) => arriving + direction * index)]
    const size = last - first + 1 + next.length
    this.first = direction > 0 ? first : last - size + 1
    this.boards = direction > 0 ? [...kept, ...next] : [...next.reverse(), ...kept]
    this.marks = Array.from({ length: size }, (_, index) => {
      const tray = this.first + index
      return from + ((board - from) * (tray - turn)) / (goal - turn)
    })
    return goal
  }

  /** The wheel begins with this board at the upper place in front, and its turn has the same number. */
  start(board: number) {
    this.first = board
    this.boards = [board]
    this.marks = [board]
  }

  /** The wheel is at rest, so only the boards in front matter, and the pile goes on from them in both directions. */
  settle(turn: number) {
    const board = this.boardOn(Math.round(turn))
    this.first = Math.round(turn)
    this.boards = [board ?? 0]
    this.marks = [board ?? 0]
  }

  /** The turns between which the wheel has something to show: the first board and the last one are at the upper place in front there. */
  limitsFor(lastBoard: number): [low: number, high: number] {
    const [start, end] = [this.boards.findIndex((board) => board !== null), this.boards.findLastIndex((board) => board !== null)]
    return [this.first + start - (this.boards[start] ?? 0), this.first + end + lastBoard - (this.boards[end] ?? 0)]
  }

  /** The value of a tray. Outside of the list, the numbers go on one by one from its first and its last board. */
  private at<Value extends number | null>(list: readonly Value[], tray: number): Value | number {
    const index = tray - this.first
    if (index >= 0 && index < list.length) return list[index] as Value
    const from = index < 0 ? list.findIndex((value) => value !== null) : list.findLastIndex((value) => value !== null)
    return (list[from] ?? 0) + index - from
  }
}
