import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PRESSED_AT, sealingAt, SEALING_SECONDS } from './sealingTime.ts'

const STEPS = 400
const times = Array.from({ length: STEPS + 1 }, (_, step) => (step / STEPS) * SEALING_SECONDS)

void test('the wax grows only below the stick, and it gets its face only from the stamp', () => {
  for (const seconds of times) {
    const { wax, pressed, stick, stamp } = sealingAt(seconds)
    if (wax > 0.001 && wax < 0.999) assert.ok(stick && stick.away < 0.01, `The wax grows alone at ${String(seconds)}.`)
    if (pressed > 0.001 && pressed < 0.999) assert.ok(stamp && stamp.away < 0.01 && stamp.height < 0.4)
  }
  assert.deepEqual(sealingAt(PRESSED_AT).stamp?.height, 0)
})

void test('the two tools come from outside of the window and go back there, and they are never over the seal together', () => {
  for (const tool of ['stick', 'stamp'] as const) {
    const held = times.map((seconds) => sealingAt(seconds)[tool]).filter((each) => each !== null)
    assert.ok((held[0]?.away ?? 0) > 0.98 && (held.at(-1)?.away ?? 0) > 0.98, tool)
    for (const [index, each] of held.entries()) if (index > 0) assert.ok(Math.abs(each.away - (held[index - 1]?.away ?? 0)) < 0.05, tool)
  }
  assert.ok(times.every((seconds) => {
    const { stick, stamp } = sealingAt(seconds)
    return !stick || !stamp || stick.away + stamp.away > 0.9
  }))
  assert.equal(sealingAt(SEALING_SECONDS).stamp, null)
})
