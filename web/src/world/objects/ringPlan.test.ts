import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LEAST_AIR_MM, planNearView, planTags, QUESTION, RING_LOW, RING_TAGS, STEP_MM, viewOn, type TagState } from './ringPlan.ts'
import { TAG } from './tagForm.ts'

const ringOf = (count: number): TagState[] => Array.from({ length: RING_TAGS }, (_, index) => (index < count ? 'label' : 'blank'))
const RAIL_MM = 17.4

void test('each name is visible below the tag in front of it, and a blank tag shows nothing below the names', () => {
  for (let count = 1; count <= RING_TAGS; count++) {
    const { places, question } = planTags(ringOf(count))
    for (const [index, back] of places.entries()) {
      const front = places.at(Math.max(0, index - 1))
      if (!front || index === 0) continue
      assert.ok(front.z - back.z > TAG.thickness)
      assert.ok(Math.abs(front.y - back.y - (index < count ? STEP_MM : 0)) < 0.01, `${String(count)}: ${String(index)}`)
    }
    // The words of the question are below the last tag. With one label, the eyelet of the question is above the name.
    const last = Math.min(...places.map(({ y }) => y)) + TAG.eye - TAG.height
    assert.ok(Math.abs(last - (question.y + TAG.eye - QUESTION.height) - QUESTION.visible) < 0.01)
    assert.ok(question.y < (places[0]?.y ?? 0) + (count === 1 ? 8.51 : 0) && question.y < RING_LOW - 7.9)
    if (count === 1) assert.ok(question.y - TAG.eyelet > (places[0]?.y ?? 0) + TAG.eye + 0.8)
  }
})

void test('a tag that got blank or that the reader tore off covers no name, and all other tags keep their order', () => {
  for (const state of ['blank', 'stub'] as const) {
    for (let index = 0; index < 3; index++) {
      const tags = ringOf(3)
      tags[index] = state
      const { places } = planTags(tags)
      const names = places.filter((_, at) => tags[at] === 'label').map(({ y }) => y)
      assert.equal(new Set(names).size, 2)
      places.forEach(({ y }, at) => {
        const behind = places.find((_, other) => other > at && tags[other] === 'label')
        if (behind && tags[at] !== 'stub') assert.ok(y - behind.y > STEP_MM - 0.01, `${state} ${String(index)}: ${String(at)}`)
      })
    }
  }
})

void test('the tags hang in front of the rail of the wall', () => {
  assert.ok(LEAST_AIR_MM > RAIL_MM + 0.5, String(LEAST_AIR_MM))
})

void test('the near view shows all tags, or it can go to each of them, and the words are large enough', () => {
  for (const [width, height] of [[1440, 900], [1150, 650], [1000, 420], [390, 844], [844, 390], [320, 568]] as const) {
    for (let count = 1; count <= RING_TAGS; count++) {
      const { places, bottom } = planTags(ringOf(count))
      const view = planNearView(bottom, { width, height }, 14)
      const name = `${String(count)} in ${String(width)}x${String(height)}`
      assert.ok(view.scale >= 2.6 && QUESTION.width * view.scale <= width - 28, `${name}: ${String(view.scale)}`)
      const half = height / 2 / view.scale
      assert.ok(view.low - half <= bottom && view.high + half >= 9, name)
      for (const { y } of places) {
        const middle = viewOn(view, y)
        assert.ok(middle - half < y + TAG.eye - TAG.height && middle + half > y, name)
      }
      if (width === 1440) assert.equal(view.low, view.high, name)
    }
  }
})
