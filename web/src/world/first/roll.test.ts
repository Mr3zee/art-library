import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BANDS, placeCloth } from './roll.ts'

/** Where a line of the shutter is on the window. */
function place(index: number, line: number, lifted: number) {
  const band = BANDS[index]
  assert.ok(band)
  const [, move = '', scale = ''] = /translateY\((.+)px\) scaleY\((.+)\)/.exec(placeCloth(band, lifted)) ?? []
  return Number(move) + line * Number(scale)
}

void test('the shutter has no gap between its flat part and the drum, also while it rolls up', () => {
  for (const lifted of [-5, 0, 333, 1400]) {
    let line = (BANDS[0]?.top ?? 0) + lifted
    for (let index = 1; index < BANDS.length; index++) {
      const band = BANDS[index]
      assert.ok(band.height)
      const lower = band.top + band.height
      assert.ok(Math.abs(place(index, line, lifted) - lower) < 0.8, `band ${String(index)} at ${String(lifted)}`)
      line -= band.height / band.scale
      assert.equal(lower, BANDS[index - 1]?.top)
    }
  }
  assert.equal(BANDS.at(-1)?.top, 0)
})
