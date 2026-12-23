import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARD_LIMIT, cardsFor, countLines } from './pile.ts'

void test('a short list has one card for each book', () => {
  assert.deepEqual([0, 1, 7].map((books) => cardsFor(books, 7)), [0, 1, 7])
})

void test('a long list fills the pile only at its end', () => {
  assert.equal(cardsFor(1, 200), 1)
  assert.equal(cardsFor(199, 200), CARD_LIMIT - 1)
  assert.equal(cardsFor(200, 200), CARD_LIMIT)
})

void test('counts the lines without the blank ones', () => {
  assert.equal(countLines(' \n9780142410370\n\n9780141182803, 9780141439846;\n'), 3)
})
