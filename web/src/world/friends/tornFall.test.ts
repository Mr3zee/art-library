import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fallOf } from './TornCard3D.ts'

const HEIGHT = 150
const TIMES = Array.from({ length: 121 }, (_, index) => index / 60)

void test('the two halves of a torn paper never go over each other', () => {
  for (const seconds of TIMES) {
    const [left, right] = [fallOf('left', seconds, HEIGHT), fallOf('right', seconds, HEIGHT)]
    // The torn edge goes through the middle of the paper, and it turns with its half.
    for (const down of [-HEIGHT / 2, 0, HEIGHT / 2]) {
      assert.ok(left.x - down * Math.sin(left.angle) <= 1e-6, `the left half at ${seconds.toFixed(2)} s`)
      assert.ok(right.x - down * Math.sin(right.angle) >= -1e-6, `the right half at ${seconds.toFixed(2)} s`)
    }
  }
})

void test('the halves fall faster and faster in the air, each in its own way, and without a jump', () => {
  const ways = (['left', 'right'] as const).map((side) => TIMES.map((seconds) => fallOf(side, seconds, HEIGHT)))
  for (const way of ways) {
    const steps = way.slice(1).map(({ y }, index) => y - (way[index]?.y ?? 0))
    assert.ok(steps.every((step, index) => step >= (steps[index - 1] ?? 0) - 1e-9))
    assert.ok(way.slice(1).every(({ x, angle }, index) => Math.abs(x - (way[index]?.x ?? 0)) < 3 && Math.abs(angle - (way[index]?.angle ?? 0)) < 0.05))
  }
  const [left = [], right = []] = ways
  assert.ok(left.some(({ angle }, index) => Math.abs(angle + (right[index]?.angle ?? 0)) > 0.1))
})
