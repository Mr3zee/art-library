import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AddressCardView, InviteLinkView } from 'art-library-client'
import { CASES, caseOf, letterLooks, looksOf } from './rowLooks.ts'

const compare = new Intl.Collator('en').compare
const card = (id: string, displayName: string | null, condition = 'OPEN') => ({ id, address: `${id}@b.example`, displayName, condition }) as unknown as AddressCardView
const invite = (id: string, createdAtMillis: number, isUsed = false) => ({ id, createdAtMillis, hint: `k${id}`, isUsed }) as unknown as InviteLinkView
const looks = (cards: AddressCardView[], invites: InviteLinkView[] = []) => looksOf(cards, invites, ({ hint }) => `…${hint ?? ''}`, compare)

void test('the row has the friends by name, a sent request at its address, and then the newest invite', () => {
  const row = looks([card('kim', 'Kim'), card('ana', 'Ana'), card('lou', null, 'SENT'), card('bo', null)], [invite('1', 100), invite('2', 200)])
  assert.deepEqual(row.map(({ name }) => name), ['Ana', 'bo', 'Kim', 'lou@b.example', '…k2', '…k1'])
})

void test('only a sent request is in pencil, and only a library that isn\'t open is gray', () => {
  const row = looks(['OPEN', 'SENT', 'WAITING', 'PAUSED', 'NOT_AVAILABLE', 'NEW_LOCK', 'FROM_A_NEWER_VERSION'].map((condition, at) => card(String(at), `Friend ${String(at)}`, condition)))
  const of = (condition: number) => row.find(({ id }) => id === String(condition))
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((at) => of(at)?.isPencil), [false, true, false, false, false, false, false])
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((at) => of(at)?.isGray), [false, false, true, true, true, false, true])
})

void test('an address keeps its color, and forty friends have all colors', () => {
  assert.equal(caseOf('Kim@B.example'), caseOf('kim@b.example'))
  assert.equal(new Set(Array.from({ length: 40 }, (_, at) => caseOf(`friend${String(at)}@b.example`))).size, CASES.length)
})

void test('two friends with the same name stand beside each other, always in the same order', () => {
  const [one, two] = [card('a1', 'Sam'), card('b2', 'Sam')]
  assert.deepEqual(looks([two, one]).map(({ id }) => id), looks([one, two]).map(({ id }) => id))
})

void test('a request shows no name and no word, and each other letter has its word on the band', () => {
  const letters = [{ id: 'r', kind: 'REQUEST', isNew: true }, { id: 'l', kind: 'NEW_LOCK', isNew: false }]
  assert.deepEqual(letterLooks(letters, (kind) => `word of ${kind}`).map(({ id, name, letter }) => ({ id, name, letter })), [
    { id: 'letter r', name: '', letter: { isRequest: true, isNew: true } },
    { id: 'letter l', name: 'word of NEW_LOCK', letter: { isRequest: false, isNew: false } },
  ])
})
