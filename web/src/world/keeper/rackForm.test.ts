import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, type BufferGeometry } from 'three'
import { DESK } from '../deskPlan.ts'
import { KEEPER_SIDE, KEY_PLACE } from './keeperPlan.ts'
import { STAND } from './ledgerForm.ts'
import { buildBlanks, buildHeldStamp, buildHeldStick, buildRack, buildStampFoot, buildWaxStick, RACK, WAX } from './rackForm.ts'

const boxOf = (geometry: BufferGeometry) => {
  geometry.computeBoundingBox()
  return geometry.boundingBox ?? new Box3()
}

void test('the rack stands on the desk top, left of the ledger, and in the view of the last stop', () => {
  const { min, max } = boxOf(buildRack())
  assert.ok(Math.abs(min.y) < 0.01, `The lowest point is at ${String(min.y)}.`)
  assert.ok(RACK.x + max.x < STAND.x - STAND.half - 20 && RACK.x + min.x > KEEPER_SIDE.left)
  assert.ok(RACK.front + max.z < DESK.front && RACK.front + min.z > DESK.back)
  assert.ok(max.y <= DESK.standing.height)
})

void test('a rack at the right of the ledger would stand in the key board', () => {
  const free = KEY_PLACE.atKeeper - KEY_PLACE.halfWidth - (STAND.x + STAND.half)
  assert.ok(free < RACK.width, `${String(free)} mm are free.`)
})

void test('the things in the rack lie on its base and don\'t go over its edges', () => {
  for (const [name, geometry] of [['envelopes', buildBlanks()], ['stamp', buildStampFoot()], ['wax', buildWaxStick()]] as const) {
    const { min, max } = boxOf(geometry)
    assert.ok(min.y >= RACK.base - 0.05 && min.y < RACK.base + 1.2, `${name}: ${String(min.y)}`)
    assert.ok(min.x > -RACK.width / 2 && max.x < RACK.width / 2 && min.z > -RACK.depth && max.z < 0, `${name} go over the edge.`)
  }
})

void test('the stamp and the stick of wax in the hand stand upright on their working ends', () => {
  const { wood, brass } = buildHeldStamp()
  for (const [geometry, high] of [[brass, 10.2], [buildHeldStick(), WAX.length]] as const) {
    geometry.computeBoundingBox()
    const box = geometry.boundingBox
    assert.ok(box && Math.abs(box.min.y) < 0.05 && Math.abs(box.max.y - high) < 0.3)
    assert.ok(Math.abs(box.min.x + box.max.x) < 0.3 && Math.abs(box.min.z + box.max.z) < 0.3)
  }
  wood.computeBoundingBox()
  assert.ok((wood.boundingBox?.min.y ?? 0) > 9)
})
