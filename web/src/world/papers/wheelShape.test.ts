import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PAD, PAD_PARTS, padMiddle, STAMP_AT_REST } from './padPlace.ts'
import { STAMP, WHEEL } from './wheelShape.ts'

void test('the wheel turns freely in its frame', () => {
  assert.ok(WHEEL.z - WHEEL.rim > STAMP.mount + 0.3)
  assert.ok(WHEEL.z + WHEEL.rim < STAMP.frame - 1)
})

void test('the stamp lies beside its pad and doesn’t touch it, and both are inside of their place', () => {
  const { x, y, turn } = STAMP_AT_REST
  const end = { x: x - Math.sin(turn) * STAMP.end, y: y + Math.cos(turn) * STAMP.end }
  const { tin, size, gap } = PAD_PARTS
  assert.ok(Math.max(x, end.x) + STAMP.radius + 1 < tin.x - size.width / 2)
  assert.ok(Math.min(x, end.x) - STAMP.radius >= -PAD.width / 2 - 0.5)
  assert.ok(y >= -PAD.height / 2 && end.y <= PAD.height / 2 + 1.5)
  assert.ok(tin.x + size.width / 2 <= PAD.width / 2 && size.height * 2 + gap <= PAD.height)
})

void test('the place of the pad stays on the cover of a small book', () => {
  for (const width of [95, 136, 200]) {
    const pocket = { left: -width * 0.92, width: width * 0.84 }
    assert.ok(padMiddle(pocket, 1) + PAD.width / 2 < 0)
  }
})
