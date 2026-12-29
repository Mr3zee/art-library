import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frame, inWindow, ownOf, stayInWindow } from './shots.ts'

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

void test('a thing that only a motion or the frame adds is around the element, and not a part of it', () => {
  const strip = { parts: ['paper:.strip'], items: [] } as const
  const some = () => []
  assert.equal(ownOf(strip, {}), undefined)
  assert.deepEqual(ownOf(strip, { parts: ['paper:.strip', 'objects.crate'], items: some }), { parts: ['paper:.strip'], hasItems: false })
  assert.deepEqual(ownOf(strip, { items: some }), { parts: ['paper:.strip'], hasItems: false })
  assert.equal(ownOf({ ...strip, items: some }, { items: some }), undefined, 'The items are the element.')
  assert.equal(ownOf(strip, { parts: ['objects.lamp'] }), undefined, 'The motion shows another part of the element.')
  assert.deepEqual(ownOf({ parts: ['objects.rack', 'objects.book'], items: [], fit: ['objects.book'] }, {}), { parts: ['objects.book'], hasItems: false })
  assert.deepEqual(ownOf({ parts: ['piece:bookcase'], items: some, fit: 'items' }, {}), { parts: [], hasItems: true })
  const book = { parts: [], items: some }
  assert.equal(ownOf(book, {}), undefined)
  assert.deepEqual(ownOf(book, { parts: ['pulled', 'objects.crate', 'piece:cart'] }), { parts: ['pulled'], hasItems: true }, 'The open book is the element, and the crate and the cart are not.')
})

void test('a thing that leaves the window is not in the picture any more when it is gone', async () => {
  const { ELEMENTS } = await import('./elements.ts')
  const motions = ELEMENTS.flatMap(({ id, motions }) => motions.filter(({ parts, name }) => name.startsWith('It rolls') || (parts?.includes('objects.trolley') && name === 'It falls onto the empty trolley')).map((motion) => ({ id, motion })))
  assert.ok(motions.length >= 3)
  assert.deepEqual(motions.filter(({ motion }) => motion.leavesWindow !== true).map(({ id, motion }) => `${id}: ${motion.name}`), [])
})
