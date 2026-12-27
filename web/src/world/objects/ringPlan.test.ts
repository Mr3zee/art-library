import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARD, CASE, CASE_DEPTH, CASE_END, WINDOW } from './caseForm.ts'
import { LEAST_AIR_MM, planCases, planNearView, RING_CASES, viewOn, type CasePlace } from './ringPlan.ts'

const RAIL_MM = 17.4

/** A point of a case in the room of the ring. */
const pointOf = ({ x, y, turn }: CasePlace, across: number, along: number) => ({ x: x + across * Math.cos(turn) - along * Math.sin(turn), y: y + across * Math.sin(turn) + along * Math.cos(turn) })

/** The point is on this case or on the end of its card. */
function isOn({ x, y, turn }: CasePlace, point: { x: number; y: number }): boolean {
  const [dx, dy] = [point.x - x, point.y - y]
  const [across, along] = [dx * Math.cos(turn) + dy * Math.sin(turn), dy * Math.cos(turn) - dx * Math.sin(turn)]
  return Math.abs(across) < CASE.width / 2 && along < CASE.eye && along > CASE_END - CARD.out
}

void test('no case covers a part of the window of another one', () => {
  for (let count = 1; count <= RING_CASES; count++) {
    const { places } = planCases(count)
    assert.equal(places.length, count)
    for (const [index, back] of places.entries()) {
      for (const [other, front] of places.entries()) {
        if (other === index || front.z < back.z) continue
        for (let step = 0; step <= 40; step++) {
          const along = WINDOW.y + (step / 40 - 0.5) * WINDOW.height
          for (const side of [-1, 1]) assert.ok(!isOn(front, pointOf(back, side * WINDOW.width / 2, along)), `${String(count)}: ${String(other)} covers ${String(index)} at ${String(along)}`)
        }
      }
    }
  }
})

void test('cases that lie on each other are never at the same depth', () => {
  const { places } = planCases(RING_CASES)
  for (const [index, one] of places.entries()) {
    for (const other of places.slice(index + 1)) {
      const isTouching = Array.from({ length: 200 }, (_, step) => pointOf(one, ((step % 2) - 0.5) * CASE.width, CASE.eye - (step / 200) * CASE.height)).some((point) => isOn(other, point))
      if (isTouching) assert.ok(Math.abs(one.z - other.z) > CASE_DEPTH, `${String(index)} at ${String(one.z)}, and one at ${String(other.z)}`)
    }
  }
})

void test('the cases hang in front of the rail of the wall', () => {
  assert.ok(LEAST_AIR_MM > RAIL_MM + 0.5, String(LEAST_AIR_MM))
})

void test('the near view shows all cases, or it can go to each of them, and the words are large enough', () => {
  for (const [width, height] of [[1440, 900], [1150, 650], [1000, 420], [390, 844], [844, 390], [320, 568]] as const) {
    for (let count = 1; count <= RING_CASES; count++) {
      const { places, bottom } = planCases(count)
      const view = planNearView(bottom, { width, height }, 14)
      const name = `${String(count)} in ${String(width)}x${String(height)}`
      assert.ok(view.scale >= 2.6 - 0.01 && CASE.height * view.scale <= width - 28, `${name}: ${String(view.scale)}`)
      const half = height / 2 / view.scale
      assert.ok(view.low - half <= bottom && view.high + half >= 9, name)
      for (const { y } of places) {
        const middle = viewOn(view, y + WINDOW.y)
        assert.ok(middle - half < y + WINDOW.y && middle + half > y + WINDOW.y, name)
      }
    }
  }
})
