import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferGeometry } from 'three'
import { buildHanger, buildLoop, buildStrings, hangOf, PIN, RING, STRING_MM } from './ringForm.ts'

const pointsOf = (geometry: BufferGeometry) => {
  const place = geometry.getAttribute('position')
  return Array.from({ length: place.count }, (_, index) => new Vector3().fromBufferAttribute(place, index))
}
const fromPin = ({ x, y }: Vector3) => Math.hypot(x, y)

void test('the string of a spare label lies on the shaft of its nail and never goes into it', () => {
  const near = Math.min(...pointsOf(buildHanger(40, 17, 1.9, 3.9)).map(fromPin))
  assert.ok(near > PIN.radius - 0.05 && near < PIN.radius + 0.12, String(near))
})

void test('the ring of old labels rests on its pin', () => {
  const { brass, twine } = buildLoop(90)
  const near = Math.min(...pointsOf(brass).map(fromPin))
  assert.ok(Math.abs(near - PIN.radius) < 0.05, String(near))
  assert.ok(Math.min(...pointsOf(twine).map(fromPin)) > PIN.head, 'The strings are at the pin.')
})

void test('a string ends behind its own label and above the next one', () => {
  for (const index of [0, 1, 2]) {
    const { low, deep } = hangOf(index)
    const points = pointsOf(buildStrings(90, [{ low, deep, out: 1 }]))
    const lowest = Math.min(...points.map(({ y }) => y))
    const upperEdge = RING.label + 7.5
    assert.ok(lowest < upperEdge - low && lowest > upperEdge - hangOf(index + 1).low - STRING_MM, String(lowest))
    assert.ok(Math.max(...points.filter(({ y }) => y < upperEdge - low).map(({ z }) => z)) < 5.2 - deep + 0.05)
  }
})

void test('strings in the knot are not visible, and they keep their length while they go apart', () => {
  const reach = (out: number) => Math.max(...pointsOf(buildStrings(90, [{ low: 0, deep: 0, out }])).map(({ x, y }) => Math.hypot(x, y + 2 * RING.radius)))
  assert.ok(reach(0) < 5)
  assert.ok(Math.abs(reach(0.6) - reach(1)) < 0.6)
})
