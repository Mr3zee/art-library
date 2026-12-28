import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pathAround } from './rubberMask.ts'

const size = { width: 400, height: 200 }
const rubber = [[100, 60], [180, 90], [165, 130], [86, 100]].map(([x = 0, y = 0]) => ({ x, y }))
const moved = (by: number) => rubber.map(({ x, y }) => ({ x: x + by, y }))

void test('the words have a hole with the outline of the rubber, and the space around the paper stays', () => {
  assert.equal(pathAround(size, rubber), 'M-400 -400H800.0V600.0H-400ZM100.0 60.0L180.0 90.0L165.0 130.0L86.0 100.0Z')
})

void test('without the rubber on the paper, the words have no mask', () => {
  assert.equal(pathAround(size, null), null)
  assert.equal(pathAround(size, moved(330)), null)
  // The focus ring is a little outside of the box.
  assert.notEqual(pathAround(size, moved(318)), null)
})
