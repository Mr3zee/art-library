import assert from 'node:assert/strict'
import { test } from 'node:test'
import { breakingAt, BREAKING_SECONDS } from './breakingTime.ts'

void test('the seal breaks before the flap opens, and the reader sees the empty envelope before it goes', () => {
  assert.deepEqual(breakingAt(0), { crack: 0, open: 0, out: 1 })
  let still = 0
  for (let seconds = 0; seconds <= BREAKING_SECONDS; seconds += 0.01) {
    const { crack, open, out } = breakingAt(seconds)
    if (open > 0) assert.equal(crack, 1)
    if (out < 1) assert.equal(open, 1)
    if (open === 1 && out === 1) still += 0.01
  }
  assert.ok(still > 0.4, `The reader sees the empty envelope for ${String(still)} s.`)
  assert.deepEqual(breakingAt(BREAKING_SECONDS), { crack: 1, open: 1, out: 0 })
})
