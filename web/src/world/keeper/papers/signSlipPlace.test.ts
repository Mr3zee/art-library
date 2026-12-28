import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeSignSlip, SIGN_SLIP } from './signSlipPlace.ts'

void test('the slip is complete in the window and doesn\'t cover the sign', () => {
  for (const [width, height, sign] of [
    [1440, 860, { left: 250, top: 380, width: 160, height: 110 }],
    [1150, 650, { left: 130, top: 300, width: 125, height: 90 }],
    [820, 600, { left: 60, top: 280, width: 120, height: 85 }],
    [844, 390, { left: 100, top: 150, width: 90, height: 60 }],
    [667, 375, { left: 60, top: 140, width: 85, height: 60 }],
    [390, 844, { left: 120, top: 330, width: 150, height: 100 }],
  ] as const) {
    const slip = placeSignSlip(sign, { width, height })
    assert.ok(slip.left >= 0 && slip.top >= 0 && slip.left + slip.width <= width && slip.top + slip.height <= height)
    const isApart = slip.left >= sign.left + sign.width || slip.top >= sign.top + sign.height
    assert.ok(isApart, `The slip covers the sign at ${String(width)}x${String(height)}.`)
  }
  assert.equal(placeSignSlip(null, { width: 800, height: 600 }).width, SIGN_SLIP.width)
})
