import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferGeometry } from 'three'
import { buildTent, leanOf } from '../visit/tentForm.ts'
import { backOf, pointAt, styleOf } from './envelopeForm.ts'
import { LiveForm } from './LiveForm.ts'
import { ENVELOPE } from './plans.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { addWire, straightsOf } from './wire.ts'

function pointsOf(geometry: BufferGeometry): Vector3[] {
  const position = geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, index) => new Vector3().fromBufferAttribute(position, index))
}

void test('the pieces of a bent wire meet: a bend is as long as the space between two straight pieces', () => {
  const bend = 5
  const [first, second] = straightsOf([[0, 0, 0], [0, 40, 0], [30, 40, 0]], bend)
  assert.ok(Math.abs(first.to.distanceTo(second.from) - bend * Math.SQRT2) < 1e-6)
  assert.deepEqual([first.from.toArray(), second.to.toArray()], [[0, 0, 0], [30, 40, 0]])
})

void test('a wire has the same thickness in its bend', () => {
  const [radius, bend] = [1.1, 5]
  const wire = new SolidBuilder()
  addWire(wire, [[0, 0, 0], [0, 40, 0], [30, 40, 0]], radius, bend)
  const middle = new Vector3(bend, 40 - bend, 0)
  for (const point of pointsOf(wire.build())) {
    // In the corner, the middle line of the wire is a quarter of a circle.
    if (point.x >= bend || point.y <= 40 - bend) continue
    const flat = Math.hypot(point.x - middle.x, point.y - middle.y)
    assert.ok(Math.abs(Math.hypot(flat - bend, point.z) - radius) < 0.02, `${String(point.toArray())} is not on the wire`)
  }
})

void test('two envelopes have different flaps, and one envelope always has the same one', () => {
  assert.deepEqual(styleOf('a'), styleOf('a'))
  const flaps = new Set(['a', 'b', 'c', 'd', 'e'].map((id) => styleOf(id).flap.toFixed(4)))
  assert.equal(flaps.size, 5)
})

void test('the flap of an envelope has a round end, and it stays on the envelope', () => {
  assert.ok(Math.abs(pointAt(0.5, 0.15) - 1) < 1e-9)
  assert.ok(Math.abs(pointAt(0, 0.15)) < 1e-9)
  // A sharp point goes down as fast at its end as everywhere else. A round one is almost flat there.
  assert.ok(pointAt(0.5, 0.15) - pointAt(0.49, 0.15) < 0.006)
  for (const id of ['a', 'b', 'c', 'd']) {
    for (const { x, y } of pointsOf(new LiveForm(backOf(styleOf(id), 0)).geometry)) {
      assert.ok(x >= -1e-6 && x <= ENVELOPE.width + 1e-6 && y >= -1e-6 && y <= ENVELOPE.height + 1e-6)
    }
  }
})

void test('the folded card has a round fold and two feet at the same height', () => {
  const [width, height] = [150, 88]
  const points = pointsOf(buildTent(width, height))
  const lowest = (side: number) => Math.min(...points.filter(({ z }) => Math.sign(z) === side).map(({ y }) => y))
  assert.ok(Math.abs(lowest(1)) < 1e-3 && Math.abs(lowest(-1)) < 1e-3)
  const top = Math.max(...points.map(({ y }) => y))
  assert.ok(top > height * Math.cos(leanOf(height)) && top < height + 1.5)
  // Two sheets that meet in an edge are almost at the same place there. A round fold is wide at once.
  const fold = points.filter(({ y }) => y > top - 0.5)
  assert.ok(Math.max(...fold.map(({ z }) => z)) - Math.min(...fold.map(({ z }) => z)) > 1.5, 'the fold is an edge')
})
