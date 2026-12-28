import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BookcaseView } from 'art-library-client'
import { crossedTrayIn, newTrayIn, withNewTray } from './newTray.ts'

/** A wishlist as text: each word is a tray, and each letter is a thing. A `-` is an empty tray. */
const wishlist = (text: string, more: object = {}) => {
  const trays = text.split(' ')
  const books = trays.flatMap((tray, board) => (tray.match(/[a-z]/g) ?? []).map((itemId) => ({ book: { itemId }, board })))
  return { cart: { books, boards: trays.length }, heldItemId: null, lastPlaced: null, ...more } as unknown as BookcaseView
}
const placed = (itemId: string) => ({ lastPlaced: { itemId } })
const textOf = ({ cart }: BookcaseView) => Array.from({ length: cart.boards }, (_, tray) => cart.books.filter(({ board }) => board === tray).map(({ book }) => book.itemId).join('') || '-').join(' ')

void test('finds the new tray between two full ones', () => {
  assert.equal(newTrayIn(wishlist('abc def'), wishlist('xab c def', placed('x'))), 1)
  assert.equal(newTrayIn(wishlist('abc def ghi'), wishlist('abc xde f ghi', placed('x'))), 2)
  // The new thing itself is alone on the new tray.
  assert.equal(newTrayIn(wishlist('abc def'), wishlist('abc x def', placed('x'))), 1)
  // The thing was on another tray of the wheel before.
  assert.equal(newTrayIn(wishlist('abc def ghi'), wishlist('iab c def gh', placed('i'))), 1)
})

void test('a tray at the end isn\'t between two others, and most changes have no new tray', () => {
  for (const [before, after] of [['abc', 'xab c'], ['abc de', 'xab cde'], ['abc def', 'ab def'], ['abc def', 'abc xdef'], ['a - b', 'a - b'], ['', 'x'], ['abc def', 'fed cba']] as const) {
    assert.equal(newTrayIn(wishlist(before), wishlist(after, placed('x'))), null, `${before} > ${after}`)
  }
})

void test('the new tray comes in empty, and then one thing crosses to it', () => {
  const before = wishlist('abc def')
  const after = wishlist('xab c def', placed('x'))
  const between = withNewTray(before, 1)
  assert.equal(textOf(between), 'abc - def')
  assert.equal(textOf(before), 'abc def')
  assert.equal(newTrayIn(between, after), null)
  assert.equal(crossedTrayIn(between, after), 1)
  assert.equal(crossedTrayIn(wishlist('abc de'), wishlist('xab cde', placed('x'))), 1)
  assert.equal(crossedTrayIn(wishlist('abc de'), wishlist('ab de')), null)
  assert.equal(crossedTrayIn(wishlist('abc def'), wishlist('fed cba')), null)
})
