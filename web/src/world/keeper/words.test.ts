import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stateWord, stepProblem } from './words.ts'

void test('each refused change of the ledger has a sentence', () => {
  const reasons = [null, 'ACCOUNT_IS_ACTIVE', 'OWN_ACCOUNT', 'A_NEW_REASON']
  for (const kind of ['UNCONFIRMED', 'REJECTED', 'NO_CONNECTION']) {
    for (const reason of reasons) assert.match(stepProblem({ kind, reason }, 'bob'), /^[A-Zb].+\.$/)
  }
})

void test('a reader who is on again has other words than a server that is in trouble', () => {
  assert.match(stepProblem({ kind: 'REJECTED', reason: 'ACCOUNT_IS_ACTIVE' }, 'bob'), /^bob can sign in again/)
  assert.doesNotMatch(stepProblem({ kind: 'REJECTED', reason: null }, 'bob'), /bob/)
})

void test('a strip says when its link ends, and an account that is off says only that', () => {
  assert.match(stateWord({ isOwn: false, state: 'ACTIVE', linkExpiresAtMillis: 0 }) ?? '', /^link until \S/)
  assert.equal(stateWord({ isOwn: false, state: 'OFF', linkExpiresAtMillis: 0 }), 'Off')
  assert.equal(stateWord({ isOwn: false, state: 'ACTIVE', linkExpiresAtMillis: null }), null)
})
