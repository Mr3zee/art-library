import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inLoads, isStacked, type StandingBook } from './loads.ts'

/** Books that stand side by side from the left edge of a board. */
const row = (count: number, thicknessMm: number, { board = 0, start = 0, area = 'bookcase' } = {}) =>
  Array.from({ length: count }, (_, index) => ({ area, board, row: 'shelf', x: start + index * thicknessMm, book: { thicknessMm } }))
const sizes = (loads: StandingBook[][]) => loads.map((load) => load.length)

void test('the first ten books come one by one', () => {
  assert.deepEqual([0, 9, 10, 200].map(isStacked), [false, false, true, true])
})

void test('a stack has at most 8 books, and it fits into two hands', () => {
  assert.deepEqual(sizes(inLoads(row(20, 10))), [8, 8, 4])
  assert.deepEqual(sizes(inLoads(row(6, 60))), [2, 2, 2])
  // A book that is thicker than two hands goes alone.
  assert.deepEqual(sizes(inLoads(row(2, 200))), [1, 1])
})

void test('the books of a stack stand side by side on one board', () => {
  assert.deepEqual(sizes(inLoads([...row(3, 20), ...row(2, 20, { board: 1 }), ...row(1, 20, { area: 'cart' })])), [3, 2, 1])
  // Another book stands between them.
  assert.deepEqual(sizes(inLoads([...row(2, 20), ...row(2, 20, { start: 70 })])), [2, 2])
})

void test('only the wanted number of stacks leaves', () => {
  assert.deepEqual(sizes(inLoads(row(20, 10), 1)), [8])
  assert.deepEqual(inLoads([], 1), [])
})
