import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isInList, patternOf, stepsStatus } from './listWords.ts'
import { openSteps } from './openSteps.ts'

const NONE = { hasKeyCopy: false, isTested: false, isOpen: false, isTestedAgain: false }

void test('an entry with a star is for the domain and all names under it, and an entry without one only for its own', () => {
  const star = [{ pattern: '*.b.example' }]
  assert.ok(isInList('b.example', star))
  assert.ok(isInList('books.b.example', star))
  assert.ok(!isInList('bb.example', star))
  assert.ok(!isInList('books.b.example', [{ pattern: 'b.example' }]))
})

void test('the server gets a domain in small letters and without spaces', () => {
  assert.equal(patternOf('  *.B.Example '), '*.b.example')
})

void test('a new domain has steps until all are done', () => {
  assert.equal(stepsStatus(NONE), '0 of 4 steps')
  assert.deepEqual(openSteps(NONE), NONE)
  const last = { hasKeyCopy: true, isTested: true, isOpen: true, isTestedAgain: false }
  assert.equal(stepsStatus(openSteps(last) ?? NONE), '3 of 4 steps')
  assert.equal(openSteps({ ...last, isTestedAgain: true }), null)
})

void test('an instance that runs already has no steps', () => {
  assert.equal(openSteps({ ...NONE, hasKeyCopy: true, isOpen: true }), null)
  assert.equal(openSteps(null), null)
})
