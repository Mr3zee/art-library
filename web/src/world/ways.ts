import type { Room } from './room.ts'

/** The side of a room, as the reader sees it. */
export type Side = 'left' | 'right'

export const SIDES: readonly Side[] = ['left', 'right']

/** The IDs of the rooms beside a room. `null`: the wall goes on, and no way leads there. */
export type Ways = Readonly<Record<Side, string | null>>

export const NO_WAYS: Ways = { left: null, right: null }

/** The wall beside a room with one thing in front of it, and the column at its end. Each room owns the half of the column on its side. */
export const EXTENSION_MM = 456
export const COLUMN_MM = 118

export const oppositeOf = (side: Side): Side => (side === 'left' ? 'right' : 'left')

/** @param row the IDs of the rooms from the left to the right */
export function waysOf(row: readonly string[], id: string): Ways {
  const index = row.indexOf(id)
  return index < 0 ? NO_WAYS : { left: row[index - 1] ?? null, right: row[index + 1] ?? null }
}

export const hasSameWays = (one: Ways, other: Ways) => SIDES.every((side) => one[side] === other[side])

/** The same room with a wall that ends in the middle of the column on each side with a way. */
export function withWays(room: Room, { left, right }: Ways): Room {
  const beside = EXTENSION_MM + COLUMN_MM / 2
  const { ends } = room
  return { ...room, ends: { left: left === null ? ends.left : -beside, right: right === null ? ends.right : room.width + beside } }
}

/** The middle of the extension. */
export const middleOf = (room: Room, side: Side) => (side === 'left' ? -EXTENSION_MM / 2 : room.width + EXTENSION_MM / 2)

/** From the origin of a room to the origin of the next one on this side. */
export const stepTo = (room: Pick<Room, 'width'>, next: Pick<Room, 'width'>, side: Side) => (side === 'right' ? room.width : -next.width) + (side === 'right' ? 1 : -1) * (2 * EXTENSION_MM + COLUMN_MM)

/** What the camera sees of the plane z = 0: the middle and the height, in millimeters. */
export interface View {
  x: number
  y: number
  height: number
}

/** There are 1,434 mm between two cabinets. A little is free for a cornice. */
const BETWEEN_MM = 1410
/** The back of a cabinet is this far behind its front. The camera sees the side of a cabinet before its front. */
const CABINET_DEPTH_MM = 262
/** The part of a way in which the camera comes nearer, and the same part at the end. */
const NEARING = 0.38
/** The signs on the column stay in the view of a low and wide window. */
const LEAST_Y = 330

const smooth = (value: number) => {
  const part = Math.min(1, Math.max(0, value))
  return part * part * (3 - 2 * part)
}

/**
 * The view on the way from one room to the next. A wide window comes nearer in the middle, so it never shows two cabinets at the same time.
 *
 * @param time from 0 to 1. The camera starts and stops softly.
 * @param aspect the width of the window divided by its height
 * @param lens the height of the view divided by twice the distance of the camera
 */
export function viewOnWay(time: number, from: View, to: View, aspect: number, lens: number): View {
  const share = time * time * time * (time * (6 * time - 15) + 10)
  const mix = (one: number, other: number) => one + (other - one) * share
  const [height, y] = [mix(from.height, to.height), mix(from.y, to.y)]
  const nearest = Math.min(height, BETWEEN_MM / aspect - 2 * CABINET_DEPTH_MM * lens)
  const near = smooth(share / NEARING) * smooth((1 - share) / NEARING)
  const next = height + (nearest - height) * near
  // The floor stays at the lower edge while there is space for the signs.
  const low = y - height / 2 + next / 2
  return { x: mix(from.x, to.x), y: next < height ? Math.max(low, Math.min(y, LEAST_Y) * near + low * (1 - near)) : y, height: next }
}
