import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIBRARY_CARD } from './libraryCardForm.ts'
import { linesOf } from './libraryCardText.ts'

const HOME = { name: 'Home', domain: null, ownAddress: null, endpoint: null, endpointsVersion: null, proxy: null }
const FULL = { name: 'Home', domain: 'books.example.org', ownAddress: 'ann@books.example.org', endpoint: 'books.example.org:8443', endpointsVersion: 2, proxy: 'NOT_TRUSTED' }
const namesOf = (card: typeof HOME | typeof FULL) => linesOf(card, '1.2.3').map(({ name }) => name)

void test('a library without a domain has no address and nothing to copy', () => {
  assert.deepEqual(namesOf(HOME), ['name', 'version', 'back'])
})

void test('the card has the address, the endpoint with its number, and the words for a problem with the proxy', () => {
  const lines = new Map(linesOf(FULL, '1.2.3').map(({ name, text }) => [name, text]))
  assert.equal(lines.get('address'), '@books.example.org')
  assert.match(lines.get('own') ?? '', /ann@books\.example\.org/)
  assert.match(lines.get('endpoint') ?? '', /books\.example\.org:8443, endpoint 2/)
  assert.match(lines.get('proxy') ?? '', /GATEWAY_TRUSTED_PROXIES/)
  assert.match(lines.get('version') ?? '', /1\.2\.3/)
  assert.deepEqual(namesOf({ ...FULL, proxy: 'NO_PROBLEM' }).includes('proxy'), false)
})

void test('no line is on another one, and none goes over the edge of the card', () => {
  const lines = linesOf(FULL, '1.2.3')
  for (const line of lines) {
    assert.ok(line.left >= 0 && line.left + line.width <= LIBRARY_CARD.width && line.top + line.height <= LIBRARY_CARD.height, line.name)
    for (const other of lines) {
      if (other === line) continue
      const isApart = line.top + line.height <= other.top + 0.01 || other.top + other.height <= line.top + 0.01 || line.left + line.width <= other.left || other.left + other.width <= line.left
      assert.ok(isApart, `${line.name} is on ${other.name}`)
    }
  }
})
