import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SEASON_PICTURE, SLOT_MM } from './canForm.ts'
import { seasonNumber } from './canShader.ts'
import { CANS_OF_CASE, planSeries, posterOnRim, SEASON_CAN, shapeOf, slotOf, wholeWidth } from './seriesPlan.ts'
import { foldsAt, foldStrip } from './stripGeometry.ts'
import { CASE_WALL_MM } from './travelCaseForm.ts'
import { farthestRun, planStrip, ringsOf, rowPlace, runTo, STRIP_PLACE } from './stripPlan.ts'

const WINDOWS = [[1150, 650], [1920, 1080], [2560, 1440], [820, 600], [390, 844]] as const
const SEASONS = [1, 5, 20, 21, 40, 150]

for (const [width, height] of WINDOWS) {
  void test(`the can, the strip, and the card of a series are in a window of ${String(width)} × ${String(height)}`, () => {
    for (const seasons of SEASONS) for (const isCardOut of [false, true]) {
      const { strip, can, card, scale } = planSeries(width, height, shapeOf(seasons, 0), isCardOut)
      const name = `${String(seasons)} seasons, ${isCardOut ? 'with' : 'without'} a card`
      assert.ok(strip.left >= 0 && strip.left + strip.width <= width && strip.top + strip.height <= height, name)
      assert.ok(can.x + can.radius <= width && can.y - can.radius >= 0, name)
      if (isCardOut) assert.ok(card.left >= 0 && card.left + card.width <= width && card.top >= 0 && card.top + card.height <= height, name)
      // The smallest letters of the strip have 11 pixels then. A telephone has a smaller limit.
      if (width >= 820) assert.ok(scale >= 1.2, `${name}: ${String(scale)}`)
    }
  })
}

void test('a case has the width of the design, and season 21 is in the second one', () => {
  assert.deepEqual([1, 2, 5, 9, 20].map(wholeWidth), [44, 51, 109, 187, 400])
  assert.deepEqual(shapeOf(40, 25), { width: 400, hasOther: true })
  assert.equal(shapeOf(21, 20).width, 44)
})

void test('the cans are in the middle of their case, and none is in a wall', () => {
  for (const cans of [1, 2, 5, 20]) {
    const [first, last] = [slotOf(0, cans), slotOf(cans - 1, cans) + SEASON_CAN.thickness]
    assert.ok(first >= CASE_WALL_MM && Math.abs(first - (wholeWidth(cans) - last)) < 0.5, `${String(cans)} cans: ${String(first)}, ${String(last)}`)
  }
})

void test('the strip shows at most eight rows, and the run brings each season into the view', () => {
  for (const seasons of SEASONS) {
    const plan = planStrip(400, Array.from({ length: seasons }, (_, index) => String(index + 1)))
    assert.ok(plan.viewHeight / plan.rowHeight <= 8.001)
    for (let index = 0; index < seasons; index++) {
      const run = runTo(plan, index, 0)
      const { top, height, left, width } = rowPlace(plan, index)
      assert.ok(run <= farthestRun(plan) && top - run >= 0 && top - run + height <= plan.viewHeight + 0.001, `season ${String(index + 1)} of ${String(seasons)}`)
      assert.ok(left + width <= 400)
    }
  }
})

void test('a year as the number of a season has more space', () => {
  assert.ok(planStrip(300, ['1', '1998']).numberWidth > planStrip(300, ['1', '20']).numberWidth)
})

void test('each episode has a ring in its place, and no ring lies on another one', () => {
  for (const count of [1, 2, 7, 13, 24]) for (const isSingle of [false, true]) {
    const area = { width: 150, height: isSingle ? 96 : 19 }
    const { pitch, rings } = ringsOf(area, count, isSingle)
    const radius = pitch * 0.36
    assert.equal(rings.length, count)
    rings.forEach(({ x, y }, index) => {
      assert.ok(x - radius >= 0 && x + radius <= area.width && y - radius >= 0 && y + radius <= area.height, `ring ${String(index + 1)} of ${String(count)}`)
      for (const other of rings.slice(0, index)) assert.ok(Math.hypot(other.x - x, other.y - y) > 2 * radius)
    })
  }
})

void test('the strip folds into its lid, and comes out without a hole to its complete width', () => {
  for (const [windowWidth, windowHeight] of WINDOWS) for (const seasons of SEASONS) {
    const shape = shapeOf(seasons, 0)
    const plan = planSeries(windowWidth, windowHeight, shape, false)
    const width = plan.strip.width / plan.scale - STRIP_PLACE.sides
    const folds = foldStrip((plan.strip.left - plan.hinge.left) / plan.scale + STRIP_PLACE.left, width, shape.width)
    const name = `${String(seasons)} seasons in ${String(windowWidth)} × ${String(windowHeight)}`
    for (const { from, to } of foldsAt(folds, 0)) for (const { x } of [from, to]) assert.ok(x >= 0 && x <= shape.width, `${name}: ${String(x)}`)
    for (const out of [0, 0.3, 0.7, 1]) foldsAt(folds, out).forEach((each, index, all) => {
      const before = all.at(index - 1)
      if (index > 0 && before) assert.ok(Math.abs(each.from.x - before.to.x) < 0.001, name)
    })
    const open = foldsAt(folds, 1)
    assert.ok((open.at(-1)?.to.x ?? 0) - (open[0]?.from.x ?? 0) > width * 0.995, name)
  }
})

void test('no group of cans shows a cut piece of the poster beside the whole one: the groups differ by one can, and each has the width of the picture', () => {
  for (let cans = 1; cans <= CANS_OF_CASE; cans++) {
    const numbers = Array.from({ length: cans }, (_, index) => posterOnRim(index, cans))
    const groups: number[] = []
    for (let first = 0; first < cans; first += groups.at(-1) ?? 1) {
      const size = Array.from({ length: cans }, (_, count) => count + 1).find((count) => seasonNumber(0, count) === numbers[first]) ?? assert.fail(`A group starts in its middle: ${numbers.join()}`)
      assert.deepEqual(numbers.slice(first, first + size), Array.from({ length: size }, (_, index) => seasonNumber(index, size)))
      groups.push(size)
    }
    assert.ok(Math.max(...groups) - Math.min(...groups) <= 1, `${String(cans)} cans: ${groups.join()}`)
    if (groups.length > 1) assert.ok(Math.min(...groups) * SLOT_MM > SEASON_PICTURE.least - 1, `${String(cans)} cans: ${groups.join()}`)
  }
})
