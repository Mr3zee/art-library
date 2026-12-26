import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildTornHalf, poseOfHalf } from './tornLabel.ts'

void test('the torn edges of the two halves meet, and they are uneven', () => {
  const [width, height] = [86, 14]
  const edgeOf = (side: 'left' | 'right') => {
    const position = buildTornHalf(width, height, side, 3).getAttribute('position')
    const middle = width * (side === 'left' ? 0.25 : 0.75)
    // The last of the plain columns is the edge.
    return Array.from({ length: position.count / 11 / 2 }, (_, row) => position.getX(row * 11 + 8) + middle)
  }
  const [left, right] = [edgeOf('left'), edgeOf('right')]
  left.forEach((x, row) => { assert.ok(Math.abs(x - (right[row] ?? 0)) < 1e-3) })
  assert.ok(Math.max(...left) - Math.min(...left) > 1.5)
})

void test('a half starts at its place, never jumps, and always goes down', () => {
  for (const side of ['left', 'right'] as const) {
    let last = poseOfHalf(side, 0)
    assert.ok(Math.abs(last.x) < 1e-9 && Math.abs(last.y) < 1e-9 && Math.abs(last.angle) < 1e-9 && Math.abs(last.tilt) < 1e-9)
    for (let time = 1 / 60; time < 2; time += 1 / 60) {
      const next = poseOfHalf(side, time)
      assert.ok(next.y >= last.y - 1e-9)
      assert.ok(Math.abs(next.x - last.x) < 9 && Math.abs(next.angle - last.angle) < 0.09 && Math.abs(next.tilt - last.tilt) < 0.14)
      last = next
    }
  }
})
