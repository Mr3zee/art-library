import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isFront, transformTo, type Quad } from './quad.ts'

/** Applies a `matrix3d` to a point of the element. */
function apply(transform: string, x: number, y: number) {
  const m = transform.slice(9, -1).split(',').map(Number)
  const at = (index: number) => m[index] ?? 0
  const w = at(3) * x + at(7) * y + at(15)
  return { x: (at(0) * x + at(4) * y + at(12)) / w, y: (at(1) * x + at(5) * y + at(13)) / w }
}

void test('the four corners of the text are on the four corners of the page', () => {
  const quad: Quad = [{ x: 100, y: 50 }, { x: 300, y: 20 }, { x: 100, y: 400 }, { x: 300, y: 430 }]
  const transform = transformTo(400, 500, quad)
  for (const [index, [x, y]] of ([[0, 0], [400, 0], [0, 500], [400, 500]] as const).entries()) {
    const point = apply(transform, x, y)
    assert.ok(Math.hypot(point.x - (quad[index]?.x ?? 0), point.y - (quad[index]?.y ?? 0)) < 0.05)
  }
  assert.equal(isFront(quad), true)
  assert.equal(isFront([quad[1], quad[0], quad[3], quad[2]]), false)
})
