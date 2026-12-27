import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chooseSteps, pack } from './frames.ts'

void test('the frames of a motion never lie on each other on their sheet', () => {
  const sizes = Array.from({ length: 64 }, (_, index) => ({ width: index === 0 ? 960 : 20 + ((index * 137) % 700), height: index === 0 ? 540 : 10 + ((index * 91) % 500) }))
  const { places, width, height } = pack(sizes)
  const boxes = sizes.map((size, index) => ({ ...size, left: places[index]?.left ?? -1, top: places[index]?.top ?? -1 }))
  assert.ok(boxes.every((box) => box.left >= 0 && box.top >= 0 && box.left + box.width <= width && box.top + box.height <= height))
  assert.ok(boxes.every((a, at) => boxes.slice(at + 1).every((b) => a.left + a.width <= b.left || b.left + b.width <= a.left || a.top + a.height <= b.top || b.top + b.height <= a.top)))
  // A WebP has at most 16383 pixels in each direction.
  assert.ok(width < 16_000 && height < 16_000, `${String(width)} x ${String(height)}`)
})

void test('the steps of a motion have equal times, from the first picture to the last one', () => {
  assert.deepEqual(chooseSteps(Array.from({ length: 19 }, () => 50), 10), [0, 2, 4, 6, 8, 10, 12, 14, 16, 18])
  assert.deepEqual(chooseSteps([50, 200, 50, 1400], 7), [0, 1, 1, 1, 1, 2, 3], 'A picture that stays has more steps.')
  assert.deepEqual(chooseSteps([1400], 1), [0])
})
