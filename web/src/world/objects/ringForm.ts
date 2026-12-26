import { CatmullRomCurve3, CircleGeometry, SphereGeometry, TorusGeometry, TubeGeometry, Vector3 } from 'three'
import { at } from './parts.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The ring, the length of its twine, and the place of a label below the hook. */
export const RING = { radius: 7, wire: 0.9, twine: 17, label: -35 }
/** The radius of the pin in the wall, and of a thread. */
export const PIN_MM = 1
export const THREAD_MM = 0.5
/** The upper part of the ring lies on the pin, so the middle of the ring is a little higher than its radius below the pin. */
const RING_Y = PIN_MM - RING.radius + RING.wire
const RING_Z = 2
/** The thread goes through the ring and lies on the lowest part of its wire. */
const APEX_Y = RING_Y - RING.radius + RING.wire + THREAD_MM
const END_Y = -2 * RING.radius - RING.twine
/** An older label hangs a little lower and farther back. Only a few of them are visible behind the newest one. */
const BEHIND = { low: 3.4, deep: 0.6, visible: 4 }

/** How far the label with this number is below the newest one, and how far behind it. The newest one has the number 0. */
export const hangOf = (index: number) => ({ low: Math.min(index, BEHIND.visible) * BEHIND.low, deep: index * BEHIND.deep })

/** The height of the thread of the ring. @param share from 0 at the ring to 1 at its end */
export const threadAt = (share: number) => APEX_Y + (END_Y - APEX_Y) * share

/** A thread along some points, with a knot at each end. The knot lies on the hole of its label. */
export function buildThread(points: readonly (readonly [number, number, number])[]) {
  const twine = new SolidBuilder()
  const all = points.map((point) => new Vector3(...point))
  twine.add(new TubeGeometry(new CatmullRomCurve3(all, false, 'centripetal'), 96, THREAD_MM, 10), at(0, 0, 0))
  for (const { x, y, z } of [all[0], all.at(-1)].filter((point) => point !== undefined)) twine.add(new SphereGeometry(THREAD_MM * 2.1, 14, 10).scale(1, 0.85, 0.7), at(x, y, z))
  return twine.build()
}

/** A ring of twine around the hole of a tag, with the knot of the thread in front of it. The thread itself comes from above. */
export function addKnot(twine: SolidBuilder, x: number, y: number, z: number) {
  twine.add(new CircleGeometry(THREAD_MM * 3.4, 24), at(x, y, z + 0.05), 0.8)
  twine.add(new SphereGeometry(THREAD_MM * 2.1, 14, 10).scale(1, 0.85, 0.7), at(x, y, z + 0.3))
}

/** The ring with a thread to the two ends of a label. The thread comes from the front, goes through the ring, and comes down behind it. The origin is the hook. */
export function buildLoop(width: number, endZ = 4) {
  const brass = new SolidBuilder()
  brass.add(new TorusGeometry(RING.radius, RING.wire, 16, 72), at(0, RING_Y, RING_Z))
  const reach = width / 2 - 5
  const side = RING.wire + THREAD_MM + 0.1
  const along = (share: number, z: number) => [share * reach, threadAt(Math.abs(share)), z] as const
  const twine = buildThread([
    along(-1, endZ), along(-0.98, endZ), along(-0.6, endZ), along(-0.2, RING_Z + side + 0.4), along(-0.05, RING_Z + side),
    [0, APEX_Y, RING_Z], along(0.05, RING_Z - side), along(0.2, RING_Z - side + 0.6), along(0.6, endZ), along(0.98, endZ), along(1, endZ),
  ])
  return { brass: brass.build(), twine }
}
