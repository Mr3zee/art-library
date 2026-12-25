import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tagOf } from './keyTag.ts'

void test('the tag names the first cause: a refused key, a missing copy, and then the proxy', () => {
  const all = { isKeyRefused: true, isCopyMissing: true, hasProxyProblem: true }
  assert.equal(tagOf(all), 'KEY_REFUSED')
  assert.equal(tagOf({ ...all, isKeyRefused: false }), 'NO_KEY_COPY')
  assert.equal(tagOf({ ...all, isKeyRefused: false, isCopyMissing: false }), 'PROXY_PROBLEM')
  assert.equal(tagOf({ isKeyRefused: false, isCopyMissing: false, hasProxyProblem: false }), 'NOTHING')
})
