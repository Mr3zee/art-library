import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeGuests } from './guestPlaces.ts'

/** Papers of 40 × 20 pixels with a free edge of 4, in a picture with two columns. The ink of the second one is half a pixel aside. */
const guest = (count: number) => {
  const [width, height] = [96, Math.ceil(count / 2) * 28]
  return {
    count,
    canvas: { width, height },
    rectOf: (index: number) => {
      const [x, y] = [4 + (index % 2) * 48 + (index === 1 ? 0.5 : 0), 4 + Math.floor(index / 2) * 28]
      return [x / width, 1 - (y + 20) / height, 40 / width, 20 / height] as const
    },
  }
}

void test('the papers of a guest lie beside each other, and none covers another one', () => {
  const { places, height } = placeGuests(guest(5), 100)
  const boxes = places.map(({ from, to }) => ({ ...to, right: to.x + from.width, low: to.y + from.height }))
  for (const [at, one] of boxes.entries()) {
    assert.ok(one.right <= 100 && one.low <= height)
    for (const other of boxes.slice(at + 1)) assert.ok(one.right <= other.x || other.right <= one.x || one.low <= other.y || other.low <= one.y)
  }
})

void test('a paper keeps its size and its place in the pixels', () => {
  const [, second] = placeGuests(guest(2), 200).places
  assert.ok(second)
  assert.ok(Number.isInteger(second.from.x) && Number.isInteger(second.to.x))
  assert.ok(Math.abs(second.from.x + second.paper.x - 52.5) < 1e-9 && Math.abs(second.paper.width - 40) < 1e-9 && Math.abs(second.paper.height - 20) < 1e-9)
})

void test('without a guest, the picture needs no space for it', () => {
  assert.deepEqual(placeGuests(null, 100), { places: [], width: 100, height: 0 })
})

void test('a paper that is wider than the picture makes the picture wider', () => {
  const { places, width } = placeGuests(guest(2), 30)
  // The second paper is half a pixel aside, so it covers one pixel more.
  assert.equal(width, 45)
  assert.deepEqual(places.map(({ to }) => to.x), [0, 0])
})
