import assert from 'node:assert/strict'
import { test } from 'node:test'
import { partOf } from './compare.ts'
import { isSameMotion, isSamePicture, MOTION_TOLERANCE, nextLook, TOLERANCE, type Look, type Pixels, type Timed } from './look.ts'
import type { Mask } from './mask.ts'
import type { Seen } from './review.ts'

const SIZE = { width: 54, height: 40 }
/** A gray picture. @param others the number of the pixels with another color, not at the edge, and `by` the difference of the color */
const picture = (others = 0, by = 100, size = SIZE): Pixels => {
  const data = new Uint8Array(size.width * size.height * 4).fill(100)
  const wide = size.width - 4
  for (let at = 0; at < others; at++) data[((2 + Math.floor(at / wide)) * size.width + 2 + (at % wide)) * 4 + 1] = 100 + by
  return { ...size, data }
}
const timed = (milliseconds: number, others = 0): Timed => ({ milliseconds, pixels: picture(others) })
const LAST: Look = { stamp: 'aaaaaaaa, 2026-12-26 10:00 UTC', shot: 'bbbbbbbb, 2026-12-26 11:00 UTC', history: [{ stamp: 'aaaaaaaa, 2026-12-26 10:00 UTC', build: 'the first one', changed: [], added: [] }] }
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

const seen = (of: string): Seen => ({ of, view: 'front', light: 'day' })
const next = (found: { changed?: Seen[]; added?: Seen[]; hasOtherView?: boolean; isOnlyAround?: boolean }, staged: Parameters<typeof nextLook>[4] = [], last: Look | undefined = LAST) => nextLook(last, SHOT, 'now', { changed: [], added: [], hasOtherView: false, isOnlyAround: false, ...found }, staged)

void test('an element gets a new stamp only when it looks different or has something new', () => {
  assert.deepEqual(next({}), { ...LAST, shot: SHOT })
  const other = next({ changed: [seen('Open')], added: [seen('Shut')] })
  assert.equal(other.stamp, SHOT)
  assert.deepEqual(other.history, [...LAST.history, { stamp: SHOT, build: 'now', changed: [seen('Open')], added: [seen('Shut')] }])
  assert.equal(next({ changed: [seen('Open')], hasOtherView: true }).history.at(-1)?.note, 'another view')
  assert.match(next({ changed: [seen('Open')], isOnlyAround: true }).history.at(-1)?.note ?? '', /^the element itself is as before/)
})

void test('an element that nobody shot again stays as it is, and a new one gets the stamp of its shoot', () => {
  assert.deepEqual(nextLook(LAST, LAST.shot, 'now', { changed: [seen('Open')], added: [], hasOtherView: false, isOnlyAround: false }, []), LAST)
  assert.deepEqual(nextLook(undefined, SHOT, 'now', { changed: [], added: [], hasOtherView: false, isOnlyAround: false }, []), { stamp: SHOT, shot: SHOT, history: [{ stamp: SHOT, build: 'now', changed: [], added: [] }] })
})

void test('another staging is a step without a change, but only for the states and the stamp that it names', () => {
  const staged = [{ since: LAST.stamp, of: ['Open'], why: 'The rack is around it' }]
  assert.deepEqual(next({ changed: [seen('Open')] }, staged).history.at(-1), { stamp: SHOT, build: 'now', changed: [], added: [], note: 'The rack is around it' })
  assert.deepEqual(next({ changed: [seen('Open'), seen('Shut')] }, staged).history.at(-1)?.changed, [seen('Shut')])
  assert.deepEqual(next({ added: [seen('Open')] }, staged).history.at(-1)?.added, [seen('Open')], 'A new state needs a look.')
  assert.deepEqual(next({ changed: [seen('Open')] }, [{ since: 'another stamp', of: ['Open'], why: '' }]).history.at(-1)?.changed, [seen('Open')])
})

void test('only the pixels of the element count, in the old and in the new picture', () => {
  const [first, second] = [picture(), picture(1000)]
  const mask = (isIn: boolean, isHidden = false): Mask => ({ width: 27, height: 20, bits: new Uint8Array(68).fill(isIn ? 255 : 0), others: new Uint8Array(68).fill(isHidden ? 255 : 0) })
  assert.ok(!isSamePicture(first, second))
  assert.ok(isSamePicture({ ...first, mask: mask(false) }, { ...second, mask: mask(false) }), 'Only the ground is another one.')
  assert.ok(!isSamePicture({ ...first, mask: mask(true) }, { ...second, mask: mask(false) }), 'A part of the element is gone.')
  assert.ok(!isSamePicture({ ...first, mask: mask(false) }, { ...second, mask: mask(true) }), 'A part of the element is new.')
  assert.ok(isSamePicture({ ...first, mask: mask(true) }, { ...second, mask: mask(false, true) }), 'Another thing stands in front of it.')
  const [before, after] = [{ ...first, mask: mask(false) }, { ...second, mask: mask(false) }]
  assert.ok(!isSamePicture(before, after, TOLERANCE, 'whole'), 'The shadow on the ground counts.')
  assert.ok(isSamePicture(before, after, TOLERANCE, 'things'), 'The gray wall far behind it does not count.')
  assert.ok(!isSamePicture({ ...first, mask: mask(false, true) }, { ...second, mask: mask(false, true) }, TOLERANCE, 'things'), 'The things around it count.')
})

void test('the ground of an element counts, and the gray wall far behind it does not', () => {
  const element = { ground: 'wall', states: [{ name: 'At rest' }, { name: 'In the hand', ground: 'air' }], motions: [{ name: 'At rest', ground: 'air' }] } as const
  const partIn = (of: string, view: Seen['view']) => partOf(element, { of, view, light: 'day' })
  assert.equal(partIn('At rest', 'front'), 'whole')
  assert.equal(partIn('In the hand', 'side'), 'things')
  assert.equal(partIn('At rest', 'motion'), 'things')
  assert.equal(partIn('A state from an older shoot', 'front'), 'whole')
})

void test('a motion that starts one step later is the same motion, and a longer one is another one', () => {
  const motion = [timed(100), timed(50, 200), timed(50, 400), timed(1400, 600)]
  assert.ok(isSameMotion(motion, motion, 50))
  assert.ok(isSameMotion(motion, [timed(150), ...motion.slice(1)], 50))
  assert.ok(!isSameMotion(motion, [timed(300), ...motion.slice(1)], 50), 'It starts later.')
  assert.ok(!isSameMotion(motion, [...motion.slice(0, 3), timed(1600, 600)], 50), 'It ends later.')
  assert.ok(!isSameMotion(motion, [timed(100), timed(50, 200), timed(50, 800), timed(1400, 600)], 50), 'One frame is another one.')
})

void test('the lower quality of the frames is no other motion, and a real change is one', () => {
  const motion = (by: number): Timed[] => [{ milliseconds: 1400, pixels: picture(1800, by) }]
  assert.ok(isSameMotion(motion(0), motion(MOTION_TOLERANCE.color), 50))
  assert.ok(!isSameMotion(motion(0), motion(MOTION_TOLERANCE.color + 1), 50))
})
