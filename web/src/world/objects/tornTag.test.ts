import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RIP_TO } from '../papers/tearing.ts'
import { tornPose } from './tornTag.ts'

void test('a torn part starts at its place, never jumps, and always goes down', () => {
  for (const side of [1, -1] as const) {
    let last = tornPose(0, side)
    assert.ok(Math.hypot(last.x, last.y, last.z, last.angle, last.tilt) < 1e-9)
    for (let seconds = 0.01; seconds < 2.6; seconds += 0.01) {
      const next = tornPose(seconds, side)
      assert.ok(next.y <= last.y + 1e-9, String(seconds))
      assert.ok(Math.hypot(next.x - last.x, next.y - last.y, next.z - last.z) < 6, String(seconds))
      assert.ok(Math.abs(next.angle - last.angle) < 0.06 && Math.abs(next.tilt - last.tilt) < 0.12, String(seconds))
      last = next
    }
    assert.ok(last.y < -300)
  }
})

void test('the part goes below its tag before it comes to the reader, and it turns over far from the wall', () => {
  for (let seconds = 0; seconds < 2.6; seconds += 0.01) {
    const { y, z, tilt } = tornPose(seconds, 1)
    if (seconds < RIP_TO) assert.equal(z, 0)
    if (z > 1) assert.ok(y < -15, String(seconds))
    // A half of the part has 15 mm, and the card behind it is 1.5 mm away at the start.
    if (Math.abs(tilt) > 0.35) assert.ok(z > 12, `${String(seconds)}: ${String(z)}`)
  }
})
