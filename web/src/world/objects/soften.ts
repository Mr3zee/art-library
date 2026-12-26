import { Vector3, type BufferGeometry } from 'three'

/** Two faces that meet at a sharper angle than this have an edge between them. It is a cosine. */
const CREASE = 0.64

/**
 * Lets the light flow over the curves and the bevels of an outline that three.js pulled to a solid. three.js gives each triangle its own light, so
 * a round corner shows its parts. A large face decides more than a small one, so it stays flat, and the bevel beside it turns the light.
 *
 * @param geometry without an index
 */
export function soften(geometry: BufferGeometry): BufferGeometry {
  const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')]
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const
  /** The faces at each place. The length of a direction is the size of the face. */
  const faces = new Map<string, Vector3[]>()
  const own: Vector3[] = []
  const keys: string[] = []
  for (let first = 0; first < position.count; first += 3) {
    corners.forEach((corner, index) => corner.fromBufferAttribute(position, first + index))
    const [a, b, c] = corners
    const face = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a))
    for (const { x, y, z } of corners) {
      const key = `${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)}`
      const known = faces.get(key)
      if (known) known.push(face)
      else faces.set(key, [face])
      keys.push(key)
      own.push(face)
    }
  }
  const sum = new Vector3()
  own.forEach((face, index) => {
    sum.set(0, 0, 0)
    for (const other of faces.get(keys[index] ?? '') ?? []) if (other.dot(face) >= CREASE * other.length() * face.length()) sum.add(other)
    if (sum.lengthSq() > 0) normal.setXYZ(index, ...sum.normalize().toArray())
  })
  return geometry
}
