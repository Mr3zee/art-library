import type { Tokens } from '../../../design/schema.ts'
import { DRAWER_GAP, type DrawerPlace } from '../../objects/plans.ts'
import { createRoom, type Room, type Shape } from '../../room.ts'
import { filmLift } from './liftCounter.ts'

/** The cabinet stands on turned legs of this height. */
export const LEG_MM = 54
/** The lower ends of the fronts, from the bottom of the cabinet, and their upper ends below the first board. */
export const BASE = { below: 17, above: 13 }
/** The phone stands between the lever and the back post of the trolley. */
const AISLE_MM = 212
const COLUMNS = 4
const ROWS = 2
/** The last one is for new cards. */
export const DRAWERS = COLUMNS * ROWS
/** The film goes from the lever through two slots into the cabinet, so the lever has this distance to its side. */
export const LEVER_OUT_MM = 18
export const CART_LEVER_OUT_MM = 8
/** The plate of the lever ends so far below its axis. */
export const LEVER_BELOW_MM = 87
/** The right end of the lever with its ball, from its axis. */
const LEVER_RIGHT_MM = 68
/** From the middle of the room, the back post of the trolley is in front of the right part of the aisle. */
const BEFORE_POST_MM = 10
/** The small lever is wider than the one of the books. */
const CART_LEVER_MORE_MM = 12

/** The room of the films has the outer size, the bays, and the aisle of the first room. Its rows are lower, and its base is higher by the difference. */
export function layOutFilmRoom(shape: Shape, tokens: Tokens): Room {
  const base = tokens['size.base'] + shape.visibleBoards * (shape.spaceMm - shape.canSpaceMm)
  const room = createRoom({ ...shape, spaceMm: shape.canSpaceMm }, { ...tokens, 'size.base': base, 'size.aisle': AISLE_MM })
  const { opening, floor, cart, bays } = room
  // The phone and the spare label are between the lever and the trolley.
  const free = (opening.right + LEVER_RIGHT_MM + cart.left) / 2 - BEFORE_POST_MM
  return {
    ...room,
    width: room.width + CART_LEVER_MORE_MM,
    ends: { ...room.ends, right: room.ends.right + CART_LEVER_MORE_MM },
    drawers: drawersOf(bays[0] ?? { left: 0, right: 0 }, floor + LEG_MM, opening.bottom),
    lift: filmLift(bays.at(-1) ?? { left: 0, right: 0 }, floor, opening.bottom),
    bell: { x: free, y: 405 },
    // There is little wall between the phone and the crate, so the ring of old labels hangs beside the spare label.
    spare: { x: free - 3, y: 290 },
    ring: { x: free - 65, y: 288 },
    note: { x: opening.left + 285 },
    lever: { ...room.lever, x: opening.right + LEVER_OUT_MM, y: opening.top - 176, below: LEVER_BELOW_MM },
    cartLever: { ...room.cartLever, x: cart.right + CART_LEVER_OUT_MM },
  }
}

/** Two rows of small drawers for index cards below the first bay. */
function drawersOf({ left, right }: { left: number; right: number }, bottom: number, top: number): DrawerPlace[] {
  const width = (right - left - DRAWER_GAP * (COLUMNS - 1)) / COLUMNS
  const height = (top - bottom - BASE.below - BASE.above - DRAWER_GAP * (ROWS - 1)) / ROWS
  return Array.from({ length: DRAWERS }, (_, index) => ({
    x: left + (index % COLUMNS) * (width + DRAWER_GAP),
    y: bottom + BASE.below + (ROWS - 1 - Math.floor(index / COLUMNS)) * (height + DRAWER_GAP),
    width,
    height,
  }))
}
