import type { ShapeView } from 'art-library-client'
import { Vector3 } from 'three'
import { ACROSS, type WheelSize } from './objects/wheelPlan.ts'
import type { Tokens } from '../design/schema.ts'
import { bookLift, type LiftPlace } from './objects/liftPlan.ts'
import { drawersOf, type DrawerPlace } from './objects/plans.ts'

/**
 * The places of the furniture in millimeters. The room is a fixed place: nothing here depends on the window. The
 * origin is the lower left corner of the part that the camera shows, on the plane of the bookcase front (z = 0). X
 * goes to the right, Y goes up, and Z comes to the reader.
 */
export interface Room {
  /** The part of the room with the furniture. */
  width: number
  height: number
  /** The height of a board with its books, and the space for the books. */
  row: number
  space: number
  plank: number
  visibleRows: number
  floor: number
  bookcase: Box
  /** The space between the cornice and the base, where the boards scroll. */
  opening: Box
  bays: readonly Bay[]
  /** The fronts of the drawers in the base, from the left to the right. */
  drawers: readonly DrawerPlace[]
  /** The lift for new things, in a counter in front of the base. */
  lift: LiftPlace
  bayWidth: number
  cart: { left: number; right: number; boardLeft: number; boardWidth: number; /** The visible boards. */ rows: number }
  /** The reading wheel of the wishlist. In a room without one, the wishlist is on a cart. */
  wheel: WheelSize | null
  duster: { x: number; y: number }
  bell: { x: number; y: number }
  /** The bell of the front desk, on top of the bookcase. */
  deskBell: { x: number }
  /** The middle of the note about the whole library, on the cornice. */
  note: { x: number }
  /** The spare label holders on the wall, and the crate on the floor in front of the wall. */
  spare: { x: number; y: number }
  /** The hook for the ring of old labels. */
  ring: { x: number; y: number }
  crate: { x: number }
  /** The hook of the lamp, and the height of the rim of its shade. */
  lamp: { x: number; top: number; rim: number }
  /** The levers that move the shelves: the axis, the upper end of the chain, and the size. */
  lever: LeverPlace & {
    /** The lever ends so far below its axis. A strip of paper from the crate goes to the front below it. */
    below: number
  }
  cartLever: LeverPlace
  /** Where the wall and the floor end, far outside of a usual window or at the column of the next room. */
  ends: { left: number; right: number }
}

export interface LeverPlace {
  x: number
  y: number
  z: number
  top: number
  size: number
}

export interface Box {
  left: number
  right: number
  bottom: number
  top: number
}

/** The inner space between two uprights. */
export interface Bay {
  left: number
  right: number
}

/** The tangent of a half of the angle of the usual lens. The objects on the wall stand between the furniture for it. */
export const LENS = 0.14
/** The lever of the cart is small, and it stands out at the right side. */
const CART_LEVER_SIZE = 0.52
const CART_LEVER_MM = 26
const CART_ROWS = 2
/** The crank stands out at the right side of the stand of a wheel. */
const CRANK_MM = 62
/** The rim of the lamp is so far below the upper edge of the room. The highest books of a wheel pass below it. */
const LAMP_MM = 74
const LAMP_OVER_WHEEL_MM = 40
/** The wall and the floor go on beyond the furniture, for a very wide window. */
const BESIDE_MM = 2600
/** The note stands completely above the first bay and not in front of the bell. */
/** The depth of the lamp in the room, and the radius of its shade with the thick rim. All lamps have the same. */
export const LAMP = { z: 24, radius: 62.2 }
/** A flat thing in the hand is in front of the shade of the lamp, and so also in front of the books and of the crate. A thicker thing adds the part behind its middle. */
export const HAND_Z = LAMP.z + LAMP.radius + 2
/** The picture rail is this far below the upper edge of the room. */
export const PICTURE_RAIL_MM = 18
const NOTE_BESIDE_BELL_MM = 263

export type Shape = Pick<ShapeView, 'bays' | 'boardMm' | 'visibleBoards' | 'spaceMm' | 'canSpaceMm' | 'cartBoardMm'>

/** @param wheel the reading wheel of the wishlist, or `null` for a cart */
export function createRoom(shape: Shape, tokens: Tokens, wheel: WheelSize | null = null): Room {
  const plank = tokens['size.plank']
  const stile = tokens['size.stile']
  const margin = tokens['size.margin']
  const post = tokens['size.cart-post']
  const row = shape.spaceMm + plank
  const floor = tokens['size.floor']
  const opening = {
    left: margin,
    right: margin + shape.bays * (shape.boardMm + stile) + stile,
    bottom: floor + tokens['size.base'],
    top: floor + tokens['size.base'] + shape.visibleBoards * row,
  }
  const top = opening.top + tokens['size.cornice']
  const height = top + tokens['size.wall-above']
  const cartLeft = opening.right + tokens['size.aisle']
  const cartRight = cartLeft + (wheel ? ACROSS.width + CRANK_MM : shape.cartBoardMm + 2 * post)
  const boardLeft = cartLeft + (wheel ? ACROSS.board : post)
  const aisle = opening.right + tokens['size.aisle'] * 0.5
  const bays = Array.from({ length: shape.bays }, (_, bay) => {
    const left = margin + stile + bay * (shape.boardMm + stile)
    return { left, right: left + shape.boardMm }
  })
  // An upright between two bays is in the view from each of them.
  const upright = (bays[Math.max(0, Math.ceil(shape.bays / 2) - 1)]?.right ?? 0) + stile / 2
  const width = cartRight + (wheel ? 0 : CART_LEVER_MM) + margin
  const lift = bookLift(bays.at(-1) ?? { left: 0, right: 0 }, floor, opening.bottom)
  return {
    width,
    ends: { left: -BESIDE_MM, right: width + BESIDE_MM },
    height,
    row,
    space: shape.spaceMm,
    plank,
    visibleRows: shape.visibleBoards,
    floor,
    bookcase: { left: margin, right: opening.right, bottom: floor, top },
    opening,
    bays,
    drawers: drawersOf({ bays, bayWidth: shape.boardMm, floor }, tokens).filter(({ x, width: each }) => x + each <= lift.counter.left - lift.over),
    lift,
    bayWidth: shape.boardMm,
    cart: { left: cartLeft, right: cartRight, boardLeft, boardWidth: shape.cartBoardMm, rows: CART_ROWS },
    wheel,
    duster: { x: aisle, y: opening.top - 6 },
    bell: { x: aisle + 14, y: opening.top - 14 - tokens['size.duster'] * 1.14 },
    deskBell: { x: upright },
    note: { x: upright - NOTE_BESIDE_BELL_MM },
    // It hangs above the rail of the wall and above the books in the crate, with space for the ring of old labels. From the middle of the room, the back post of the cart or the wheel is in
    // front of the right part of the aisle. The wheel is deeper, so it hides more on a phone.
    spare: { x: aisle + (wheel ? 7 : 12), y: floor + (wheel ? 364.5 : 358.5) },
    // The middle of the free wall, right below the holders.
    ring: { x: aisle - 21, y: floor + 337.5 },
    crate: { x: aisle + 1 },
    lever: { x: opening.right + 5, y: opening.bottom + row * 1.22, z: -14, top: opening.top - 6, size: 1, below: 64 },
    cartLever: { x: cartRight + 2.6, y: floor + row * 0.95, z: -14, top: floor + row * 1.9, size: CART_LEVER_SIZE },
    lamp: { x: boardLeft + shape.cartBoardMm / 2, top: height + 150, rim: height - (wheel ? LAMP_OVER_WHEEL_MM : LAMP_MM) },
  }
}

/** The wall ends at a column on this side. */
export const isCut = ({ width, ends }: Room, side: 'left' | 'right') => (side === 'left' ? ends.left > -BESIDE_MM : ends.right < width + BESIDE_MM)

/** The place where an object at the depth `z` must be, so the reader sees it at [x, y] of the plane z = 0. */
export function behind(room: Room, x: number, y: number, z: number): Vector3 {
  const distance = room.height / 2 / LENS
  const share = (distance - z) / distance
  return new Vector3(room.width / 2 + (x - room.width / 2) * share, room.height / 2 + (y - room.height / 2) * share, z)
}
