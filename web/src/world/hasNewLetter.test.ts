import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allLetters, oneOf } from './hasNewLetter.ts'

void test('new letters count only for a text that has one of them, also as a capital', () => {
  const hasNew = oneOf('ДомİΩ')
  assert.ok(hasNew('Night', 'Мода'))
  assert.ok(hasNew('ДОМ'))
  assert.ok(hasNew('ω'))
  assert.ok(!hasNew('Night train in winter', 'Ива'))
  assert.ok(!hasNew(''))
  assert.ok(!hasNew())
  assert.ok(allLetters())
})
