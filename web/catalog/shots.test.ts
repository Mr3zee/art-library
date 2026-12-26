import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frame, inWindow, stayInWindow } from './shots.ts'

const LIMITS = [440, 650] as const

void test('the picture of a wide element shows nothing outside of the window of the product', () => {
  const [wide, tall] = [1150, 650]
  for (const rect of [
    { left: 0, top: 100, right: wide, bottom: 600 },
    { left: 700, top: 60, right: wide, bottom: tall },
    { left: 0, top: 0, right: wide, bottom: tall },
  ]) {
    const { left, top, width, height, zoom } = stayInWindow(frame(rect, 800, LIMITS))
    const ends = [left, top, left + width / zoom, top + height / zoom].map((value) => Math.round(value))
    assert.ok(ends.every((value, index) => value >= 0 && value <= ([wide, tall, wide, tall][index] ?? 0)), JSON.stringify({ rect, ends }))
    assert.ok(left <= rect.left && left + width / zoom >= rect.right - 1, 'The element is cut.')
  }
})

void test('a picture that fits into the window stays as it is', () => {
  const wanted = frame({ left: 400, top: 200, right: 600, bottom: 400 }, 800, LIMITS)
  const { left, top, zoom } = stayInWindow(wanted)
  assert.deepEqual([left, top, zoom].map((value) => value.toFixed(6)), [wanted.left, wanted.top, wanted.zoom].map((value) => value.toFixed(6)))
})

void test('a wide element beside the window still has a part in the picture', () => {
  const { left, top, right, bottom } = inWindow({ left: 1432, top: -4000, right: 2900, bottom: 1025 })
  assert.ok(left === 1432 && right > left && right < 2900, `It is from ${String(left)} to ${String(right)}.`)
  assert.ok(top < 0 && bottom > 650)
})
