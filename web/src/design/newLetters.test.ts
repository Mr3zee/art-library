import assert from 'node:assert/strict'
import { test } from 'node:test'
import { takeNewLetters } from './newLetters.ts'

void test('a text asks for each letter one time, and basic Latin letters, emoji, and known letters ask for nothing', () => {
  assert.equal(takeNewLetters('The Café at Night – 1984’s “best”'), '')
  assert.equal(takeNewLetters('🚀'), '')
  assert.equal(takeNewLetters('Дом, мода'), 'Домда')
  assert.equal(takeNewLetters('Мода Ωδή'), 'МΩδή')
  assert.equal(takeNewLetters('Мода Ωδή'), '')
})
