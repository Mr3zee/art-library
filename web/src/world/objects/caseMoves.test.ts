import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../../design/validate.ts'
import { SoftSpring } from '../springs.ts'
import { CARD, CASE, CASE_END } from './caseForm.ts'
import { cardPose, casePose, labelPose, LOOSE, restOf, uncovered, type Pose } from './caseMoves.ts'
import { planCases, RING_CASES, RING_LOW } from './ringPlan.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../../design/warm-study.design.json', import.meta.url), 'utf8')))
Object.assign(globalThis, { window: { matchMedia: () => ({ matches: false }) } })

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

void test('the card leaves its case at the open end, it stays above the floor, and it ends level below the case', () => {
  const rest = rests[2]
  const poseAt = (shown: number) => cardPose(rest, 1, shown)
  movesSmoothly(poseAt, 'card')
  assert.equal(poseAt(0).isOut, false)
  for (let step = 0; step <= 100; step++) {
    const shown = step / 100
    const [pose, card] = [casePose(rest, 1, shown), poseAt(shown)]
    const [dx, dy] = [card.x - pose.x, card.y - pose.y]
    const [along, across] = [dy * Math.cos(pose.turn) - dx * Math.sin(pose.turn), dx * Math.cos(pose.turn) + dy * Math.sin(pose.turn)]
    // Until the card is out of the open end, it stays between the two layers. Then it goes past the end of the case in front of it, or beside it.
    const isPast = along + CARD.long / 2 < CASE_END
    const isBeside = across + CARD.wide / 2 < -CASE.width / 2
    if (!isPast && !isBeside && card.z < pose.z) assert.ok(Math.abs(across) < 0.6, `${String(shown)}: ${across.toFixed(2)}`)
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

void test('the card and its case move as one thing: they turn together, and the card speeds up one time and slows down one time', () => {
  for (const rest of rests) {
    for (const [from, to] of [[0, 1], [1, 0]] as const) {
      const shown = new SoftSpring(from, 0.003, tokens['motion.tuck'], tokens['motion.take'])
      shown.aim(to)
      const cornersNow = () => {
        const { x, y, turn } = cardPose(rest, 1, shown.value)
        assert.ok(Math.abs(turn - casePose(rest, 1, shown.value).turn) < 1e-9)
        return ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([right, up]) => [x + (Math.cos(turn) * right * CARD.wide - Math.sin(turn) * up * CARD.long) / 2, y + (Math.sin(turn) * right * CARD.wide + Math.cos(turn) * up * CARD.long) / 2] as const)
      }
      let before = cornersNow()
      const ways: number[] = []
      while (!shown.isAtRest) {
        // One picture of the catalog.
        for (let frame = 0; frame < 3; frame++) shown.step(1 / 60)
        const now = cornersNow()
        ways.push(Math.max(...now.map(([x, y], corner) => Math.hypot(x - (before[corner]?.[0] ?? 0), y - (before[corner]?.[1] ?? 0)))))
        before = now
      }
      const most = Math.max(...ways)
      assert.ok(most < 75, `${most.toFixed(0)} mm in 50 ms`)
      // It never stops on its way: between two fast pictures there is no slow one.
      ways.forEach((way, at) => {
        const least = Math.min(Math.max(...ways.slice(0, at + 1)), Math.max(...ways.slice(at)))
        assert.ok(way > least * 0.75 - 1, `${ways.map((each) => each.toFixed(0)).join(' ')} at ${String(at)}`)
      })
    }
  }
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
