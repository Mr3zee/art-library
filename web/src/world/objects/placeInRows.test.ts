import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeInRows } from './placeInRows.ts'

void test('papers of one size stand in complete rows', () => {
  const { places, width, height } = placeInRows(Array.from({ length: 5 }, () => ({ width: 30, height: 10 })), 70)
  assert.deepEqual(places.map(({ left, top }) => [left, top]), [[0, 0], [30, 0], [0, 10], [30, 10], [0, 20]])
  assert.deepEqual([width, height], [60, 30])
})

void test('one large paper doesn\'t make the space of the small ones larger, and no paper covers another one', () => {
  const papers = [...Array.from({ length: 10 }, () => ({ width: 24, height: 10 })), { width: 96, height: 35 }]
  const { places, width, height } = placeInRows(papers, 4096)
  assert.deepEqual([width, height], [336, 35])
  for (const [index, a] of places.entries()) {
    for (const b of places.slice(index + 1)) assert.ok(a.left + a.width <= b.left || b.left + b.width <= a.left || a.top + a.height <= b.top || b.top + b.height <= a.top)
  }
})

void test('without papers, the picture is empty', () => {
  assert.deepEqual(placeInRows([], 4096), { places: [], width: 0, height: 0 })
})
