import { Box3, BoxGeometry, Mesh, Vector3, type BufferAttribute, type BufferGeometry, type Material } from 'three'
import { joinGeometries } from './joinGeometries.ts'
import type { SolidPart } from './SolidBuilder.ts'

/** A box that throws the shadow of a piece. */
export function shadowBox({ min, max }: Box3): BufferGeometry {
  return new BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z).translate((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2)
}

/** The boxes of the pieces of a geometry. Each piece must be parallel to the axes. */
export function boxesOf(geometry: BufferGeometry): Box3[] {
  const points = geometry.getAttribute('position') as BufferAttribute
  const point = new Vector3()
  return ((geometry.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: points.count }]).map(({ start, end }) => {
    const box = new Box3()
    for (let index = start; index < end; index++) box.expandByPoint(point.fromBufferAttribute(points, index))
    return box
  })
}

/**
 * A mesh whose shadow comes from a few boxes. The lamp draws all shadows again when it goes on or off, and a shadow doesn't show screws and bevels.
 *
 * @param casters must be inside the pieces of `own`, so they throw no shadow on them
 */
export function withPlainShadow(own: BufferGeometry, casters: readonly BufferGeometry[], material: Material): Mesh {
  const geometry = joinGeometries([own, ...casters])
  const count = (own.getIndex() ?? own.getAttribute('position')).count
  // The collision check looks at the pieces that the reader sees.
  geometry.userData['parts'] = (own.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: own.getAttribute('position').count }]
  geometry.setDrawRange(0, count)
  const mesh = new Mesh(geometry, material)
  mesh.castShadow = true
  mesh.onBeforeShadow = () => { geometry.setDrawRange(count, Infinity) }
  mesh.onAfterShadow = () => { geometry.setDrawRange(0, count) }
  return mesh
}
