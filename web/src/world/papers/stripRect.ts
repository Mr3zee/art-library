import { tokens } from '../../design/design.ts'
import type { Engine } from '../Engine.ts'
import { CRATE, crateFront } from '../objects/crateForm.ts'
import { drawnOut } from './drawnOut.ts'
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
/** The strip has so much air above the books and below the lever. */
const FREE_MM = 3
/** The parts of the levers that hang low end before this depth. */
const LEVER_FRONT_Z = -2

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
  const y = engine.project(x, box.top - AIR_MM * 3, front).y + half
  const heightAt = (top: number, depth: number) => engine.pointAt(0.5, top / window.innerHeight, depth).y
  const heads = field.inCrate.flat().map((corner) => corner.y)
  const { lever } = room
  const [small, full] = [scale * here, there]
  const drawn = {
    height: rect.height * small,
    from: { x, y: heightAt(y, z), z },
    over: Math.max(heightAt(booksTop, front), ...heads) + FREE_MM,
    under: { y: lever.y - lever.below - FREE_MM, z: LEVER_FRONT_Z },
  }
  return {
    x: engine.project(x, box.top, z).x,
    y,
    scale,
    angle: 0,
    z,
    behind: {
      way: (value, to) => {
        const front = engine.pointAt(to.x / window.innerWidth, to.y / window.innerHeight, SLIP_Z)
        const pose = drawnOut({ ...drawn, to: { ...front, z: SLIP_Z } }, value)
        const place = engine.project(pose.x, pose.y, pose.z)
        // Nearly always, both sizes are the same. In a narrow window, the strip is as wide as the crate first.
        const size = small + (full - small) * Math.max(0, Math.min(1, (pose.z - z) / (SLIP_Z - z)))
        return { x: place.x, y: place.y, z: pose.z, scale: place.scale * size, tilt: pose.tilt }
      },
      end: engine.project(x, room.floor + END_MM, z).y,
    },
  }
}
