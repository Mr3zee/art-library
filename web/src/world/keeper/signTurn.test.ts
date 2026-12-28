import assert from 'node:assert/strict'
import { test } from 'node:test'
import { goalOf, modeAt, MODES } from './signTurn.ts'

void test('each of the two other modes is one half of the sign away', () => {
  for (const mode of MODES) assert.deepEqual(new Set([mode, modeAt('left', mode), modeAt('right', mode)]), new Set(MODES))
})

void test('the first motion stops halfway, and the second one brings the new side to the front', () => {
  for (const mode of MODES) for (const half of ['left', 'right'] as const) {
    const [start, next] = [goalOf(0, mode, null), modeAt(half, mode)]
    const halfway = goalOf(start, mode, next)
    assert.equal(halfway - start, half === 'right' ? 1 : -1)
    assert.equal(goalOf(halfway, next, null) - halfway, halfway - start)
    assert.equal(goalOf(halfway, mode, null), start, 'without the second motion, it turns back')
  }
})

void test('a sign that another tab changed takes the shorter way', () => {
  for (const from of [-7, -2, 0, 3, 14]) for (const mode of MODES) assert.ok(Math.abs(goalOf(from, mode, null) - from) <= MODES.length)
})
