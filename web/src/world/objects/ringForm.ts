import { CircleGeometry, CylinderGeometry, SphereGeometry, type BufferGeometry } from 'three'
import { at, facing } from './parts.ts'
import { nailHead } from './roundHead.ts'
import { tube } from './shapes.ts'
import { SolidBuilder, type SolidPart } from './SolidBuilder.ts'

/**
 * A pin in the wall with a flat round head. Strings lie on its shaft, behind the head. The origin is on the shaft.
 */
export const PIN = { radius: 1, head: 2.2, z: 4.2, flat: 0.6 }
export const STRING_MM = 0.5
/** The middle of a string that lies on the shaft of a pin. */
export const STRING_TOP = PIN.radius + STRING_MM
/** The knot of a string that goes through a hole of a tag, with a ring of strong paper around the hole. The string itself comes from above. */
export function addKnot(twine: SolidBuilder, x: number, y: number, z: number) {
  twine.add(new CircleGeometry(STRING_MM * 3.4, 24), at(x, y, z + 0.05), 0.8)
  twine.add(new SphereGeometry(STRING_MM * 2.1, 14, 10).scale(1, 0.85, 0.7), at(x, y, z + 0.3))
}

/** @param owner the object whose string lies on the pin. The mesh of another object can draw the pin. */
export function buildPin(owner: string): BufferGeometry {
  const pin = new SolidBuilder()
  pin.add(new CylinderGeometry(PIN.radius, PIN.radius, 8, 16), facing(0, 0, 0))
  pin.add(nailHead(PIN.head, PIN.flat), facing(0, 0, PIN.z))
  const geometry = pin.build()
  geometry.userData['parts'] = (geometry.userData['parts'] as SolidPart[]).map((part) => ({ ...part, owner }))
  return geometry
}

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
