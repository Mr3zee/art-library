import { Vector3, type BufferGeometry } from 'three'

/** The part of the triangles that look to the same side as the normals at their corners. */
export function facingOut(geometry: BufferGeometry): number {
  const [position, normal, index] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getIndex()]
  let [good, all] = [0, 0]
  for (let first = 0; first < (index?.count ?? 0); first += 3) {
    const [a, b, c] = [0, 1, 2].map((each) => new Vector3().fromBufferAttribute(position, index?.getX(first + each) ?? 0)) as [Vector3, Vector3, Vector3]
    const plane = b.sub(a).cross(c.sub(a))
    if (plane.length() < 1e-9) continue
    all++
    if (plane.dot(new Vector3().fromBufferAttribute(normal, index?.getX(first) ?? 0)) > 0) good++
  }
  return good / all
}
