import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextRuleLines } from './ruleLines.ts'

const [b, c] = [{ id: '1', pattern: 'b.example' }, { id: '2', pattern: 'c.example' }]

void test('a line that the server has no more keeps its place until its motion ends, and a new one comes last', () => {
  const lines = nextRuleLines([{ ...b, state: 'still' }], [c])
  assert.deepEqual(lines, [{ ...b, state: 'leaving' }, { ...c, state: 'new' }])
})

void test('a line that comes back while it leaves stays', () => {
  assert.deepEqual(nextRuleLines([{ ...b, state: 'leaving' }], [b]), [{ ...b, state: 'still' }])
})
