import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LEDGER, SLIP, STRIP } from '../ledgerPlan.ts'
import { LETTER, SEALED } from './letterCorner.ts'
import { buildLedgerFace, buildLedgerWax, faceOfPage, facesOfLedger, leafOfLedger, ledgerSides, type StripLook } from './ledgerFaces.ts'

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

const wide = (face: ReturnType<typeof faceOfPage>, build = buildLedgerWax) => {
  const form = face && build(face)
  assert.ok(form)
  const { boundingBox } = form.geometry
  form.dispose()
  assert.ok(boundingBox)
  return boundingBox
}

void test('the sealed envelope sticks out at the outer edge of the page, and it stays on the paper', () => {
  for (const isLeftHand of [true, false]) {
    const face = faceOfPage(0, looks(3), isLeftHand, null, null, [undefined, undefined, SEALED])
    const slit = STRIP.x + STRIP.width
    const [paper, seal] = [wide(face, buildLedgerFace), wide(face)]
    const outer = (box: typeof paper) => (isLeftHand ? -box.min.x : box.max.x)
    assert.ok(outer(paper) > slit + 7 && outer(paper) < LEDGER.width)
    assert.ok((isLeftHand ? -seal.max.x : seal.min.x) > slit, 'The strip covers a part of the seal.')
  }
})

void test('an envelope behind its strip shows nothing, and a strip in the hand leaves none on the page', () => {
  const behind = wide(faceOfPage(0, looks(2), false, null, null, [undefined, { ...SEALED, out: 0 }]))
  assert.ok(behind.max.x - behind.min.x < 0.01)
  const out = faceOfPage(0, looks(2), false, 1, null, [undefined, SEALED])
  assert.equal(out && buildLedgerWax(out), null)
})

void test('an envelope with an open flap goes completely into its slit, and it stays over the page before that', () => {
  for (const isLeftHand of [true, false]) {
    const now = { ...SEALED, crack: 1, open: 1 }
    const face = faceOfPage(0, looks(2), isLeftHand, null, null, [undefined, now])
    const slit = STRIP.x + STRIP.width
    const [paper, seal] = [wide(face, buildLedgerFace), wide(face)]
    const outer = isLeftHand ? -paper.min.x : paper.max.x
    assert.ok(outer > slit + LETTER.out + 3, 'The flap is still shut.')
    assert.ok(paper.min.z >= 0 && seal.min.z >= 0, 'It goes through the page.')
    now.out = 0
    const gone = wide(face)
    assert.ok(gone.max.x - gone.min.x < 0.01)
    const strips = wide(face, buildLedgerFace)
    assert.ok((isLeftHand ? -strips.min.x : strips.max.x) < slit + 2)
  }
})

void test('while the strips move up, an envelope goes with its strip, and one at a slit of the page comes out last', () => {
  const rise = { from: 0, value: 0 }
  const letters = Array.from({ length: 10 }, () => SEALED)
  const top = () => wide(faceOfPage(0, looks(2), false, null, rise, letters)).max.y
  const before = top()
  rise.value = 1
  assert.ok(Math.abs(top() - before - STRIP.step) < 1e-3)
  rise.value = 0.5
  const last = faceOfPage(0, looks(10), false, null, { from: 9, value: 0.5 }, letters.map((letter, index) => (index === 9 ? letter : undefined)))
  assert.ok(wide(last).max.x - wide(last).min.x < 0.01)
})
