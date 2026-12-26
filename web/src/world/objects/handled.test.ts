import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Handled } from './handled.ts'

// The springs ask the browser for the setting of the reader.
Object.assign(globalThis, { window: { matchMedia: () => ({ matches: false }) } })

/** The values of each frame until the thing is at rest. */
function framesOf(handled: Handled): number[] {
  const values = [handled.value]
  for (let frame = 0; frame < 600 && handled.step(1 / 60); frame++) values.push(handled.value)
  return [...values, handled.value]
}

void test('a thing in a hand starts softly, never goes past its end, and lands with speed', () => {
  const handled = new Handled(0, 0.0005, { duration: 0.5, bounce: 0 }, 0.07)
  handled.aim(1)
  const values = framesOf(handled)
  const steps = values.slice(1).map((value, index) => value - (values[index] ?? 0))
  const fastest = Math.max(...steps)
  assert.equal(values.at(-1), 1)
  assert.ok(steps.every((step) => step >= 0) && Math.max(...values) === 1)
  assert.ok((steps[0] ?? 1) < fastest / 8, 'the first step is not soft')
  const creeping = values.filter((value) => value > 0.98 && value < 1).length
  assert.ok(creeping <= 6, `it creeps for ${String(creeping)} frames`)
})

void test('a thing in a hand turns back on its way and comes home', () => {
  const handled = new Handled(0, 0.0005, { duration: 0.5, bounce: 0 }, 0.07)
  handled.aim(1)
  for (let frame = 0; frame < 20; frame++) handled.step(1 / 60)
  assert.ok(handled.value > 0 && handled.value < 1)
  handled.aim(0)
  assert.equal(framesOf(handled).at(-1), 0)
})
