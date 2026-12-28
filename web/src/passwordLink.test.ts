import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forgetPasswordLink, hasPasswordLink, readPasswordLink, takeLinkFromAddress } from './passwordLink.ts'

/** Opens an address. @returns the addresses that the page wrote into the address bar */
function open(pathname: string, search: string, hash: string): string[] {
  const written: string[] = []
  takeLinkFromAddress({ pathname, search, hash }, { replaceState: (state, _title, url) => {
    assert.equal(state, null)
    written.push(String(url))
  } })
  return written
}

void test('the page takes the secret of a password link out of the address bar', () => {
  assert.deepEqual(open('/password', '', '#code=secret'), ['/'])
  assert.equal(readPasswordLink(), '#code=secret')
  forgetPasswordLink()
  assert.equal(hasPasswordLink(), false)
  assert.equal(readPasswordLink(), '')
})

void test('a password link without its secret opens the card too, so the reader learns that it isn’t complete', () => {
  assert.deepEqual(open('/password', '?language=test', ''), ['/?language=test'])
  assert.equal(hasPasswordLink(), true)
  forgetPasswordLink()
})

void test('no other address changes', () => {
  for (const path of ['/', '/passwords', '/password/x']) assert.deepEqual(open(path, '', '#code=secret'), [])
  assert.equal(hasPasswordLink(), false)
})
