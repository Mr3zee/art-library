import { tokens } from '../../design/design.ts'
import type { Room } from '../room.ts'

/** The crate stands between the bookcase and the cart. Its front is behind the veil of an open book, so it gets dark too. */
export const CRATE_FORM = { back: -122, depth: 198, board: 5 } as const

/** The upper side of the bottom, from the floor of the room. */
export const CRATE_BOTTOM_MM = 0.8 + 2 + CRATE_FORM.board

/** The front of the crate with its tag, for the papers that must not cover it. */
export function crateFront({ crate, floor }: Room) {
  const half = tokens['size.crate-width'] / 2
  return { box: { left: crate.x - half, right: crate.x + half, bottom: floor, top: floor + tokens['size.crate-height'] }, z: CRATE_FORM.back + CRATE_FORM.depth + 4 }
}
