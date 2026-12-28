import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Matrix4, Vector3 } from 'three'
import { DESK } from '../deskPlan.ts'
import { cardAtHome, cardOnWay, LIBRARY_CARD, type CardSpot } from './libraryCardForm.ts'
import { onSlope, STAND } from './ledgerForm.ts'
import { LEDGER } from './ledgerPlan.ts'
import { REACH, SIGN } from './signForm.ts'

/** The corners of the card at a place of its way, in millimeters of the desk top. */
function cornersOf({ x, y, z, tilt }: CardSpot): Vector3[] {
  const { width, height } = LIBRARY_CARD
  return [-1, 1].flatMap((side) => [-1, 1].map((end) => new Vector3(x + (side * width) / 2, y + (end * height * Math.cos(tilt)) / 2, z + (end * height * Math.sin(tilt)) / 2)))
}
const WAY = Array.from({ length: 201 }, (_, step) => step / 200)
/** Places in the hand: in the middle of the ledger, above the sign, and low in front of the desk. */
const HANDS = [{ x: -900, y: 130, z: 900 }, { x: -1095, y: 180, z: 500 }, { x: -1000, y: 10, z: 400 }]

/** The closed ledger on its stand. */
const book = new Box3().setFromPoints([0, LEDGER.width].flatMap((x) => [0, LEDGER.height].flatMap((y) => [0, LEDGER.thickness].map((z) =>
  new Vector3(x - LEDGER.width / 2, y, z).applyMatrix4(onSlope()).applyMatrix4(new Matrix4().makeTranslation(STAND.x, 0, STAND.front))))))

void test('the card stands on the desk, below the sign and behind its turn', () => {
  const box = new Box3().setFromPoints(cornersOf(cardAtHome()))
  assert.ok(Math.abs(box.min.y - LIBRARY_CARD.foot) < 0.01)
  assert.ok(box.max.y < SIGN.low - 2, `${String(box.max.y)} mm high`)
  assert.ok(box.max.z < SIGN.z - REACH - 5 && box.min.z > DESK.back + 5)
})

void test('the card meets neither the turning sign nor the closed ledger on its way', () => {
  for (const hand of HANDS) {
    for (const value of WAY) {
      const box = new Box3().setFromPoints(cornersOf(cardOnWay(value, hand)))
      const isAtSign = box.max.z > SIGN.z - REACH - 5 && box.min.z < SIGN.z + REACH + 5
      if (isAtSign) assert.ok(box.min.x > SIGN.x + REACH + 5, `sign at ${String(value)}`)
      const isAtBook = box.max.z > book.min.z - 5 && box.min.z < book.max.z + 5 && box.max.x > book.min.x && box.min.x < book.max.x
      if (isAtBook) assert.ok(box.min.y > book.max.y + 3, `ledger at ${String(value)}: ${String(box.min.y)}`)
    }
  }
})

void test('the way starts in the block and ends in the hand', () => {
  for (const hand of HANDS) {
    assert.deepEqual(cardOnWay(0, hand), cardAtHome())
    const { x, y, z, tilt } = cardOnWay(1, hand)
    assert.deepEqual([x, y, z, Math.abs(tilt)], [hand.x, hand.y, hand.z, 0])
  }
})
