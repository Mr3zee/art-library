import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WHEEL } from './wheelShape.ts'

void test('the wheel is above the paper while the foot of the stamp stands on it', () => {
  assert.ok(WHEEL.z - WHEEL.rim >= 1)
})
