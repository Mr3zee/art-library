import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Vector3, type BufferGeometry } from 'three'
import { DESK } from '../deskPlan.ts'
import { KEEPER_SIDE } from './keeperPlan.ts'
import { STAND } from './ledgerForm.ts'
import { buildBlanks, buildRack, buildStampFoot, RACK } from './rackForm.ts'
import { buildSignArm, buildSignBody, buildSignPapers, REACH, SIGN } from './signForm.ts'

const pointsOf = (geometry: BufferGeometry) => {
  const places = geometry.getAttribute('position')
  return Array.from({ length: places.count }, (_, index) => new Vector3().fromBufferAttribute(places, index))
}
const boxOf = (geometry: BufferGeometry) => new Box3().setFromArray(geometry.getAttribute('position').array)
/** The space that the body needs for its complete turn. */
const TURNING = new Box3().setFromArray([SIGN.x - REACH, SIGN.low, SIGN.z - REACH, SIGN.x + REACH, SIGN.low + SIGN.height, SIGN.z + REACH])

void test('the body and its papers stay in their circle on the complete turn', () => {
  const papers = buildSignPapers([[0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1]])
  for (const geometry of [buildSignBody(), papers]) {
    for (const { x, y, z } of pointsOf(geometry)) {
      assert.ok(Math.hypot(x, z) <= REACH + 0.01, `${String(Math.hypot(x, z))} mm from the chain`)
      assert.ok(y > -0.01 && y < SIGN.height + 0.01, `${String(y)} mm above the lower edge`)
    }
  }
})

void test('the turning body meets neither its arm nor its chain', () => {
  // The foot is far below the body, and the chain is above it.
  const isBeside = (y: number) => y > SIGN.low - 10 && y < SIGN.low + SIGN.height - 0.01
  const beside = pointsOf(buildSignArm()).filter(({ y }) => isBeside(y))
  assert.ok(beside.length > 0)
  for (const { x, y, z } of beside) {
    assert.ok(Math.hypot(x, z) > REACH + 5, `${String(Math.hypot(x, z))} mm from the chain at the height ${String(y)}`)
  }
})

void test('the turning body meets nothing of the rack, of the ledger, or of the shelves behind the desk', () => {
  for (const [name, geometry] of [['rack', buildRack()], ['envelopes', buildBlanks()], ['stamp', buildStampFoot()]] as const) {
    const box = boxOf(geometry)
    assert.ok(RACK.front + box.min.z > TURNING.max.z + 50, `${name}: ${String(RACK.front + box.min.z)}`)
  }
  assert.ok(TURNING.max.x < STAND.x - STAND.half - 5)
  assert.ok(TURNING.min.z > DESK.back, 'The shelves are behind the desk.')
})

void test('the foot of the sign stands on the desk top, in the view of the last stop', () => {
  const { min, max } = boxOf(buildSignArm())
  assert.ok(Math.abs(min.y) < 0.01, `The lowest point is at ${String(min.y)}.`)
  assert.ok(SIGN.x + min.x > KEEPER_SIDE.left && SIGN.z + min.z > DESK.back && SIGN.z + max.z < DESK.front)
})
