import assert from 'node:assert/strict'
import { test } from 'node:test'
import { restOfInk } from './rubbing.ts'

const box = { left: 10, top: 20, width: 100, height: 40 }
const show = (rubbed: number) => restOfInk(box, 2, rubbed).map(({ left, top, width, height }) => [left, top, width, height].join(' '))

void test('the rubber takes the ink stroke by stroke, to the right and then to the left', () => {
  assert.deepEqual(show(0), ['10 20 100 20', '10 40 100 20'])
  assert.deepEqual(show(0.25), ['35 20 75 20', '10 40 100 20'])
  assert.deepEqual(show(1), ['10 40 100 20'])
  assert.deepEqual(show(1.75), ['10 40 25 20'])
  assert.deepEqual(show(2), [])
})
