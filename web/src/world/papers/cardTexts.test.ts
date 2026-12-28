import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hintOf } from './cardTexts.ts'

const empty = { kind: 'SIGN_IN', isFirstRun: false, isExpired: false, hasLostName: false, isPasswordSet: false, demo: null }
const demo = { userName: 'reader', password: 'a-demo-password' }

void test('only the demo data shows the account of the demo, and only on an empty card for the sign-in', () => {
  assert.equal(hintOf(empty), '')
  assert.equal(hintOf({ ...empty, demo }), 'To look around: reader, a-demo-password')
  for (const other of [{ isExpired: true }, { kind: 'REGISTER' }, { kind: 'PASSWORD' }, { kind: 'REGISTER', isFirstRun: true }]) {
    assert.ok(!hintOf({ ...empty, demo, ...other }).includes(demo.password))
  }
})
