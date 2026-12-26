import assert from 'node:assert/strict'
import { test } from 'node:test'
import { t } from '../../texts/texts.ts'
import { kindIn, thingsIn } from './crateWords.ts'

void test('the crate of each room counts the things of that room', () => {
  assert.equal(t('crate.tag.will-fall', { things: thingsIn('VIDEO', 4) }), '4 cans will fall')
  assert.equal(t('crate.tag.will-fall', { things: thingsIn('GAMES', 1) }), '1 game will fall')
  assert.equal(t('crate.tag.will-fall', { things: thingsIn('BOOKS', 4) }), '4 books will fall')
  assert.equal(t('crate.tag.no-space', kindIn('VIDEO')), 'No space for this can')
  assert.equal(t('crate.spoken', { ...kindIn('VIDEO'), count: 0, things: thingsIn('VIDEO', 0) }), 'Crate for cans to give away, empty')
  assert.equal(t('crate.spoken', { ...kindIn('BOOKS'), count: 3, things: thingsIn('BOOKS', 3) }), 'Crate for books to give away, 3 books')
})
