import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BookcaseView } from 'art-library-client'
import { findMoved, findNeighbor } from './library.ts'

const row = (id: string, ...boards: [string, number][][]) => ({
  id,
  name: id,
  boards: Math.max(1, boards.length),
  books: boards.flatMap((books, board) => books.map(([itemId, offsetMm]) => ({ board, offsetMm, leanDegrees: 0, book: { itemId, caseNumber: 0 } }))),
})
const view = (shelves: ReturnType<typeof row>[], cart = row('cart')) => ({ shelves, cart }) as unknown as BookcaseView

const library = view([row('a', [['a1', 0], ['a2', 30], ['a3', 60]], [['a4', 0]]), row('empty'), row('b', [['b1', 0], ['b2', 55]])], row('cart', [['c1', 20]]))

void test('the arrows go along a shelf and to the nearest book of the next board', () => {
  assert.equal(findNeighbor(library, 'a2', 'right'), 'a3')
  assert.equal(findNeighbor(library, 'a3', 'right'), 'a4')
  assert.equal(findNeighbor(library, 'a1', 'left'), null)
  assert.equal(findNeighbor(library, 'a2', 'end'), 'a4')
  assert.equal(findNeighbor(library, 'a4', 'home'), 'a1')
  assert.equal(findNeighbor(library, 'a3', 'down'), 'a4')
  assert.equal(findNeighbor(library, 'a4', 'down'), 'b1')
  assert.equal(findNeighbor(library, 'b2', 'down'), 'c1')
  assert.equal(findNeighbor(library, 'c1', 'down'), null)
  assert.equal(findNeighbor(library, 'nothing', 'down'), null)
})

void test('finds the book that changed its row', () => {
  const [a, empty] = library.shelves
  const after = view([a, empty, row('b', [['b1', 0]])] as never[], row('cart', [['c1', 20], ['b2', 60]]))
  assert.equal(findMoved(library, after), 'b2')
  assert.equal(findMoved(library, library), null)
})
