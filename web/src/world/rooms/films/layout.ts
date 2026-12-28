import type { Tokens } from '../../../design/schema.ts'
import { DRAWER_GAP, type DrawerPlace } from '../../objects/plans.ts'
import { FILM_WHEEL } from '../../objects/wheelPlan.ts'
import { createRoom, type Room, type Shape } from '../../room.ts'
import { filmLift } from './liftCounter.ts'

/** The cabinet stands on turned legs of this height. */
export const LEG_MM = 54
/** The lower ends of the fronts, from the bottom of the cabinet, and their upper ends below the first board. */
export const BASE = { below: 17, above: 13 }
/** The lever, the duster, and the ring of old labels have this space between the cabinet and the wheel. */
const AISLE_MM = 225
const COLUMNS = 4
const ROWS = 2
/** The last one is for new cards. */
export const DRAWERS = COLUMNS * ROWS
/** The film goes from the lever through two slots into the cabinet, so the lever has this distance to its side. */
export const LEVER_OUT_MM = 18
/** The plate of the lever ends so far below its axis. */
export const LEVER_BELOW_MM = 87
/** The wheel stands further to the right than in the first room, so the edge of the window needs more space beside the crank. */
const BESIDE_CRANK_MM = 10
/** The lamp hangs so far to the left of the middle of the trays. Further to the right, its shadows on the shelves are less sharp than without a wheel. */
const LAMP_ASIDE_MM = 23
/** The middle of the phone, from the left side of the cabinet. Its plate is below the sign to the books, and the near view of the television needs the 200 mm beside the set. */
const PHONE_MM = 212
/** The receiver of the phone from the middle of the phone: a half of its width, and its front. */
export const RECEIVER = { side: 61, z: -40 }

/** The room of the films has the height and the bays of the first room, and it is a little wider. Its rows are lower, and its base is higher by the difference. */
export function layOutFilmRoom(shape: Shape, tokens: Tokens): Room {
  const base = tokens['size.base'] + shape.visibleBoards * (shape.spaceMm - shape.canSpaceMm)
  const room = createRoom({ ...shape, spaceMm: shape.canSpaceMm }, { ...tokens, 'size.base': base, 'size.aisle': AISLE_MM }, FILM_WHEEL)
  const { opening, floor, cart, bays, bookcase, lamp } = room
  return {
    ...room,
    width: room.width + BESIDE_CRANK_MM,
    ends: { ...room.ends, right: room.ends.right + BESIDE_CRANK_MM },
    drawers: drawersOf(bays[0] ?? { left: 0, right: 0 }, floor + LEG_MM, opening.bottom),
    lift: filmLift(bays.at(-1) ?? { left: 0, right: 0 }, floor, opening.bottom),
    // The phone stands where the bell of the front desk stands in the first room: on the top, at the left.
    bell: { x: opening.left + PHONE_MM, y: bookcase.top },
    besideSign: { x: opening.left + PHONE_MM - RECEIVER.side, z: RECEIVER.z },
    lamp: { ...lamp, x: lamp.x - LAMP_ASIDE_MM },
    // From the top: the duster, the spare label, and the ring, whose cases are all free above a crate full of cans. The lamp lights the label below the duster.
    duster: { x: cart.left - 91, y: 775 },
    spare: { x: cart.left - 93, y: 584 },
    ring: { x: cart.left - 103.5, y: 488 },
    note: { x: opening.left + 285 },
    lever: { ...room.lever, x: opening.right + LEVER_OUT_MM, y: opening.top - 176, below: LEVER_BELOW_MM },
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
