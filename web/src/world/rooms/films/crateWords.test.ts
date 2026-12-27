import type { CrateBookView } from 'art-library-client'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { t } from '../../../texts/texts.ts'
import { allThings } from '../../objects/crateMixes.ts'
import { thingsOf, wordOf } from '../../objects/crateWords.ts'
import { bookWords as books } from '../books/crateWords.ts'
import { canWords as cans } from './crateWords.ts'

void test('the crate of each room counts the things of that room', () => {
  assert.equal(t('crate.tag.will-fall', { things: books.things(4, 0) }), '4 books will fall')
  assert.equal(t('crate.spoken', { ...cans.kind, count: 0, things: cans.things(0, 0) }), 'Crate for cans and cases to give away, empty')
  assert.equal(t('crate.full.spoken', { ...cans.kind, things: cans.things(4, 1) }), 'Crate for cans and cases to give away, full, 3 cans and 1 case')
  assert.equal(t('crate.nothing.spoken', cans.kind), 'The crate is empty. Lift a can or a case with Space, and press Delete to give it away.')
  assert.equal(t('crate.spoken', { ...books.kind, count: 3, things: books.things(3, 0) }), 'Crate for books to give away, 3 books')
})

void test('a text about one thing says can, case, or book', () => {
  const [can, inCase, book] = [wordOf(cans, false), wordOf(cans, true), wordOf(books, false)]
  assert.deepEqual([can, inCase, book].map((word) => t('crate.tag.no-space', word)), ['No space for this can', 'No space for this case', 'No space for this book'])
  assert.deepEqual([can, inCase, book].map((word) => t('crate.strip.book-gone', word)), ['The can is gone for good.', 'The case is gone for good.', 'The book is gone for good.'])
  assert.match(t('film.papers.lost', { thing: 'other' }), /^The can doesn’t open now\. Check/)
  assert.match(t('film.papers.lost', { thing: 'case' }), /^The case doesn’t open now\. Check/)
})

void test('after a fall that was not saved, the crate says what is still in it', () => {
  const kept = (count: number, cases: number, words = cans) => t('crate.not-emptied.spoken', { count, things: words.things(count, cases) })
  assert.equal(kept(1, 0), 'The floor closed again. 1 can is still in the crate.')
  assert.equal(kept(1, 1), 'The floor closed again. 1 case is still in the crate.')
  assert.equal(kept(3, 1), 'The floor closed again. 2 cans and 1 case are still in the crate.')
  assert.equal(kept(3, 0, books), 'The floor closed again. 3 books are still in the crate.')
})

void test('the crate of the films names its cans and its cases, each with its own number', () => {
  const willFall = (count: number, cases: number) => t('crate.tag.will-fall', { things: cans.things(count, cases) })
  for (const [count, cases, words] of [
    [1, 0, '1 can will fall'], [4, 0, '4 cans will fall'], [1, 1, '1 case will fall'], [2, 2, '2 cases will fall'],
    [2, 1, '1 can and 1 case will fall'], [3, 1, '2 cans and 1 case will fall'], [3, 2, '1 can and 2 cases will fall'], [4, 2, '2 cans and 2 cases will fall'],
  ] as const) assert.equal(willFall(count, cases), words)
})

void test('the tag has a picture for each mix of cans and cases', () => {
  const all = allThings(cans)
  assert.equal(new Set(all).size, all.length)
  for (let count = 1; count <= cans.most; count++) for (let cases = 0; cases <= count; cases++) assert.ok(all.includes(cans.things(count, cases)))
  assert.deepEqual(allThings(books).slice(0, 2), ['1 book', '2 books'])
})

void test('a case in the crate is a case, and the things that stay in the crate do not count', () => {
  const crated = (['a', 'b', 'c'] as const).map((itemId) => ({ book: { itemId, case: itemId === 'c' ? {} : null } })) as unknown as CrateBookView[]
  assert.equal(thingsOf(cans, ['a', 'b', 'c'], crated), '2 cans and 1 case')
  assert.equal(thingsOf(cans, ['c'], crated), '1 case')
  assert.equal(thingsOf(cans, ['a'], crated), '1 can')
})
