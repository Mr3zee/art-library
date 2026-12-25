import type { BookView } from 'art-library-client'
import type { ItemBox, ItemKind, ItemSize, Position, PositionOfKind } from './itemKind.ts'
import type { Pose } from './pose.ts'
import type { Sides } from './rowSpace.ts'

const RADIANS = Math.PI / 180
const QUARTER = Math.PI / 2
/** Halfway between two positions. */
const EIGHTH = Math.PI / 4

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

export const positionOf = ({ position = 'standing' }: Pick<Unit, 'position'>): Position => position

/** The height of the items below this one. */
export const belowOf = ({ stack }: Pick<Unit, 'stack'>): number => stack?.below ?? 0

export function rulesOf(kind: ItemKind, position: Position): PositionOfKind {
  const rules = kind.positions[position]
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

/** The position that a pose is nearest to. An item in the air keeps the one of its row until it turns. */
export function positionIn({ lean, yaw }: Pick<Pose, 'lean' | 'yaw'>): Position {
  return lean > EIGHTH ? 'lying' : yaw < -EIGHTH ? 'face-out' : 'standing'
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
  const rules = rulesOf(kind, position)
  const size = kind.sizeOf(unit.book)
  return { width: rules.widthOf(size), height: rules.rise + (position === 'lying' ? belowOf(unit) + size.thickness : size.height) }
}

/** Why an item can't have a position. The room then puts it back, and a label shows the missing millimeters. */
export interface Refusal {
  because: 'position' | 'width' | 'height' | 'count'
  /** 0 when more space doesn't help. */
  missingMm: number
}

export interface Wish {
  book: BookView
  position: Position
  /** The item goes on this stack. Without it, it takes its own space on the board. */
  stackId?: string
}

/**
 * Whether a part of a board has space for an item in a position. The other items can slide, so only the sum of the widths counts. An item that
 * is on this board already doesn't count two times.
 *
 * @param row the items on this part of the board
 * @param space the height between two boards
 * @returns `null` when the item fits
 */
export function refusalOf(kind: ItemKind, row: readonly Unit[], { left, right }: Sides, space: number, { book, position, stackId }: Wish): Refusal | null {
  const rules = kind.positions[position]
  if (!rules || (position === 'lying' && !kind.stack)) return { because: 'position', missingMm: 0 }
  const size = kind.sizeOf(book)
  const others = row.filter((each) => each.book.itemId !== book.itemId)
  const stack = stackId === undefined ? [] : others.filter((each) => each.stack?.id === stackId)
  if (kind.stack && stack.length >= kind.stack.most) return { because: 'count', missingMm: 0 }
  // The items above the new one go up while it comes in.
  const air = stack.length > 0 ? (kind.stack?.air ?? 0) : rules.lift
  const height = rules.rise + (position === 'lying' ? stack.reduce((sum, each) => sum + kind.sizeOf(each.book).thickness, size.thickness) : size.height) + air
  if (height > space) return { because: 'height', missingMm: Math.ceil(height - space) }
  if (stack.length > 0) return null
  const seen = new Set<string>()
  const used = others.reduce((sum, each) => {
    if (each.stack && seen.size === seen.add(each.stack.id).size) return sum
    return sum + rulesOf(kind, positionOf(each)).widthOf(kind.sizeOf(each.book))
  }, 0)
  const missing = used + rules.widthOf(size) - (right - left)
  return missing > 0 ? { because: 'width', missingMm: Math.ceil(missing) } : null
}

/** One box for an item without round sides. */
export const wholeBox = ({ thickness, height, depth }: ItemSize): readonly ItemBox[] => [[[0, 0, -depth], [thickness, height, 0]]]
