import type { Tokens } from '../../design/schema.ts'
import type { Room } from '../room.ts'
import { trayAt } from './wheelPlan.ts'

export const DRAWER_GAP = 4

export interface DrawerPlace {
  x: number
  y: number
  width: number
  height: number
}

/** The drawers of the card catalog in the base of the bookcase. */
export function drawersOf(room: Pick<Room, 'bays' | 'bayWidth' | 'floor'>, tokens: Tokens): DrawerPlace[] {
  const y = room.floor + 15
  const height = tokens['size.base'] - 15 - 10
  const count = Math.max(2, Math.round(room.bayWidth / 110))
  const width = (room.bayWidth - DRAWER_GAP * (count - 1)) / count
  return room.bays.flatMap(({ left }) => Array.from({ length: count }, (_, index) => ({ x: left + index * (width + DRAWER_GAP), y, width, height })))
}

/** From the back of a drawer to the plane of its front. */
export const DRAWER_DEPTH = 130
/** The space for the new index cards and their guide, in front of the old ones. */
export const NEW_CARDS_MM = 14
/** The free space between the first index card of a drawer and its front, where a hand takes the cards out. */
export const DRAWER_FREE_MM = 42

export interface CartPlan {
  /** The visible boards. */
  rows: number
  boards: number
  /** The top and the bottom of the space where the boards are. */
  top: number
  bottom: number
}

/** The cart always has the same boards, also when it has only a few books. For a wheel, the space is the one of the trays in front. */
export function planCart(boards: number, room: Room, tokens: Tokens): CartPlan {
  const { cart: { rows }, wheel } = room
  if (wheel) {
    const [upper, lower] = [trayAt(wheel, 0, 0), trayAt(wheel, rows - 1, 0)]
    return { rows, boards: Math.max(rows, boards), bottom: lower.y - wheel.board.thickness, top: upper.y + room.space }
  }
  const bottom = room.floor + tokens['size.caster'] * CASTER_HEIGHT
  return { rows, boards: Math.max(rows, boards), bottom, top: bottom + rows * room.row }
}

/** The wheel and its fork, in parts of the diameter of the wheel. */
export const CASTER_HEIGHT = 1.42

/** An envelope in the rack, in millimeters. The letter in the hand of the reader is the same one, only nearer. */
export const ENVELOPE = { width: 73, height: 52, thickness: 1.1, flap: 0.56 }
