import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitText } from './fitText.ts'

const measure = (text: string) => text.length * 0.6
const paper = { width: 110, height: 16, size: 9, line: 1.15 }

void test('a short address stays in one line with the full size', () => {
  assert.deepEqual(fitText('kim@b.example', paper, measure), { lines: ['kim@b.example'], size: 9 })
})

void test('an address is never cut, and each line fits', () => {
  for (const address of [`${'k'.repeat(64)}@${'long-name.'.repeat(24)}example`, 'x'.repeat(300), 'Анна Каренина@b.example']) {
    const { lines, size } = fitText(address, paper, measure)
    assert.equal(lines.join('').replaceAll(' ', ''), address.replaceAll(' ', ''))
    assert.ok(lines.length * size * paper.line <= paper.height)
    for (const line of lines) assert.ok(measure(line) * size <= paper.width + 0.001, line)
  }
})

void test('an address goes on in the next line after a dot or the at sign', () => {
  const { lines } = fitText('kim.the.reader@library.of.the.town.example', { ...paper, height: 24 }, measure)
  assert.ok(lines.length > 1)
  assert.ok(lines.slice(0, -1).every((line) => /[@.]$/.test(line)))
})
