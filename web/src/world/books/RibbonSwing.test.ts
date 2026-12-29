import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RibbonSwing } from './RibbonSwing.ts'

Object.assign(globalThis, { window: { matchMedia: () => ({ matches: false }) } })

const FRAME = 1 / 60
const SILK = { duration: 0.7, bounce: 0.6 }
const ONE = [0.2, 0.7] as const
const OTHER = [0.8, 0.3] as const

/** The angles of a ribbon in each frame while its book goes to the side and stops in one frame. */
function swingOf(chances: readonly [number, number]): number[] {
  const swing = new RibbonSwing(SILK, chances)
  let x = 0
  return Array.from({ length: 90 }, (_, frame) => {
    if (frame < 20) x += 800 * FRAME
    swing.step(x, FRAME)
    return swing.value
  })
}

void test('a ribbon never jumps in one frame, also when its book stops hard or gets another place', () => {
  const swing = new RibbonSwing(SILK, ONE)
  swing.step(0, FRAME)
  const values = [...swingOf(ONE), ...swingOf(OTHER)]
  swing.step(400, FRAME)
  assert.ok(Math.abs(swing.value) < 0.06, String(swing.value))
  const jumps = values.slice(1).map((value, index) => (index === 89 ? 0 : Math.abs(value - (values[index] ?? 0))))
  assert.ok(Math.max(...jumps) < 0.16, String(Math.max(...jumps)))
  assert.ok(Math.max(...values.map(Math.abs)) > 0.1, 'it swings')
})

void test('two books on one way swing differently, and one book swings the same each time', () => {
  const [one, other] = [swingOf(ONE), swingOf(OTHER)]
  assert.deepEqual(swingOf(ONE), one)
  assert.ok(Math.max(...one.map((value, index) => Math.abs(value - (other[index] ?? 0)))) > 0.08)
})
