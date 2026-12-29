import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextOrder, orderLetters } from './letterOrder.ts'

const letters = (...ids: string[]) => ids.map((id) => ({ id, isRead: id.startsWith('read') }))

void test('the letters that nobody opened are in front, and the oldest one is the first of each group', () => {
  assert.deepEqual(orderLetters([], letters('read a', 'b', 'read c', 'd')), ['b', 'd', 'read a', 'read c'])
})

void test('a new letter goes behind the unopened ones and in front of the opened ones', () => {
  assert.deepEqual(orderLetters(['a', 'read b'], letters('a', 'read b', 'new')), ['a', 'new', 'read b'])
})

void test('an opened letter that the reader puts back is the last one, so the reader reaches each of them', () => {
  assert.deepEqual(orderLetters(['read b', 'read c', 'read a'], letters('read a', 'read b', 'read c')), ['read b', 'read c', 'read a'])
})

void test('a letter that is gone leaves no place', () => {
  assert.deepEqual(orderLetters(['a', 'b'], letters('b')), ['b'])
})

void test('the first order is the same, whichever answer of the server is the first', () => {
  const start = { ids: [], isSettled: false }
  const all = letters('old', 'friend', 'lock')
  const friendsFirst = nextOrder(nextOrder(start, letters('friend', 'lock'), false), all, true)
  const accountFirst = nextOrder(nextOrder(start, letters('old'), false), all, true)
  assert.deepEqual(friendsFirst.ids, ['old', 'friend', 'lock'])
  assert.deepEqual(accountFirst, friendsFirst)
  assert.deepEqual(nextOrder(friendsFirst, [], false), start)
  // From now on, a letter keeps its place.
  assert.deepEqual(nextOrder(friendsFirst, letters('new', 'old', 'friend', 'lock'), true).ids, ['old', 'friend', 'lock', 'new'])
})
