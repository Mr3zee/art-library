import assert from 'node:assert/strict'
import { test } from 'node:test'
import { oldLinks } from './useOldLinks.ts'

const reader = (linkExpiresAtMillis: number | null, state = 'ACTIVE') => ({ id: 'bob', state, linkExpiresAtMillis })
const due = new Map([['bob', 5]])

void test('a link is too old only when its time is over and the server has it no more', () => {
  assert.deepEqual([...oldLinks([reader(null)], due)], [['bob', 5]])
  assert.equal(oldLinks([reader(5)], due).size, 0, 'The clock of the computer alone ended a link.')
  assert.equal(oldLinks([reader(null)], new Map()).size, 0, 'A link that somebody used looks too old.')
})

void test('an account that is off says only that', () => {
  assert.equal(oldLinks([reader(null, 'OFF')], due).size, 0)
})
