import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isInMask, maskOf } from './mask.ts'

void test('the mask has the pixels with the same color on each ground, from the upper left', () => {
  // The renderer gives the lowest row first. Only the upper right pixel is the same in both pictures.
  const on = (ground: number) => Uint8Array.from([ground, ground, ground, 255, ground, ground, ground, 255, ground, ground, ground, 255, 90, 60, 30, 255])
  const mask = maskOf([on(255), on(0)], [], 2, 2)
  const all = [[0, 0], [1, 0], [0, 1], [1, 1]] as const
  assert.deepEqual(all.map(([x, y]) => isInMask(mask, x, y, mask)), [false, true, false, false])
  assert.equal(isInMask(mask, 7, 1, { width: 8, height: 4 }), true, 'A larger picture has the same mask.')
  assert.equal(isInMask(mask, 3, 1, { width: 8, height: 4 }), false)
})

void test('a dark thing in front of the dark element is not in the mask, because another light shows it', () => {
  const pixel = (value: number) => Uint8Array.from([value, value, value, 255])
  const night = [pixel(2), pixel(3)]
  const planes = (groups: Uint8Array[][]) => (['bits', 'others'] as const).map((plane) => isInMask(maskOf(night, groups, 1, 1), 0, 0, { width: 1, height: 1 }, plane))
  assert.deepEqual(planes([night, [pixel(60), pixel(90)]]), [false, true])
  assert.deepEqual(planes([night]), [true, false])
})
