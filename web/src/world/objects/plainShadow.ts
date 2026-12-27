import { Box3, BoxGeometry, LatheGeometry, Mesh, Vector2, Vector3, type BufferAttribute, type BufferGeometry, type Material } from 'three'
import { joinGeometries } from './joinGeometries.ts'
import type { SolidPart } from './SolidBuilder.ts'

/** A box that throws the shadow of a piece. */
export function shadowBox({ min, max }: Box3): BufferGeometry {
  return new BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z).translate((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2)
}

const TURNED = { rings: 14, facets: 28, inside: 0.5 }

/** A closed round form for the shadow of a piece from the lathe, whose axis is Y. It is a little smaller than the outline of the piece. */
export function turnedShadow(piece: BufferGeometry): BufferGeometry {
  const points = piece.getAttribute('position')
  const { min, max } = new Box3().setFromBufferAttribute(points as BufferAttribute)
  const { rings, facets, inside } = TURNED
  const step = (max.y - min.y) / rings
  const widest = Array.from({ length: rings }, () => 0)
  for (let index = 0; index < points.count; index++) {
    const ring = Math.min(rings - 1, Math.floor((points.getY(index) - min.y) / step))
    widest[ring] = Math.max(widest[ring] ?? 0, Math.hypot(points.getX(index), points.getZ(index)))
  }
  const outline = widest.flatMap((radius, ring) => (radius > inside ? [new Vector2(radius - inside, min.y + (ring + 0.5) * step)] : []))
  const [low, high] = [outline[0]?.y ?? min.y, outline.at(-1)?.y ?? max.y]
  return new LatheGeometry([new Vector2(0, low), ...outline, new Vector2(0, high)], facets)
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
 * A mesh whose shadow comes from a few plain forms. The lamp draws all shadows again when it goes on or off, and a shadow doesn't show screws and bevels.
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
