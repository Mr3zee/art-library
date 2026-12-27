import assert from 'node:assert/strict'
import { test } from 'node:test'
import { breakLines, directionOf, shareForWords, shorten } from './textFit.ts'

const measure = (text: string) => Array.from(text).length

void test('breaks a title into lines of a similar length', () => {
  assert.deepEqual(breakLines('The Fellowship of the Ring', 22, 2, measure), ['The Fellowship', 'of the Ring'])
  assert.deepEqual(breakLines('Dune', 22, 2, measure), ['Dune'])
  assert.deepEqual(breakLines('one two three four five six', 9, 2, measure), ['one two', 'three fo…'])
})

void test('ends a line between two Chinese or Japanese signs only on request, and never before a long mark', () => {
  assert.deepEqual(breakLines('ノルウェーの森', 4, 2, measure), ['ノルウ…'])
  assert.deepEqual(breakLines('ノルウェーの森', 4, 2, measure, true), ['ノルウ', 'ェーの森'])
  assert.deepEqual(breakLines('雪国 Dune 夜', 5, 2, measure, true), ['雪国', 'Dune…'])
})

void test('makes a title smaller for its longest word, and not for a short one or for signs that can be on two lines', () => {
  assert.equal(shareForWords('Мастер и Маргарита', 8, 0.6, measure), 8 / 9)
  assert.equal(shareForWords('Мастер и Маргарита', 3, 0.6, measure), 0.6)
  assert.equal(shareForWords('Dune', 8, 0.6, measure), 1)
  assert.equal(shareForWords('銀河鉄道の夜銀河鉄道の夜', 8, 0.6, measure), 1)
})

void test('never cuts a letter that has several characters', () => {
  assert.equal(shorten('👩‍🚀👩‍🚀👩‍🚀👩‍🚀', 7, measure), '👩‍🚀👩‍🚀…')
  assert.equal(shorten('Short', 5, measure), 'Short')
})

void test('finds the direction of each script', () => {
  assert.equal(directionOf('«ספר» A'), 'rtl')
  assert.equal(directionOf('1984 النبي'), 'rtl')
  assert.equal(directionOf('三体'), 'ltr')
  assert.equal(directionOf('🎈 42'), 'ltr')
})
