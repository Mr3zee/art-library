import assert from 'node:assert/strict'
import { test } from 'node:test'
import { quartersOf, ringFill, wholeOf, type Quarters } from './ratingRing.ts'

function partsOf(path: string) {
  const [startX, startY, radius, , , isLarge, isClockwise, endX, endY] = path.split(' ').map(Number).filter((value) => !Number.isNaN(value))
  return { start: [startX, startY], radius, isLarge, isClockwise, end: [endX, endY] }
}

void test('the ring starts at the top and goes clockwise', () => {
  const ends: Record<1 | 2 | 3, [number, number]> = { 1: [2, 0], 2: [0, 2], 3: [-2, 0] }
  for (const quarters of [1, 2, 3] as const) {
    const { start, radius, isLarge, isClockwise, end } = partsOf(ringFill(quarters, 2))
    assert.deepEqual(start, [0, -2])
    assert.equal(radius, 2)
    // On a canvas and in an SVG picture, Y goes down. So this direction is clockwise.
    assert.equal(isClockwise, 1)
    assert.equal(isLarge, quarters === 3 ? 1 : 0)
    assert.deepEqual(end, ends[quarters])
  }
})

void test('a whole rating has an empty ring', () => {
  assert.equal(ringFill(0, 2), '')
})

void test('each rating has its number and its quarters', () => {
  const texts = Array.from({ length: 37 }, (_, index) => ({ quarters: index + 4 })).map((rating) => wholeOf(rating) + quartersOf(rating) / 4)
  assert.deepEqual(texts, Array.from({ length: 37 }, (_, index) => 1 + index / 4))
  const fills = new Set(([0, 1, 2, 3] as Quarters[]).map((quarters) => ringFill(quarters, 1)))
  assert.equal(fills.size, 4)
})
