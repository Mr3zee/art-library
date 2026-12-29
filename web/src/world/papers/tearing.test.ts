import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BufferAttribute, BufferGeometry } from 'three'
import { finePaper } from './finePaper.ts'
import { LET_GO, RIP_FROM, RIP_TO, tearAfter, tornPoint, type Piece } from './tearing.ts'

const PIECE: Piece = { length: 150, wide: 100, opens: 0.1, bow: 17, pull: 24 }
const TIMES = Array.from({ length: Math.ceil(LET_GO * 60) }, (_, frame) => frame / 60)

void test('the paper bends before the tear starts, and the tear only goes forward', () => {
  assert.equal(tearAfter(RIP_FROM).tip, 0)
  assert.ok(tearAfter(RIP_FROM).bend > 0.99)
  assert.equal(tearAfter(RIP_TO).tip, 1)
  let last = 0
  for (const seconds of TIMES) {
    const { tip } = tearAfter(seconds)
    assert.ok(tip >= last)
    // The eye can follow the end of the tear.
    assert.ok(tip - last < 0.06, seconds.toFixed(2))
    last = tip
  }
})

void test('before the end of the tear the two pieces are one paper, and behind it they are apart', () => {
  for (const seconds of TIMES) {
    const tear = tearAfter(seconds)
    for (let along = 0; along <= PIECE.length; along += 5) {
      const { away, along: down, near } = tornPoint(PIECE, tear, 0, along)
      if (along >= tear.tip * PIECE.length) assert.deepEqual([away, down, near], [0, along, 0], `${seconds.toFixed(2)} s, ${String(along)}`)
      else assert.ok(away > 0 && near > 0, `${seconds.toFixed(2)} s, ${String(along)}`)
    }
  }
})

void test('no point of the paper jumps', () => {
  for (const away of [0, 5, 22, 60, 100]) for (const along of [0, 40, 75, 149, 150]) {
    let last = tornPoint(PIECE, tearAfter(0), away, along)
    assert.deepEqual(last, { away, along, near: 0 })
    for (const seconds of TIMES.slice(1)) {
      const next = tornPoint(PIECE, tearAfter(seconds), away, along)
      assert.ok(Math.hypot(next.away - last.away, next.along - last.along, next.near - last.near) < 6, `${String(away)}, ${String(along)}: ${seconds.toFixed(2)} s`)
      last = next
    }
  }
})

void test('a fine paper has the same size and only short edges', () => {
  const flat = new BufferGeometry()
  flat.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 100, 0, 0, 100, 60, 0, 0, 60, 0]), 3))
  flat.setAttribute('tint', new BufferAttribute(new Float32Array([1, 2, 2, 1]), 1))
  flat.setIndex([0, 1, 2, 0, 2, 3])
  const fine = finePaper(flat, 11)
  const [position, tint, index] = [fine.getAttribute('position'), fine.getAttribute('tint'), fine.getIndex()]
  let area = 0
  for (let corner = 0; corner < (index?.count ?? 0); corner += 3) {
    const [a, b, c] = [0, 1, 2].map((next) => index?.getX(corner + next) ?? 0) as [number, number, number]
    const [abx, aby, acx, acy] = [position.getX(b) - position.getX(a), position.getY(b) - position.getY(a), position.getX(c) - position.getX(a), position.getY(c) - position.getY(a)]
    const part = (abx * acy - aby * acx) / 2
    assert.ok(part > 0, 'Each triangle looks to the reader.')
    area += part
    assert.ok(Math.hypot(abx, aby) <= 11 && Math.hypot(acx, acy) <= 11)
  }
  assert.ok(Math.abs(area - 6000) < 1e-3)
  for (let point = 0; point < position.count; point++) assert.ok(Math.abs(tint.getX(point) - 1 - position.getX(point) / 100) < 1e-6)
})
