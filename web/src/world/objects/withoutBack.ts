import { BufferAttribute, BufferGeometry, Triangle, Vector3 } from 'three'
import type { SolidPart } from './SolidBuilder.ts'

/** The camera never looks at a thing on the desk from farther aside than 44 degrees. This is the sine of the angle. */
const MOST_ASIDE = 0.7

/**
 * Leaves out what nobody sees of the desk and of a thing that hangs on its board: each triangle that looks away from the front, Z. So fewer bytes
 * go to the graphics card. The thing must not turn around Y.
 *
 * @param geometry from `SolidBuilder`. It stays as it is
 */
export function withoutBack(geometry: BufferGeometry): BufferGeometry {
  const { index } = geometry
  const position = geometry.getAttribute('position')
  const [face, out] = [new Triangle(), new Vector3()]
  if (!index) return geometry
  const kept: number[] = []
  // A point without a triangle is there for the collision check, see `addStave`.
  const lone = new Set(Array.from({ length: position.count }, (_, point) => point))
  for (let corner = 0; corner < index.count; corner++) lone.delete(index.getX(corner))
  for (let first = 0; first < index.count; first += 3) {
    const corners = [index.getX(first), index.getX(first + 1), index.getX(first + 2)]
    face.setFromAttributeAndIndices(position, ...(corners as [number, number, number]))
    if (face.getNormal(out).z > -MOST_ASIDE) kept.push(...corners)
  }
  const used = [...new Set([...kept, ...lone])].sort((a, b) => a - b)
  const places = new Map(used.map((old, place) => [old, place]))
  const front = new BufferGeometry()
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const { itemSize } = attribute
    front.setAttribute(name, new BufferAttribute(new Float32Array(used.flatMap((old) => Array.from({ length: itemSize }, (_, part) => attribute.getComponent(old, part)))), itemSize))
  }
  front.setIndex(kept.map((corner) => places.get(corner) ?? 0))
  // The collision check finds each part by the numbers of its points.
  const parts = geometry.userData['parts'] as readonly SolidPart[]
  const countBefore = (old: number) => used.filter((each) => each < old).length
  front.userData['parts'] = parts.map((part) => ({ ...part, start: countBefore(part.start), end: countBefore(part.end) })).filter(({ start, end }) => end > start)
  return front
}
