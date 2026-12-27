import { tokens } from '../../design/design.ts'
import type { Engine } from '../Engine.ts'
import { CRATE, crateFront } from '../objects/crateForm.ts'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { SLIP_Z } from './slipRect.ts'

export const STRIP = { width: tokens['size.slip-width'], height: tokens['size.slip-height'] * 1.25 }
const { width: WIDTH, height: HEIGHT } = STRIP

/**
 * The place of the strip: above the books, and always completely in the window.
 *
 * @param crate the crate with its raised book on the window
 */
export function stripRect(width: number, height: number, crate: Rect | null): Rect {
  const margin = tokens['size.near-margin']
  const middle = crate ? crate.left + crate.width / 2 : width - WIDTH / 2
  return {
    left: Math.max(margin, Math.min(width - WIDTH - margin, middle - WIDTH / 2)),
    top: Math.max(margin, Math.min(height - HEIGHT - margin, (crate?.top ?? height) - HEIGHT - 14)),
    width: WIDTH,
    height: HEIGHT,
  }
}

/** The free width between the back posts of the crate. */
const SPACE_MM = tokens['size.crate-width'] - 2 * (CRATE.board + CRATE.post) - 4
/** The strip stands so far behind the books. */
const AIR_MM = 1.5
/** It is at least so far in front of the back of the crate. The case of a series leaves 1 mm there. */
const LEAST_AIR_MM = 0.4
/** The strip ends at this height above the floor. The upper board of the crate hides the edge from each place of the camera. */
const END_MM = 58
/** The strip is so far above the books when it comes to the front. The crank of the lever is not much higher. */
const ABOVE_MM = 4

/**
 * The strip stands in the crate behind the books, below the upper edge of the crate. It has the size there that it has in front of the reader.
 *
 * @param itemId the book that the strip is about, or `null` for all of them
 * @param booksTop the upper edge that the highest book will have on the window. The books can still be on their way there.
 */
export function behindBooks(engine: Engine, itemId: string | null, rect: Rect, booksTop: number): ScreenPose {
  const { room, field } = engine
  const { box, z: front } = crateFront(room)
  const { middle, back } = field.behindCrated(itemId)
  const z = Math.max(CRATE.back + CRATE.board + LEAST_AIR_MM, back - AIR_MM)
  const [here, there] = [z, SLIP_Z].map((depth) => (engine.pointAt(1, 0, depth).x - engine.pointAt(0, 0, depth).x) / window.innerWidth) as [number, number]
  const scale = Math.min(there / here, SPACE_MM / (rect.width * here))
  const free = Math.max(0, SPACE_MM - rect.width * scale * here) / 2
  const x = Math.max(room.crate.x - free, Math.min(room.crate.x + free, middle ?? room.crate.x))
  const half = (rect.height * scale) / 2
  const heads = field.inCrate.flat().map((corner) => engine.project(corner.x, corner.y, corner.z).y)
  return {
    x: engine.project(x, box.top, z).x,
    y: engine.project(x, box.top - AIR_MM * 3, front).y + half,
    scale,
    angle: 0,
    z,
    behind: { over: Math.min(rect.top + rect.height, booksTop, ...heads) - ABOVE_MM * engine.project(x, box.top, front).scale - half, end: engine.project(x, room.floor + END_MM, z).y },
  }
}
