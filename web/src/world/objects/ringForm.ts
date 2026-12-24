import { CylinderGeometry, TorusGeometry } from 'three'
import { at } from './parts.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The ring, the length of its twine, and the place of a label below the hook. */
export const RING = { radius: 7, wire: 0.9, twine: 17, label: -35 }
/** An older label hangs a little lower and farther back. Only a few of them are visible behind the newest one. */
const BEHIND = { low: 3.4, deep: 0.6, visible: 4 }

/** How far the label with this number is below the newest one, and how far behind it. The newest one has the number 0. */
export const hangOf = (index: number) => ({ low: Math.min(index, BEHIND.visible) * BEHIND.low, deep: index * BEHIND.deep })

/** The ring with two threads to the ends of a label. The origin is the hook. */
export function buildLoop(width: number) {
  const brass = new SolidBuilder()
  brass.add(new TorusGeometry(RING.radius, RING.wire, 10, 40), at(0, -RING.radius, 2))
  const twine = new SolidBuilder()
  const reach = width / 2 - 5
  const length = Math.hypot(reach, RING.twine)
  const from = -2 * RING.radius
  for (const side of [-1, 1]) twine.add(new CylinderGeometry(0.5, 0.5, length, 8), at((side * reach) / 2, from - RING.twine / 2, 4).multiply(at(0, 0, 0).makeRotationZ(side * Math.atan2(reach, RING.twine))))
  twine.add(new TorusGeometry(1.7, 0.6, 8, 20), at(0, from, 2.4))
  return { brass: brass.build(), twine: twine.build() }
}
