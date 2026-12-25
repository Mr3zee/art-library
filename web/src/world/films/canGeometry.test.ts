import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferAttribute, type BufferGeometry } from 'three'
import { SEAM_MM } from './canForm.ts'
import { createLid, createOpenCan } from './canGeometry.ts'

const SIZE = [33, 184, 184] as const

/** The triangles of a can of this size, with their middles and the direction where they look. */
function trianglesOf(geometry: BufferGeometry) {
  const [anchor, position, normal, part] = (['anchor', 'position', 'normal', 'part'] as const).map((name) => geometry.getAttribute(name)) as [BufferAttribute, BufferAttribute, BufferAttribute, BufferAttribute]
  const index = geometry.getIndex()
  assert.ok(index)
  const at = (point: number) => new Vector3(anchor.getX(point) * SIZE[0] + position.getX(point), anchor.getY(point) * SIZE[1] + position.getY(point), -anchor.getZ(point) * SIZE[2] + position.getZ(point))
  return Array.from({ length: index.count / 3 }, (_, each) => {
    const points = [0, 1, 2].map((corner) => index.getX(each * 3 + corner))
    const [a, b, c] = points.map(at) as [Vector3, Vector3, Vector3]
    const cross = b.clone().sub(a).cross(c.clone().sub(a))
    const light = points.reduce((sum, point) => sum.add(new Vector3(normal.getX(point), normal.getY(point), normal.getZ(point))), new Vector3())
    return { points: [a, b, c], cross, light, part: part.getX(points[0] ?? 0) }
  })
}

void test('each face of the open can and of the lid looks to the side of its light', () => {
  for (const geometry of [createOpenCan(), createLid()]) {
    for (const { cross, light } of trianglesOf(geometry)) if (cross.length() > 0.001) assert.ok(cross.dot(light) > 0)
  }
})

/** The reader sees one closed can until the lid moves. */
void test('the lid ends where the open can ends, all around', () => {
  const seam = SIZE[0] - SEAM_MM
  const ends = (geometry: BufferGeometry) => new Set(trianglesOf(geometry)
    .filter(({ cross, part }) => cross.length() > 0.001 && part < 1)
    .flatMap(({ points }) => points.filter(({ x }) => Math.abs(x - seam) < 0.01).map((point) => point.toArray().map((value) => (Math.round(value * 100) / 100 + 0).toFixed(2)).join())))
  const [can, lid] = [ends(createOpenCan()), ends(createLid())]
  assert.ok(can.size > 90)
  assert.deepEqual([...can].sort(), [...lid].sort())
})
