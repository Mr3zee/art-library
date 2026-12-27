import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferGeometry } from 'three'
import { buildRubber, buildSleeve, OUTLINE, RUBBER } from './rubberForm.ts'

/** The volume of a closed form. It is negative when the faces look to the inside. */
function volumeOf(geometry: BufferGeometry): number {
  const [position, index] = [geometry.getAttribute('position'), geometry.getIndex()]
  const corner = (at: number) => new Vector3().fromBufferAttribute(position, index?.getX(at) ?? 0)
  return Array.from({ length: (index?.count ?? 0) / 3 }, (_, face) => corner(3 * face).dot(corner(3 * face + 1).cross(corner(3 * face + 2))) / 6).reduce((sum, part) => sum + part, 0)
}

void test('the rubber and its sleeve are closed forms, and their faces look to the outside', () => {
  const { width, height, depth } = RUBBER
  const box = width * height * depth
  const volume = volumeOf(buildRubber())
  assert.ok(volume > box * 0.85 && volume < box, String(volume))
  assert.ok(volumeOf(buildSleeve()) > 0)
})

void test('the outline has the ends of both forms, so the hole in the words is as large as the rubber', () => {
  for (const geometry of [buildRubber(), buildSleeve()]) {
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox ?? assert.fail('The form has no size.')
    for (const axis of ['x', 'y', 'z'] as const) {
      const places = OUTLINE.map((point) => point[axis])
      assert.ok(Math.min(...places) <= min[axis] + 0.01 && Math.max(...places) >= max[axis] - 0.01, axis)
    }
  }
})
