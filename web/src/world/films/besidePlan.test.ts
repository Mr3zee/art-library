import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Rect } from '../papers/rect.ts'
import { planBeside, planSeriesBeside, type BesidePlan } from './besidePlan.ts'
import { planCan } from './canPlan.ts'
import { planSeries, wholeWidth } from './seriesPlan.ts'

/** The tag has space for its words, it is in the window, and it doesn't touch the table. */
function checkTag(name: string, { left, top, width, height }: Rect, { x, y, unit }: BesidePlan['table'], [wide, high]: readonly [number, number]) {
  assert.ok(left >= -0.01 && left + width <= wide + 0.01 && top >= -0.01 && top + height <= high + 0.01, `${name}: the tag is in the window.`)
  assert.ok(width >= 230, `${name}: the tag has ${width.toFixed(0)} pixels.`)
  assert.ok(left + width < x - 119 * unit || top > y + 131 * unit, `${name}: the tag touches the table.`)
}

void test('the lid and the light table are in each window, and they don’t touch', () => {
  for (const [width, height] of [[1150, 650], [1440, 900], [2560, 1300], [1024, 768], [844, 390], [390, 844], [360, 640], [768, 1024]] as const) {
    const { lid: { radius }, lid: disc } = planCan(width, height)
    const { lid, table, tag } = planBeside(width, height, disc)
    const name = `${String(width)} × ${String(height)}`
    checkTag(name, tag, table, [width, height])
    // A window with the height of a phone on its side has no space for both, so the tag lies on the lower part of the lid.
    if (height > 400) assert.ok(tag.top > lid.y + radius, `${name}: the tag is below the lid.`)
    const [left, right, top, bottom] = [table.x - 119 * table.unit, table.x + 105 * table.unit, table.y - 131 * table.unit, table.y + 131 * table.unit]
    assert.ok(left >= 0 && right <= width && top >= 0 && bottom <= height, `${name}: the table is in the window.`)
    assert.ok(lid.x - radius >= 0 && lid.x + radius <= width && lid.y - radius >= 0 && lid.y + radius <= height, `${name}: the lid is in the window.`)
    const away = Math.hypot(Math.max(left - lid.x, 0, lid.x - right), Math.max(top - lid.y, 0, lid.y - bottom))
    assert.ok(away > radius + 4, `${name}: the lid is ${(away - radius).toFixed(0)} pixels beside the table.`)
    assert.ok(table.unit > 0.9, `${name}: one millimeter has ${table.unit.toFixed(2)} pixels.`)
  }
})

void test('the shut case, its can, and the light table are in each window, and they don’t touch', () => {
  for (const [width, height] of [[1150, 650], [1440, 900], [2560, 1300], [1024, 768], [844, 390], [390, 844], [360, 640], [768, 1024]] as const) for (const cans of [1, 4, 9, 20]) {
    const caseWidth = wholeWidth(cans)
    const { scale, hinge, can, table, tag } = planSeriesBeside(width, height, caseWidth, planSeries(width, height, { width: caseWidth, hasOther: false }, false).scale)
    const name = `${String(width)} × ${String(height)}, ${String(cans)} cans`
    checkTag(name, tag, table, [width, height])
    const boxes = [
      { left: tag.left, right: tag.left + tag.width, top: tag.top, bottom: tag.top + tag.height },
      { left: hinge.left, right: hinge.left + caseWidth * scale, top: hinge.top - 200 * scale, bottom: hinge.top },
      { left: can.x - can.radius, right: can.x + can.radius, top: can.y - can.radius, bottom: can.y + can.radius },
      { left: table.x - 119 * table.unit, right: table.x + 105 * table.unit, top: table.y - 131 * table.unit, bottom: table.y + 131 * table.unit },
    ]
    for (const [index, box] of boxes.entries()) {
      assert.ok(box.left >= -0.01 && box.right <= width + 0.01 && box.top >= -0.01 && box.bottom <= height + 0.01, `${name}: part ${String(index)} is in the window.`)
      for (const other of boxes.slice(index + 1)) assert.ok(box.right < other.left || other.right < box.left || box.bottom < other.top || other.bottom < box.top, `${name}: part ${String(index)} touches another one.`)
    }
    assert.ok(table.unit > 0.85, `${name}: one millimeter of the table has ${table.unit.toFixed(2)} pixels.`)
    assert.ok(scale > 0.3, `${name}: one millimeter of the case has ${scale.toFixed(2)} pixels.`)
  }
})
