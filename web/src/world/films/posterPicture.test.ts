import assert from 'node:assert/strict'
import { test } from 'node:test'
import { middlePart, posterSize, rectOfPart, rectOnFront } from './posterPicture.ts'

const LABEL = 2 / 3

void test('without a chosen part, the lid shows the largest middle part of the picture', () => {
  assert.deepEqual(middlePart(LABEL, LABEL), { left: 0, top: 0, width: 1, height: 1 })
  assert.deepEqual(middlePart(4 / 3, LABEL), { left: 0.25, top: 0, width: 0.5, height: 1 })
  assert.deepEqual(middlePart(1 / 3, LABEL), { left: 0, top: 0.25, width: 1, height: 0.5 })
})

void test('the texture has enough pixels for the shown part, and never more than one frame can send', () => {
  const whole = { left: 0, top: 0, width: 1, height: 1 }
  assert.deepEqual(posterSize({ width: 1000, height: 1500 }, whole, 600), { width: 400, height: 600 })
  assert.deepEqual(posterSize({ width: 1000, height: 1500 }, { ...whole, height: 0.5 }, 600), { width: 800, height: 1200 })
  assert.deepEqual(posterSize({ width: 1000, height: 1500 }, whole, 600, 900), { width: 600, height: 900 }, 'The light table shows the picture larger.')
  assert.deepEqual(posterSize({ width: 200, height: 300 }, whole, 600), { width: 200, height: 300 }, 'A small image gets no more pixels.')
  for (const [width, height] of [[2000, 3000], [3000, 2000], [500, 4000]] as const) {
    const size = posterSize({ width, height }, { ...whole, height: 1 / 3 }, 900)
    assert.ok(size.width * size.height * 4 <= 4_200_000, `${String(width)} × ${String(height)}`)
  }
})

void test('a part of the texture starts at its upper edge', () => {
  assert.deepEqual(rectOfPart({ left: 0.25, top: 0.25, width: 0.5, height: 0.5 }), [0.25, 0.75, 0.5, -0.5])
})

void test('the front of a case shows exactly the chosen part, for each shape of its paper', () => {
  const part = { left: 0.2, top: 0.35, width: 0.5, height: 0.3 }
  for (const shape of [0.5, 2 / 3, 1.6, 3.4]) {
    const [x, y, width, height] = rectOnFront(part, shape)
    // The same steps as in `caseColor`: the corners of the paper on the picture.
    const [across, down] = [Math.min(1, shape * 1.5), Math.min(1, 1 / shape / 1.5)]
    const at = (right: number, below: number) => [x + (0.5 + (right - 0.5) * across) * width, 1 - (y + ((1 - down) * 0.3 + below * down) * height)] as const
    const [[left, top], [right, bottom]] = [at(0, 0), at(1, 1)]
    for (const [found, wanted] of [[left, 0.2], [top, 0.35], [right, 0.7], [bottom, 0.65]] as const) assert.ok(Math.abs(found - wanted) < 1e-9, `${String(shape)}: ${String(found)} and ${String(wanted)}`)
  }
})
