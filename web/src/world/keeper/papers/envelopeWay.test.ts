import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Rect } from '../../papers/rect.ts'
import { LEDGER, listOf, PAGE, planLedger, placeStrip, STRIP as IN_SLITS } from '../ledgerPlan.ts'
import { hiddenScale, placeSealed, placeSheet, wayBehind, type BehindStrip } from './envelopeWay.ts'
import { READER_SHEET } from './stripForm.ts'
import { placeInHand } from './stripPlace.ts'

const STRIP: Rect = { left: 740, top: 180, width: 577, height: 311 }
const PLAN: BehindStrip = { strip: STRIP, size: { width: 470, height: 336 }, toward: 'left', behind: 2214, front: 2274 }
const TO = { x: 720, y: 430 }

void test('the envelope never goes through the strip on its way behind it', () => {
  for (const toward of ['left', 'right', 'up', 'down'] as const) {
    for (let step = 0; step <= 200; step++) {
      const { x, y, z, scale } = wayBehind(step / 200, TO, { ...PLAN, toward })
      const isBetween = z > PLAN.behind + 0.01 && z < PLAN.front - 0.01
      if (!isBetween) continue
      const [half, tall] = [(PLAN.size.width * scale) / 2, (PLAN.size.height * scale) / 2]
      const isApart = x + half < STRIP.left || x - half > STRIP.left + STRIP.width || y + tall < STRIP.top || y - tall > STRIP.top + STRIP.height
      assert.ok(isApart, `${toward} ${String(step)}`)
    }
  }
})

void test('the way ends in the hand and behind the strip, and nothing of the envelope is out there', () => {
  assert.deepEqual(wayBehind(1, TO, PLAN), { ...TO, z: PLAN.front, scale: 1 })
  const { x, y, z, scale } = wayBehind(0, TO, PLAN)
  assert.equal(z, PLAN.behind)
  assert.equal(scale, hiddenScale(STRIP, PLAN.size))
  assert.ok(x - (PLAN.size.width * scale) / 2 > STRIP.left && x + (PLAN.size.width * scale) / 2 < STRIP.left + STRIP.width)
  assert.ok(y - (PLAN.size.height * scale) / 2 > STRIP.top && y + (PLAN.size.height * scale) / 2 < STRIP.top + STRIP.height)
})

void test('the way has no jump', () => {
  let before = wayBehind(0, TO, PLAN)
  for (let step = 1; step <= 1000; step++) {
    const now = wayBehind(step / 1000, TO, PLAN)
    assert.ok(Math.hypot(now.x - before.x, now.y - before.y) < 5 && Math.abs(now.z - before.z) < 1)
    before = now
  }
})

void test('a sealed envelope waits beside its strip and never over its words', () => {
  const screen = { width: 1440, height: 860 }
  const beside = placeSealed(PLAN.size, { strip: STRIP, page: { left: 107, top: 30, width: 613, height: 800 }, screen, foot: 790 })
  assert.ok(beside.left + beside.width < STRIP.left)
  const narrow: Rect = { left: 20, top: 90, width: 380, height: 210 }
  const below = placeSealed(PLAN.size, { strip: narrow, page: null, screen: { width: 420, height: 700 }, foot: 600 })
  assert.ok(below.top >= narrow.top + narrow.height && below.top + below.height <= 700)
})

void test('the sheet with the link is beside its strip, or it covers the complete strip, in each window', () => {
  for (const [width, height] of [[1920, 1080], [1440, 860], [1150, 650], [820, 600], [844, 390], [780, 400], [667, 375], [700, 900], [690, 900], [420, 760], [390, 844], [360, 640]] as const) {
    const plan = planLedger(width, height)
    const { unit, fold, top, hasTwoPages } = plan
    for (const index of [1, 5, 9, 11, 15, 19]) {
      const name = `${String(width)}x${String(height)}, strip ${String(index)}`
      const { page, top: slot } = placeStrip(index, listOf(20))
      const isLeftHand = hasTwoPages && page % 2 === 0
      const first = placeInHand(plan, READER_SHEET, { left: 0, top: slot * unit, width: IN_SLITS.width * unit, height: IN_SLITS.height * unit }, isLeftHand, { width, height })
      const strip = { ...first, height: first.height * READER_SHEET.panels }
      const wide = LEDGER.width * unit
      const opposite = hasTwoPages ? { left: isLeftHand ? fold - wide : fold, top, width: wide, height: LEDGER.height * unit } : null
      const sheet = placeSheet({ strip, page: opposite, screen: { width, height }, foot: top + (LEDGER.height - PAGE.foot) * unit }, Math.max(12.96, unit * 5.6), 250)
      assert.ok(first.width >= 2 * READER_SHEET.width - 1 || width < 780, `The words need space, ${name}`)
      assert.ok(first.left >= 0 && first.left + first.width <= width && strip.top >= 0 && strip.top + strip.height <= height, name)
      const isBeside = sheet.left + sheet.width < strip.left || sheet.left > strip.left + strip.width
      const isOver = sheet.left <= strip.left && sheet.left + sheet.width >= strip.left + strip.width && sheet.top <= strip.top && sheet.top + sheet.height >= strip.top + strip.height
      assert.ok(isBeside || isOver, name)
      assert.ok(sheet.left >= 0 && sheet.top >= 0 && sheet.left + sheet.width <= width && sheet.top + sheet.height <= height, name)
      if (width >= 820 && height >= 600) assert.ok(isBeside, name)
    }
  }
})
