import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitText, planTent, TENT } from './fitText.ts'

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

void test('the card of a friend grows with its texts, and its letters keep their size', () => {
  const small = planTent('Kim', 'kim@b.example', false, measure)
  assert.equal(small.width, TENT.width.least)
  const large = planTent('Kim', 'kim.the.reader@library.example', true, measure)
  assert.ok(large.width > small.width && large.height > small.height)
  for (const { name, address } of [small, large]) assert.deepEqual([name.size, address.size], [TENT.name, TENT.address])
})

void test('the card never gets larger than its place, and the address is complete', () => {
  const address = `${'k'.repeat(64)}@${'long-name.'.repeat(24)}example`
  const plan = planTent('A name with many words that nobody can say in one breath', address, true, measure)
  assert.ok(plan.width <= TENT.width.most && plan.height <= TENT.height + 0.01)
  assert.equal(plan.address.lines.join(''), address)
})
