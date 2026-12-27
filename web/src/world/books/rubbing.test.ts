import assert from 'node:assert/strict'
import { test } from 'node:test'
import { restOfInk, strokesOfLines } from './rubbing.ts'

const box = { left: 10, top: 20, width: 100, height: 40 }
const show = (rubbed: number) => restOfInk(box, 2, rubbed).map(({ left, top, width, height }) => [left, top, width, height].join(' '))

void test('the rubber takes the ink stroke by stroke, to the right and then to the left', () => {
  assert.deepEqual(show(0), ['10 20 100 20', '10 40 100 20'])
  assert.deepEqual(show(0.25), ['35 20 75 20', '10 40 100 20'])
  assert.deepEqual(show(1), ['10 40 100 20'])
  assert.deepEqual(show(1.75), ['10 40 25 20'])
  assert.deepEqual(show(2), [])
})

void test('each line of a text gets one stroke as long as the line, and two strokes meet between their lines', () => {
  // The second line has two boxes, because its last word has another font.
  const boxes = [{ left: 0, top: 0, width: 200, height: 22 }, { left: 0, top: 20, width: 90, height: 22 }, { left: 95, top: 23, width: 40, height: 16 }, { left: 0, top: 52, width: 60, height: 22 }]
  assert.deepEqual(strokesOfLines(boxes), [
    { left: 0, top: 0, width: 200, height: 21, isBack: false },
    { left: 0, top: 21, width: 135, height: 26, isBack: true },
    { left: 0, top: 47, width: 60, height: 27, isBack: false },
  ])
})
