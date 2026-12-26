import type { BookView, PlacedBookView } from 'art-library-client'
import type { ItemBox, ItemKind, ItemSize, Position, PositionOfKind } from './itemKind.ts'
import type { Pose } from './pose.ts'

const RADIANS = Math.PI / 180
const QUARTER = Math.PI / 2

/** An item on a board, as the layout gives it. */
export interface Unit {
  book: BookView
  /** The left edge of the space that the item takes. */
  x: number
  /** Without it, the item stands. */
  position?: Position
  /** The stack of a lying item, and the height of the items below it. */
  stack?: { id: string; below: number }
}

const POSITIONS = new Map<string, Position>([['STANDING', 'standing'], ['LYING', 'lying'], ['FACE_OUT', 'face-out']])

/** The position of an item in the layout of the client. */
export function placedPosition({ position }: Pick<PlacedBookView, 'position'>): Position {
  const own = POSITIONS.get(position)
  if (!own) throw new Error(`The room doesn't know the position "${position}".`)
  return own
}

/** How the layout of the client puts an item on its board. */
export function unitOf(placed: PlacedBookView): Omit<Unit, 'x'> {
  const { book, stackId, belowMm } = placed
  return { book, position: placedPosition(placed), ...(stackId != null && { stack: { id: stackId, below: belowMm } }) }
}

export const positionOf = ({ position = 'standing' }: Pick<Unit, 'position'>): Position => position

/** The height of the items below this one. */
export const belowOf = ({ stack }: Pick<Unit, 'stack'>): number => stack?.below ?? 0

export function rulesOf(kind: ItemKind, position: Position, size: ItemSize): PositionOfKind {
  const rules = kind.positionsOf(size)[position]
  if (!rules) throw new Error(`The kind "${kind.name}" has no position "${position}".`)
  return rules
}

/**
 * An item that leans to the left stands on its left corner, and one that leans to the right stands on its right corner.
 * The place of an item is its left corner, so it moves up in the second case. Otherwise the item sinks into the board.
 */
export function standing(lean: number, thickness: number): { x: number; y: number } {
  return lean >= 0 ? { x: 0, y: 0 } : { x: thickness * (1 - Math.cos(lean)), y: -thickness * Math.sin(lean) }
}

/** What moves an item at its place on a board. */
export interface AtPlace {
  /** The left edge of its space, and the height of its lowest point. */
  x: number
  y: number
  /** The depth of the side that looks to the reader. */
  front: number
  lean: number
  tip: number
}

/** Writes the pose of an item on a board. */
export function poseAt(pose: Pose, position: Position, rules: PositionOfKind, size: ItemSize, { x, y, front, lean, tip }: AtPlace): Pose {
  pose.size = 1
  if (position === 'standing') {
    const foot = standing(lean, size.thickness)
    pose.x = x + foot.x
    pose.y = y + foot.y
    pose.z = front
    pose.tip = tip
    pose.lean = lean
    pose.yaw = 0
    return pose
  }
  pose.tip = 0
  if (position === 'lying') {
    // The back is below, and the foot is on the right.
    pose.x = x + size.height
    pose.y = y
    pose.z = front
    pose.lean = QUARTER
    pose.yaw = 0
    return pose
  }
  pose.x = x + (rules.widthOf(size) - size.depth) / 2
  pose.y = y
  pose.z = front - size.thickness
  pose.lean = rules.back * RADIANS
  pose.yaw = -QUARTER
  return pose
}

/** The part of the front that an item covers: the box around it, seen by the reader. */
export function frontOf({ x, y, lean, yaw }: Pick<Pose, 'x' | 'y' | 'lean' | 'yaw'>, { thickness, height, depth }: ItemSize) {
  const [sine, cosine] = [Math.sin(lean), Math.cos(lean)]
  const turn = Math.cos(yaw)
  const [low, high] = [Math.min(0, thickness * cosine) - Math.max(0, height * sine), Math.max(0, thickness * cosine) + Math.max(0, -height * sine)]
  return {
    left: x + low * turn,
    right: x + high * turn + depth * Math.max(0, Math.sin(-yaw)),
    bottom: y + Math.min(0, thickness * sine),
    top: y + height * cosine + Math.max(0, thickness * sine),
  }
}

/** The space that an item takes on its board at rest: its width, and its height over the board. */
export function spaceOf(kind: ItemKind, unit: Omit<Unit, 'x'>): { width: number; height: number } {
  const position = positionOf(unit)
  const size = kind.sizeOf(unit.book)
  const rules = rulesOf(kind, position, size)
  return { width: rules.widthOf(size), height: rules.rise + (position === 'lying' ? belowOf(unit) + size.thickness : size.height) }
}

/** One box for an item without round sides. */
export const wholeBox = ({ thickness, height, depth }: ItemSize): readonly ItemBox[] => [[[0, 0, -depth], [thickness, height, 0]]]
