import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferGeometry } from 'three'
import { buildHanger, PIN } from './ringForm.ts'
import { planTags, RING, RING_MIDDLE, RING_TAGS } from './ringPlan.ts'
import { buildHook, buildLoops, buildRing, loopPlace } from './tagRing.ts'
import { TAG } from './tagForm.ts'

const pointsOf = (geometry: BufferGeometry) => {
  const place = geometry.getAttribute('position')
  return Array.from({ length: place.count }, (_, index) => new Vector3().fromBufferAttribute(place, index))
}
const fromPin = ({ x, y }: Vector3) => Math.hypot(x, y)

/** The sides of the triangles and the normals of their points agree. */
function turnsOutward(geometry: BufferGeometry): boolean {
  const [points, normal, index] = [pointsOf(geometry), geometry.getAttribute('normal'), geometry.getIndex()]
  for (let corner = 0; corner < (index?.count ?? 0); corner += 3) {
    const [a, b, c] = [0, 1, 2].map((each) => points[index?.getX(corner + each) ?? 0] ?? new Vector3()) as [Vector3, Vector3, Vector3]
    const face = b.clone().sub(a).cross(c.clone().sub(a))
    if (face.dot(new Vector3().fromBufferAttribute(normal, index?.getX(corner) ?? 0)) < -1e-6) return false
  }
  return true
}

void test('the string of a spare label lies on the shaft of its nail and never goes into it', () => {
  const near = Math.min(...pointsOf(buildHanger(40, 17, 1.9, 3.9)).map(fromPin))
  assert.ok(near > PIN.radius - 0.05 && near < PIN.radius + 0.12, String(near))
})

void test('the ring of old labels rests in the lowest place of its hook, and the hook comes out of the wall', () => {
  const hook = pointsOf(buildHook())
  const near = Math.min(...pointsOf(buildRing()).map(fromPin))
  assert.ok(Math.abs(near - RING.hook) < 0.05, String(near))
  assert.ok(Math.abs(Math.min(...hook.map(({ z }) => z)) + RING.out) < 0.1)
  // The end of the hook is higher than the wire of the ring, so the ring can't slide off.
  assert.ok(Math.max(...hook.filter(({ z }) => z > 4).map(({ y }) => y)) > RING.hook + 2 * RING.wire + 2)
  // Around the ring, the hook is lowest at the ring.
  const top = (from: number, to: number) => Math.max(...hook.filter(({ y, z }) => z > from && z < to && y > -4).map(({ y }) => y))
  assert.ok(top(-0.8, 0.8) < top(-9, -7) && top(-0.8, 0.8) < top(4, 6))
})

void test('each loop goes around the wire of the ring and through the hole of its tag, and it touches no other tag', () => {
  const { places } = planTags(Array.from({ length: RING_TAGS }, (_, index) => (index < 4 ? 'label' : 'blank')))
  places.forEach((to, index) => {
    const on = loopPlace(index, RING_TAGS + 1)
    const points = pointsOf(buildLoops([{ on, to }]))
    const wire = RING_MIDDLE - Math.sqrt(RING.radius ** 2 - on ** 2)
    assert.ok(Math.max(...points.map(({ y }) => y)) > wire + RING.wire)
    // The string at the hole has the card between its two sides.
    const atHole = points.filter(({ y }) => y < to.y + TAG.hole + 1)
    assert.ok(atHole.some(({ z }) => z > to.z) && atHole.some(({ z }) => z < to.z - TAG.thickness), String(index))
    // In the card, the string is inside of the hole.
    assert.ok(points.filter(({ z }) => z < to.z - 0.2 && z > to.z - TAG.thickness + 0.2).every(({ x, y }) => y > to.y + TAG.eye || Math.hypot(x - to.x, y - to.y) < TAG.hole + 0.2), String(index))
    // The triangles look outward.
    assert.ok(turnsOutward(buildLoops([{ on, to }])), String(index))
    for (const next of places.slice(Math.max(0, index - 1), index)) assert.ok(Math.max(...points.filter(({ y }) => y < next.y + TAG.eye).map(({ z }) => z)) < next.z - TAG.thickness + 0.02, String(index))
  })
})
