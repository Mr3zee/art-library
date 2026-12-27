import assert from 'node:assert/strict'
import { test } from 'node:test'
import { orderLetters } from './letterOrder.ts'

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
