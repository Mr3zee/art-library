import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KNOT_SIDES, knotOf } from './knot.ts'

const board = { left: 0, right: 1080, back: 0, front: 90 }
const knots = Array.from({ length: 600 }, (_, seed) => knotOf(board, seed)).flatMap((knot) => knot ?? [])

void test('about a third of the boards has a knot, and it lies inside of its board', () => {
  assert.ok(knots.length > 150 && knots.length < 260, String(knots.length))
  for (const { points, place } of knots) {
    assert.ok(place.left >= 0 && place.right <= 1080 && place.back >= 0 && place.front <= 90)
    for (const { x, z } of points) assert.ok(x > place.left && x < place.right && z > place.back && z < place.front, `${String(x)}, ${String(z)}`)
  }
})

void test('no two knots look the same', () => {
  const forms = knots.map(({ points }) => {
    const middle = points[0] ?? { x: 0, z: 0 }
    return points.filter((_, index) => index % 5 === 0).map(({ x, z, shade }) => `${(x - middle.x).toFixed(0)},${(z - middle.z).toFixed(0)},${shade.toFixed(1)}`).join(' ')
  })
  assert.equal(new Set(forms).size, forms.length)
})

void test('a knot ends in the wood of its board without an edge', () => {
  for (const { points } of knots) {
    for (const { x, z, grain, shade } of points.slice(-KNOT_SIDES)) {
      assert.equal(shade, 1)
      assert.ok(Math.abs(grain[0] - x) < 1e-6 && Math.abs(grain[1] - z) < 1e-6)
    }
  }
})
