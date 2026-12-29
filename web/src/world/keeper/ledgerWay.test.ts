import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DESK } from '../deskPlan.ts'
import { LIP, STAND } from './ledgerForm.ts'
import { COVER, LEDGER, planLedger } from './ledgerPlan.ts'
import { poseInHand, poseOnStand, poseOnWay, type LedgerPose } from './ledgerWay.ts'

/** The camera and the desk at the keeper's side, as the room has them in these windows. */
const ROOMS = [
  { window: { width: 1150, height: 650 }, view: { x: 576.5, y: 358.15, height: 804.3, distance: 2861.46 }, desk: { x: 1476.5, y: 252.93, z: 1484.98 } },
  { window: { width: 820, height: 600 }, view: { x: 419.66, y: 353, height: 794, distance: 2824.8 }, desk: { x: 1239.04, y: 262.56, z: 1554.2 } },
  { window: { width: 1920, height: 1080 }, view: { x: 576.5, y: 356.22, height: 800.44, distance: 2847.7 }, desk: { x: 1476.5, y: 220.14, z: 1266.51 } },
  { window: { width: 3440, height: 1440 }, view: { x: 576.5, y: 353, height: 794, distance: 2824.8 }, desk: { x: 1476.5, y: 215.66, z: 1243.61 } },
]
const STEPS = 200

/** Points on the outline of the closed ledger from the side, with its boards. */
function outline({ y, z, tilt, size }: LedgerPose) {
  const { height, thickness, over } = LEDGER
  const parts = Array.from({ length: 41 }, (_, step) => step / 40)
  const [long, short] = [parts.map((part) => mixed(-over, height + over, part)), parts.map((part) => part * thickness)]
  const points = [...long.flatMap((up) => [[up, 0], [up, thickness]] as const), ...short.flatMap((out) => [[-over, out], [height + over, out]] as const)]
  return points.map(([up, out]) => ({
    y: y + size * (up * Math.cos(tilt) - out * Math.sin(tilt)),
    z: z + size * (up * Math.sin(tilt) + out * Math.cos(tilt)),
  }))
}
const mixed = (from: number, to: number, share: number) => from + (to - from) * share

void test('the ledger in the hand has the place and the size of the plan', () => {
  for (const { window, view, desk } of ROOMS) {
    const plan = planLedger(window.width, window.height)
    const hand = poseInHand(plan, view, window, desk.z)
    const front = hand.z + (LEDGER.thickness - LEDGER.board) * hand.size
    const pixels = ((window.height / view.height) * view.distance) / (view.distance - front)
    const top = window.height / 2 - (hand.y + LEDGER.height * hand.size - view.y) * pixels
    const middle = window.width / 2 + (hand.x + (COVER / 2) * hand.size - view.x) * pixels
    assert.ok(Math.abs(top - plan.top) < 0.01, `${String(window.width)}: the upper edge is at ${String(top)}, and the plan has ${String(plan.top)}.`)
    assert.ok(Math.abs(middle - plan.fold) < 0.01)
    assert.ok(hand.size > 0.85 && hand.size < 1.0001, `${String(window.width)}: the size is ${String(hand.size)}.`)
  }
})

void test('while the ledger opens, its pages keep their distance, and the fold comes to the place of the plan', () => {
  for (const { window, view, desk } of ROOMS) {
    const plan = planLedger(window.width, window.height)
    const closed = poseInHand(plan, view, window, desk.z)
    // Half of the pages are on the cover then.
    const plane = LEDGER.thickness / 2
    const open = poseInHand(plan, view, window, desk.z, 1, plane)
    const front = open.z + plane * open.size
    assert.ok(Math.abs(front - (closed.z + (LEDGER.thickness - LEDGER.board) * closed.size)) < 1e-9)
    const pixels = ((window.height / view.height) * view.distance) / (view.distance - front)
    assert.ok(Math.abs(window.width / 2 + (open.x - view.x) * pixels - plan.fold) < 0.01)
    assert.equal(open.size, closed.size)
  }
})

void test('on its way, the ledger goes neither through its stand nor through the desk', () => {
  for (const { window, view, desk } of ROOMS) {
    const [stand, hand] = [poseOnStand(desk), poseInHand(planLedger(window.width, window.height), view, window, desk.z)]
    /** The lip and the front ends of the cheeks beside it. */
    const lip = { back: desk.z + STAND.front + LIP.back, front: desk.z + STAND.front + STAND.cheek.front, top: desk.y + STAND.cheek.height }
    for (let step = 0; step <= STEPS; step++) {
      const share = step / STEPS
      const pose = poseOnWay(share, stand, hand)
      for (const { y, z } of outline(pose)) {
        const name = `${String(window.width)}, at ${String(share)}`
        if (z < desk.z + DESK.front) assert.ok(y > desk.y, `${name}: the ledger is in the desk.`)
        // Above the board of the stand, the ledger must not come below its slope.
        const behind = desk.z + STAND.front - STAND.back - z
        if (behind > 0) assert.ok(y >= desk.y + STAND.low + behind * Math.tan(STAND.slope) - 0.01, `${name}: the ledger is in the board of the stand.`)
        if (z > lip.back && z < lip.front) assert.ok(y > lip.top, `${name}: the ledger is in the lip.`)
      }
    }
  }
})

void test('the way starts on the stand and ends in the hand, and it never turns back', () => {
  for (const { window, view, desk } of ROOMS) {
    const [stand, hand] = [poseOnStand(desk), poseInHand(planLedger(window.width, window.height), view, window, desk.z)]
    assert.deepEqual(poseOnWay(0, stand, hand), stand)
    for (const [key, value] of Object.entries(poseOnWay(1, stand, hand))) assert.ok(Math.abs(value - hand[key as keyof LedgerPose]) < 1e-9)
    let last = stand
    for (let step = 1; step <= STEPS; step++) {
      const pose = poseOnWay(step / STEPS, stand, hand)
      assert.ok(pose.z >= last.z && pose.tilt >= last.tilt)
      last = pose
    }
  }
})
