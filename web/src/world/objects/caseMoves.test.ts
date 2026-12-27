import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARD, CASE, CASE_END } from './caseForm.ts'
import { cardPose, casePose, labelPose, LOOSE, restOf, uncovered, type Pose } from './caseMoves.ts'
import { planCases, RING_CASES, RING_LOW } from './ringPlan.ts'

const LABEL_MM = 93
/** The free wall below the hook in the room of the books. */
const FREE = 250
const rests = planCases(RING_CASES, FREE).places.map(restOf)
const farOf = (a: Pose, b: Pose) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/** No step of a motion is a jump. */
function movesSmoothly(poseAt: (share: number) => Pose, name: string) {
  for (let step = 1; step <= 200; step++) {
    const [from, to] = [poseAt((step - 1) / 200), poseAt(step / 200)]
    assert.ok(farOf(from, to) < 6 && Math.abs(from.turn - to.turn) < 0.12, `${name} at ${String(step / 200)}`)
  }
}

void test('a case starts in its fan, and the chosen one ends level', () => {
  for (const rest of rests) {
    assert.ok(farOf(casePose(rest, 0, 0), rest) < 1e-9)
    assert.equal(casePose(rest, 1, 0).turn, 0)
    assert.ok(Math.abs(casePose(rest, 1, 1).turn - Math.PI / 2) < 1e-9)
    movesSmoothly((share) => casePose(rest, share, 0), 'to the front')
    movesSmoothly((share) => casePose(rest, 1, share), 'level')
  }
})

void test('the twine of a chosen case keeps its length while the case swings up', () => {
  const rest = rests[0]
  const long = (share: number) => {
    const { x, y } = casePose(rest, 1, share)
    return Math.hypot(x, y - RING_LOW)
  }
  for (let step = 0; step <= 50; step++) assert.ok(Math.abs(long(step / 50) - long(0)) < 1e-6)
  // The twine is long enough to come to the front from each place of the upper fan.
  for (const one of rests) assert.ok(Math.hypot(one.x, one.y - RING_LOW) > Math.hypot(casePose(one, 1, 0).x, casePose(one, 1, 0).y - RING_LOW) - 1e-6)
})

void test('the card leaves its case before the case swings up, it stays above the floor, and it ends level below the case', () => {
  const rest = rests[2]
  const poseAt = (shown: number) => cardPose(rest, 1, shown)
  movesSmoothly(poseAt, 'card')
  assert.equal(poseAt(0).isOut, false)
  for (let step = 0; step <= 100; step++) {
    const shown = step / 100
    const [pose, tilted, card] = [casePose(rest, 1, shown), casePose(rest, 1, 0.35), poseAt(shown)]
    // The case only tilts until the card is out of its open end.
    if (pose.turn > tilted.turn + 1e-9) {
      const [dx, dy] = [poseAt(0.35).x - tilted.x, poseAt(0.35).y - tilted.y]
      assert.ok(dy * Math.cos(tilted.turn) - dx * Math.sin(tilted.turn) + CARD.long / 2 < CASE_END, String(shown))
    }
    // The floor of the room of the films is 248 mm below the hook.
    const low = card.y - (Math.cos(card.turn) * CARD.long + Math.sin(card.turn) * CARD.wide) / 2
    assert.ok(low > -246, `${String(shown)}: ${low.toFixed(1)}`)
  }
  const [level, card] = [casePose(rest, 1, 1), poseAt(1)]
  assert.ok(Math.abs(card.turn - Math.PI / 2) < 1e-9 && card.open === 1)
  assert.ok(card.y + CARD.wide / 2 < level.y - CASE.width / 2)
  // The front leaf covers all words at the start, and none at the end.
  assert.ok(uncovered(0) < 1e-9 && Math.abs(uncovered(1) - 1) < 1e-9 && Math.abs(uncovered(0.5) - 0.5) < 1e-9)
})

void test('a label comes out of the open end of its case and ends level in front of all cases', () => {
  const pose = casePose(rests[0], 1, 0)
  movesSmoothly((share) => labelPose(pose, share, LABEL_MM), 'label')
  assert.ok(farOf(labelPose(pose, 1, LABEL_MM), LOOSE) < 1e-9)
  for (let step = 0; step <= 100; step++) {
    const { z, turn } = labelPose(pose, step / 100, LABEL_MM)
    // It turns only in front of the case.
    if (turn > -Math.PI / 2 + 1e-6) assert.ok(z > pose.z, String(step))
  }
})
