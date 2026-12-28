import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LEDGER, SLIP, STRIP } from '../ledgerPlan.ts'
import { buildLedgerFace, faceOfPage, facesOfLedger, leafOfLedger, ledgerSides, type StripLook } from './ledgerFaces.ts'

const looks = (count: number) => Array.from({ length: count }, (_, index): StripLook => (index === 0 ? 'GLUED' : index % 3 === 0 ? 'GRAY' : 'WHITE'))
const sizeOf = (face: ReturnType<typeof faceOfPage>) => {
  assert.ok(face)
  const form = buildLedgerFace(face)
  assert.ok(form)
  form.geometry.computeBoundingBox()
  const { boundingBox } = form.geometry
  form.dispose()
  assert.ok(boundingBox)
  return boundingBox
}

void test('all strips and slits of a page are on the paper, and no strip is over the fold', () => {
  for (const isLeftHand of [true, false]) {
    const { min, max } = sizeOf(faceOfPage(0, looks(12), isLeftHand))
    assert.ok(min.y > 0 && max.y < LEDGER.height)
    assert.ok(isLeftHand ? min.x > -LEDGER.width && max.x < 0 : min.x > 0 && max.x < LEDGER.width)
    assert.ok(min.z >= 0, 'A part of a strip is below its page.')
  }
})

void test('a strip that is out leaves its slits on the page, and the other strips stay', () => {
  const face = faceOfPage(0, looks(3), false, 1)
  assert.ok(face)
  assert.deepEqual(face.strips.map(({ isOut }) => isOut), [false, true, false])
  const alone = sizeOf({ strips: face.strips.filter(({ isOut }) => isOut) })
  assert.ok(alone.max.z < 0.1, 'The slits are as high as a strip.')
})

void test('the slip of an open invite is shorter, and it begins below the strips of the readers', () => {
  for (const isLeftHand of [true, false]) {
    const face = faceOfPage(0, ['GLUED', 'WHITE', 'SLIP'], isLeftHand)
    assert.ok(face)
    const [x, width] = [face.strips.map(({ sheet }) => sheet.x), face.strips.map(({ sheet }) => sheet.width)]
    assert.equal(new Set(x).size, 1)
    assert.deepEqual(width, [STRIP.width, STRIP.width, SLIP.width])
  }
})

void test('a page without readers has no strips', () => {
  const { left, right, front, back } = facesOfLedger(looks(1), 0, 0, true)
  assert.ok(left && right)
  assert.ok(buildLedgerFace(left))
  assert.equal(buildLedgerFace(right), null)
  assert.deepEqual([front, back], [null, null])
  assert.equal(facesOfLedger(looks(1), 0, 0, false).left, null)
})

void test('the leaf has the pages between the two pairs, and no page is there twice', () => {
  assert.deepEqual(ledgerSides(0, 1, true), { left: 0, right: 3, front: 1, back: 2 })
  assert.deepEqual(ledgerSides(1, 1, true), { left: 2, right: 3, front: null, back: null })
  assert.deepEqual(ledgerSides(0, 1, false), { left: null, right: 1, front: 0, back: null })
})

void test('a leaf comes to rest on the strips below it, and on the bare page where no strip is', () => {
  const [full, bare] = [faceOfPage(0, looks(10), true), faceOfPage(1, looks(10), false)]
  const { below, front, back } = leafOfLedger({ left: full, right: bare, front: full, back: bare })
  assert.ok(below.left > 0)
  assert.equal(below.right, 0)
  assert.ok(front.length > 0)
  assert.equal(back.length, 0)
})

void test('after a deletion, the strips below move up, the first one of a page goes through its slit, and one comes in at the end of the page before', () => {
  const rise = { from: 2, value: 0 }
  const [left, right] = [faceOfPage(0, looks(20), true, null, rise), faceOfPage(1, looks(20), false, null, rise)]
  assert.deepEqual(left?.strips.map(({ move }) => move?.kind), [undefined, undefined, 'UP', 'UP', 'UP', 'UP', 'UP', 'UP', 'UP', 'IN'])
  assert.deepEqual(right?.strips.map(({ move }) => move?.kind), ['UP', 'UP', 'UP', 'UP', 'UP', 'UP', 'UP', 'UP', 'UP', 'IN', 'OUT'])
  assert.deepEqual(faceOfPage(1, looks(10), false, null, rise)?.strips.map(({ move }) => move?.kind), ['OUT'])
  assert.deepEqual(faceOfPage(1, looks(10), false, null, { from: 10, value: 0 })?.strips, [])
})

void test('at the end of the way, each strip has the place of a ledger where nothing moved', () => {
  const [moved, still] = [faceOfPage(0, looks(9), true, null, { from: 2, value: 1 }), faceOfPage(0, looks(9), true)]
  assert.ok(moved && still)
  const points = (face: typeof still) => [...(buildLedgerFace(face)?.geometry.getAttribute('position').array ?? [])]
  const [a, b] = [points(moved), points(still)]
  assert.equal(a.length, b.length)
  assert.ok(a.every((value, index) => Math.abs(value - (b[index] ?? NaN)) < 1e-3))
})
