import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitName, NAME, placeLines } from './nameFit.ts'

/** A letter of a serif type is about half as wide as its size, and a Chinese or Japanese sign is a square. */
const measure = (text: string) => Array.from(text).reduce((sum, letter) => sum + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(letter) ? 1 : 0.52), 0)
const NAMES = ['Bo', 'Kim', 'Olga', 'Александра', 'Maximilian', 'Alexandra Marsh', 'Екатерина Константиновна', '長谷川 千代子', '山田太郎山田太郎山田太郎山田太郎', 'שלומית', 'Donaudampfschifffahrtsgesellschaft', 'Wolfeschlegelsteinhausenbergerdorff the Second of Westernland']

void test('each name stays on its label, in one or two lines', () => {
  for (const name of NAMES) {
    const fitted = fitName(name, measure)
    assert.ok(fitted.lines.length <= 2, name)
    assert.ok(fitted.size >= NAME.smallest && fitted.size <= NAME.largest, name)
    for (const line of fitted.lines) assert.ok(measure(line) * fitted.size <= NAME.width + 0.01, `${name}: ${line}`)
    const reach = Math.max(...placeLines(fitted).map(Math.abs)) + fitted.size / 2
    assert.ok(reach <= NAME.height / 2 + 0.01, name)
  }
})

void test('a short name has the largest type', () => {
  assert.deepEqual(fitName('Kim', measure), { lines: ['Kim'], size: NAME.largest })
})

void test('a name with two words gets two lines when they are larger than one', () => {
  const { lines, size } = fitName('Екатерина Константиновна', measure)
  assert.equal(lines.join(' '), 'Екатерина Константиновна')
  assert.equal(lines.length, 2)
  assert.ok(size > NAME.smallest + 0.3, String(size))
  assert.ok(size > NAME.width / measure('Екатерина Константиновна'))
})

void test('nothing is lost from a name that has space', () => {
  for (const name of NAMES.slice(0, 8)) assert.equal(fitName(name, measure).lines.join('').replaceAll(' ', ''), name.replaceAll(' ', ''))
})

void test('only a name that is too long for the smallest type ends with an ellipsis', () => {
  const { lines, size } = fitName('A'.repeat(20) + ' ' + 'B'.repeat(39), measure)
  assert.equal(size, NAME.smallest)
  assert.ok(lines.at(-1)?.endsWith('…'))
})
