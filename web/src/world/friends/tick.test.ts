import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tickOf } from './tick.ts'

const NAMES = ['ratings', 'dates', 'reviews', 'wishlist', 'progress', 'BOOKS', 'VIDEO', 'GAMES']

void test('each box has its own tick, and it is the same each time', () => {
  const lines = NAMES.map((name) => tickOf(name).line)
  assert.equal(new Set(lines).size, NAMES.length)
  assert.deepEqual(NAMES.map((name) => tickOf(name).line), lines)
})

void test('a tick begins in its box, goes down, and comes out at the upper right', () => {
  for (const name of NAMES) {
    const numbers = [...tickOf(name).line.matchAll(/-?[\d.]+/g)].map(Number)
    const [startX = 0, startY = 0] = numbers
    const [lowX = 0, lowY = 0] = numbers.slice(6)
    const [endX = 0, endY = 0] = numbers.slice(-2)
    assert.ok(startX > 2.5 && startX < lowX && lowX < endX, name)
    assert.ok(startY > 3.5 && startY < lowY && lowY < 17.5, name)
    assert.ok(endY < 3.5 && endX > 16.5, name)
  }
})
