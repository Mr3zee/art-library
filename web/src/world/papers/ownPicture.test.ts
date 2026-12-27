import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitInto } from './ownPicture.ts'

void test('a large picture gets smaller and keeps its proportions', () => {
  assert.deepEqual(fitInto(4000, 6000, 2000), { width: 1333, height: 2000 })
  assert.deepEqual(fitInto(8000, 2000, 2000), { width: 2000, height: 500 })
})

void test('a small picture never gets larger', () => {
  assert.deepEqual(fitInto(40, 60, 2000), { width: 40, height: 60 })
  assert.deepEqual(fitInto(2000, 2000, 2000), { width: 2000, height: 2000 })
})

void test('a very narrow picture keeps at least one pixel', () => {
  assert.deepEqual(fitInto(30_000, 1, 2000), { width: 2000, height: 1 })
})
