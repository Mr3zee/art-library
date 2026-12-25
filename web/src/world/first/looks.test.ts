import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shutterOf } from './looks.ts'

void test('an unknown room has the shutter of the books', () => {
  assert.equal(shutterOf(undefined), 'slats')
  assert.equal(shutterOf('attic'), 'slats')
  assert.equal(shutterOf('films'), 'curtain')
})
