import type { CrateBookView } from 'art-library-client'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { t } from '../../../texts/texts.ts'
import { allThings } from '../../objects/crateMixes.ts'
import { thingsOf } from '../../objects/crateWords.ts'
import { bookWords as books } from '../books/crateWords.ts'
import { canWords as cans } from './crateWords.ts'

void test('the crate of each room counts the things of that room', () => {
  assert.equal(t('crate.tag.will-fall', { things: books.things(4, 0) }), '4 books will fall')
  assert.equal(t('crate.tag.no-space', cans.kind), 'No space for this can')
  assert.equal(t('crate.spoken', { ...cans.kind, count: 0, things: cans.things(0, 0) }), 'Crate for cans to give away, empty')
  assert.equal(t('crate.spoken', { ...books.kind, count: 3, things: books.things(3, 0) }), 'Crate for books to give away, 3 books')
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
