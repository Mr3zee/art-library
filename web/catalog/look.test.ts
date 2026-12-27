import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasSameShape, isSameMotion, isSamePicture, MOTION_TOLERANCE, stampOf, TOLERANCE, type Pixels, type Timed } from './look.ts'

const SIZE = { width: 54, height: 40 }
/** A gray picture. @param others the number of the pixels with another color, not at the edge, and `by` the difference of the color */
const picture = (others = 0, by = 100, size = SIZE): Pixels => {
  const data = new Uint8Array(size.width * size.height * 4).fill(100)
  const wide = size.width - 4
  for (let at = 0; at < others; at++) data[((2 + Math.floor(at / wide)) * size.width + 2 + (at % wide)) * 4 + 1] = 100 + by
  return { ...size, data }
}
const timed = (milliseconds: number, others = 0): Timed => ({ milliseconds, pixels: picture(others) })
const LAST = { stamp: 'aaaaaaaa, 2026-12-26 10:00 UTC', shot: 'bbbbbbbb, 2026-12-26 11:00 UTC' }
const SHOT = 'cccccccc, 2026-12-26 12:00 UTC'

void test('the noise of a shoot gives the same picture, and a real change another one', () => {
  assert.ok(isSamePicture(picture(), picture()))
  assert.ok(isSamePicture(picture(), picture(1800, 15)), 'The graphics card rounds a value in another way, and WebP makes up to 15 of 255 of it over an area.')
  assert.ok(isSamePicture(picture(), picture(TOLERANCE.pixels)), 'Some pixels differ a lot.')
  assert.ok(!isSamePicture(picture(), picture(TOLERANCE.pixels + 1, TOLERANCE.color + 1)))
  assert.ok(!isSamePicture(picture(), picture(0, 0, { width: 20, height: 40 })), 'The size is another one.')
})

void test('an edge that moved by one pixel is the same picture, and a thin line that is gone is another one', () => {
  // White on black from a column on, or only in this column.
  const drawn = (from: number, isLine = false): Pixels => ({ ...SIZE, data: Uint8Array.from({ length: SIZE.width * SIZE.height * 4 }, (_, at) => ((column) => (isLine ? column === from : column >= from) ? 255 : 0)((at >> 2) % SIZE.width)) })
  const tolerance = { color: 16, pixels: 10 }
  assert.ok(isSamePicture(drawn(20), drawn(21), tolerance))
  assert.ok(!isSamePicture(drawn(20), drawn(23), tolerance))
  assert.ok(isSamePicture(drawn(20, true), drawn(21, true), tolerance))
  assert.ok(!isSamePicture(drawn(20, true), drawn(99, true), tolerance), 'The line is gone.')
  assert.ok(!isSamePicture(drawn(99, true), drawn(20, true), tolerance), 'The line is new.')
  assert.ok(isSamePicture(drawn(99, true), drawn(1, true), tolerance), 'The outermost pixels show the ground of the sheet.')
})

void test('an element keeps its stamp while each of its pictures looks the same', () => {
  const pictures = ['At rest, front, day', 'Opens, day']
  assert.equal(stampOf(LAST, SHOT, pictures, new Set(pictures)), LAST.stamp)
  assert.equal(stampOf(LAST, SHOT, pictures, new Set(['Opens, day'])), SHOT, 'One picture is another one.')
  assert.equal(stampOf(LAST, SHOT, [...pictures, 'Shuts, day'], new Set(pictures)), SHOT, 'A new motion needs a look.')
  assert.equal(stampOf(LAST, SHOT, pictures.slice(0, 1), new Set(pictures)), LAST.stamp, 'A picture that is gone needs no look.')
})

void test('an element that nobody shot again keeps its stamp, and a new one gets the stamp of its shoot', () => {
  assert.equal(stampOf(LAST, LAST.shot, ['At rest, front, day'], new Set()), LAST.stamp)
  assert.equal(stampOf(undefined, SHOT, [], new Set()), SHOT)
})

void test('a motion that starts one step later is the same motion, and a longer one is another one', () => {
  const motion = [timed(100), timed(50, 200), timed(50, 400), timed(1400, 600)]
  assert.ok(isSameMotion(motion, motion, 50))
  assert.ok(isSameMotion(motion, [timed(150), ...motion.slice(1)], 50))
  assert.ok(!isSameMotion(motion, [timed(300), ...motion.slice(1)], 50), 'It starts later.')
  assert.ok(!isSameMotion(motion, [...motion.slice(0, 3), timed(1600, 600)], 50), 'It ends later.')
  assert.ok(!isSameMotion(motion, [timed(100), timed(50, 200), timed(50, 800), timed(1400, 600)], 50), 'One frame is another one.')
})

void test('a picture that is smaller on a full sheet has the same shape, and a higher one has another shape', () => {
  assert.ok(hasSameShape({ width: 1215, height: 987 }, { width: 1404, height: 1141 }))
  assert.ok(hasSameShape({ width: 1600, height: 1300 }, { width: 1215, height: 987 }))
  assert.ok(hasSameShape({ width: 1215, height: 760 }, { width: 1404, height: 877 }), 'Both are 1600 x 1000 on a full sheet.')
  assert.ok(!hasSameShape({ width: 1600, height: 1300 }, { width: 1600, height: 1304 }))
})

void test('the lower quality of the frames is no other motion, and a real change is one', () => {
  const motion = (by: number): Timed[] => [{ milliseconds: 1400, pixels: picture(1800, by) }]
  assert.ok(isSameMotion(motion(0), motion(MOTION_TOLERANCE.color), 50))
  assert.ok(!isSameMotion(motion(0), motion(MOTION_TOLERANCE.color + 1), 50))
})
