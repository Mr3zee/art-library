import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARDS, copiesFor, FULL_SPEED_MS, speedOf } from './scale/graphicsCard.ts'

void test('a card at its full speed draws each thing as often as the stand-in is slower', () => {
  assert.equal(copiesFor(CARDS['from 2015'], speedOf(FULL_SPEED_MS)), 30)
})

void test('a card that saves power draws each thing less often, so the stand-in keeps its speed', () => {
  assert.equal(copiesFor(30, speedOf(FULL_SPEED_MS * 1.25)), 24)
  assert.equal(copiesFor(1, speedOf(FULL_SPEED_MS * 10)), 1)
})

void test('a card that other programs use is busy', () => {
  assert.equal(speedOf(FULL_SPEED_MS * 1.5).isBusy, false)
  assert.equal(speedOf(FULL_SPEED_MS * 2).isBusy, true)
})
