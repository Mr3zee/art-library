import assert from 'node:assert/strict'
import { test } from 'node:test'
import { roomFor, shutterOf } from './looks.ts'

void test('only the demo starts in a room by its address', () => {
  assert.equal(roomFor(true, 'films'), 'films')
  assert.equal(roomFor(false, 'films'), undefined)
  assert.equal(shutterOf(roomFor(false, 'films')), 'slats')
})

void test('an unknown room has the shutter of the books', () => {
  assert.equal(shutterOf('attic'), 'slats')
  assert.equal(shutterOf('films'), 'curtain')
})
