import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Spot } from '../../objects/LiveForm.ts'
import { STRIP } from '../ledgerPlan.ts'
import { flatPanels, INVITE_SHEET, placeOnSheet, placePanels, READER_SHEET, tearAt, type StripPose } from './stripForm.ts'

const SHEET = READER_SHEET
const COUNTS = [READER_SHEET.panels, INVITE_SHEET.panels]
const FLAT: StripPose = { open: 1, lift: 0, notch: 0, fall: null }
const at = (x: number, down: number, pose: Partial<StripPose> = {}, half: 'left' | 'right' = 'right'): Spot => {
  const spot = { x: 0, y: 0, z: 0, tint: 1 }
  const now = { ...FLAT, ...pose }
  placeOnSheet(x, down, half, now, placePanels(now.open, SHEET.panels), SHEET, spot)
  return spot
}
const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

void test('a folded strip has the size of the strip in its slits, and its first panel is in front', () => {
  for (const count of COUNTS) for (const [panel, { y, z, angle }] of placePanels(0, count).entries()) {
    const end = y - Math.cos(angle) * STRIP.height
    assert.ok(Math.max(Math.abs(y), Math.abs(end)) <= STRIP.height / 2 + 0.01, `panel ${String(panel)} is behind the first one`)
    assert.ok(panel === 0 ? z === 0 : z < 0)
  }
})

void test('an open strip is one flat sheet', () => {
  for (const count of COUNTS) {
    for (const [panel, { y, z }] of placePanels(1, count).entries()) {
      assert.ok(Math.abs(y - STRIP.height * (0.5 - panel)) < 1e-9)
      assert.ok(Math.abs(z) < 1e-9)
    }
    assert.equal(flatPanels(0, count), 1)
    assert.equal(flatPanels(1, count), count)
  }
})

void test('the panels stay together while the strip unfolds, and none goes through the page below', () => {
  for (const count of COUNTS) for (let open = 0; open <= 1; open += 0.05) {
    const panels = placePanels(open, count)
    for (const [index, { y, z, angle }] of panels.entries()) {
      const next = panels.at(index + 1)
      if (index + 1 < panels.length && next) assert.ok(Math.hypot(y - Math.cos(angle) * STRIP.height - next.y, z - Math.sin(angle) * STRIP.height - next.z) <= 0.26)
      assert.ok(z > -STRIP.height * 1.1, `at ${open.toFixed(2)}, panel ${String(index)} is ${z.toFixed(1)} mm behind`)
    }
  }
})

void test('the lifted corner keeps the length of the paper and comes to the front', () => {
  const [w, h] = [SHEET.width, SHEET.height]
  for (let step = 0; step < 20; step++) {
    const [a, b] = [at(w - step, h - step, { lift: 1 }), at(w - step - 1, h - step - 1, { lift: 1 })]
    assert.ok(Math.abs(distance(a, b) - Math.SQRT2) < 0.06)
    assert.ok(a.z >= 0)
  }
  assert.ok(at(w, h, { lift: 1 }).z > 5)
  assert.deepEqual(at(w / 2, h / 2, { lift: 1 }), at(w / 2, h / 2))
})

void test('the first tear opens only the upper edge', () => {
  const tear = tearAt(7, 0, SHEET)
  const wide = (down: number) => at(tear, down, { notch: 1 }, 'right').x - at(tear, down, { notch: 1 }, 'left').x
  assert.ok(wide(0) > 2)
  assert.ok(wide(5) > 1 && wide(5) < wide(0))
  assert.equal(wide(10), 0)
})
