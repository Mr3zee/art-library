import assert from 'node:assert/strict'
import { test } from 'node:test'
import { t } from '../../../texts/texts.ts'
import { bookWords as books } from '../books/crateWords.ts'
import { canWords as cans } from './crateWords.ts'

void test('the crate of each room counts the things of that room', () => {
  assert.equal(t('crate.tag.will-fall', { things: cans.things(4) }), '4 cans will fall')
  assert.equal(t('crate.tag.will-fall', { things: cans.things(1) }), '1 can will fall')
  assert.equal(t('crate.tag.will-fall', { things: books.things(4) }), '4 books will fall')
  assert.equal(t('crate.tag.no-space', cans.kind), 'No space for this can')
  assert.equal(t('crate.spoken', { ...cans.kind, count: 0, things: cans.things(0) }), 'Crate for cans to give away, empty')
  assert.equal(t('crate.spoken', { ...books.kind, count: 3, things: books.things(3) }), 'Crate for books to give away, 3 books')
})
