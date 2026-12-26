import { CircleGeometry, CylinderGeometry, MathUtils, Quaternion, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry } from 'three'
import { at, facing } from './parts.ts'
import { nailHead } from './roundHead.ts'
import { tube } from './shapes.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The ring, the height of its strings, and the place of a label below the hook. */
export const RING = { radius: 7, wire: 0.9, twine: 17, label: -35 }
/**
 * A pin in the wall with a flat round head. Rings and strings lie on its shaft, behind the head. The origin is on the shaft. The ring in front of the
 * reader begins its way 5.2 mm in front of the pin, so the head must end before that ring.
 */
export const PIN = { radius: 1, head: 2.2, z: 4.2, flat: 0.6 }
export const STRING_MM = 0.5
/** The middle of a string that lies on the shaft of a pin. */
export const STRING_TOP = PIN.radius + STRING_MM
/** The ring rests on the pin with the inner side of its wire, at this depth. */
const RING_Z = 1.6
export const RING_MIDDLE = PIN.radius + RING.wire - RING.radius
/** The strings of all labels begin at a knot below the wire. */
export const KNOT = -2 * RING.radius
/** A string ends behind the upper edge of its own label, and above the label behind it. */
const END = { share: 0.97, z: 4.6 }

/** An older label hangs a little lower and farther back. Only a few of them are visible behind the newest one. */
export const BEHIND = { low: 3.4, deep: 0.6, visible: 4 }

/** How far the label with this number is below the newest one, and how far behind it. The newest one has the number 0. */
export const hangOf = (index: number) => ({ low: Math.min(index, BEHIND.visible) * BEHIND.low, deep: index * BEHIND.deep })

/** The height of a string of the ring. @param share from 0 at the knot to 1 at the place where it holds a label */
export const stringAt = (share: number) => KNOT - RING.twine * share

/** The knot of a string that goes through a hole of a tag, with a ring of strong paper around the hole. The string itself comes from above. */
export function addKnot(twine: SolidBuilder, x: number, y: number, z: number) {
  twine.add(new CircleGeometry(STRING_MM * 3.4, 24), at(x, y, z + 0.05), 0.8)
  twine.add(new SphereGeometry(STRING_MM * 2.1, 14, 10).scale(1, 0.85, 0.7), at(x, y, z + 0.3))
}

/** A straight string between two points. */
export function addString(twine: SolidBuilder, from: Vector3, to: Vector3) {
  const way = to.clone().sub(from)
  if (way.length() < 0.05) return
  const turn = at(0, 0, 0).makeRotationFromQuaternion(turnTo(way))
  twine.add(new CylinderGeometry(STRING_MM, STRING_MM, way.length(), 10), turn.setPosition(from.clone().addScaledVector(way, 0.5)))
}

export function buildPin(): BufferGeometry {
  const pin = new SolidBuilder()
  pin.add(new CylinderGeometry(PIN.radius, PIN.radius, 8, 16), facing(0, 0, 0))
  pin.add(nailHead(PIN.head, PIN.flat), facing(0, 0, PIN.z))
  return pin.build()
}

const UP = new Vector3(0, 1, 0)
const turnTo = (way: Vector3) => new Quaternion().setFromUnitVectors(UP, way.clone().normalize())

/** One string from an end of a holder over the nail to its other end. The origin is the nail, and the middle of the holder is `drop` below it. */
export function buildHanger(reach: number, drop: number, onNail: number, atHolder: number): BufferGeometry {
  // The straight parts touch the round shaft at this angle from its top.
  const angle = Math.PI - Math.atan2(reach, drop) - Math.acos(STRING_TOP / Math.hypot(reach, drop))
  const side = (sign: number) => {
    const [x, y] = [sign * Math.sin(angle) * STRING_TOP, Math.cos(angle) * STRING_TOP]
    return [1, 0.75, 0.5, 0.25, 0.08, 0].map((share) => [x + (sign * reach - x) * share, y + (-drop - y) * share, onNail + (atHolder - onNail) * share] as const)
  }
  return tube([...side(-1), [0, STRING_TOP, onNail], ...side(1).reverse()], STRING_MM, 3, 6)
}

/** The two strings of a label. */
export interface Strings {
  /** The place of the label below and behind the newest one. */
  low: number
  deep: number
  /** From 0 for strings that are still in the knot to 1 for strings that hold the label. They slip out first, and then they go apart. */
  out: number
}

/** The strings with their knot at the ring. Each one keeps its length while the two go apart. */
export function buildStrings(width: number, all: readonly Strings[]): BufferGeometry {
  const twine = new SolidBuilder()
  const from = new Vector3(0, KNOT, RING_Z)
  // The loop goes around the wire of the ring, from the front to the back.
  twine.add(new TorusGeometry(RING.wire + STRING_MM, STRING_MM, 7, 16), at(0, RING_MIDDLE - RING.radius, RING_Z).multiply(at(0, 0, 0).makeRotationY(Math.PI / 2)))
  twine.add(new SphereGeometry(STRING_MM * 1.9, 10, 8), at(0, KNOT, RING_Z))
  for (const { low, deep, out } of all) {
    const length = MathUtils.smoothstep(out, 0, 0.45)
    if (length < 0.02) continue
    const apart = MathUtils.lerp(0.05, 1, MathUtils.smoothstep(out, 0.3, 1))
    const reach = (width / 2 - 5) * END.share
    const down = RING.twine * END.share + low
    const angle = Math.atan2(reach, down) * apart
    const long = Math.hypot(reach, down) * length
    for (const side of [-1, 1]) {
      const way = new Vector3(side * Math.sin(angle) * long, -Math.cos(angle) * long, (END.z - deep - RING_Z) * length)
      const turn = at(0, 0, 0).makeRotationFromQuaternion(turnTo(way))
      twine.add(new CylinderGeometry(STRING_MM, STRING_MM, way.length(), 7), turn.setPosition(from.clone().addScaledVector(way, 0.5)))
    }
  }
  return twine.build()
}

/** The ring with the strings of its newest label. The origin is the hook. @param labels without a label, there is only the knot */
export function buildLoop(width: number, labels: readonly Strings[] = [{ ...hangOf(0), out: 1 }]) {
  const brass = new SolidBuilder()
  brass.add(new TorusGeometry(RING.radius, RING.wire, 10, 48), at(0, RING_MIDDLE, RING_Z))
  return { brass: brass.build(), twine: buildStrings(width, labels) }
}
