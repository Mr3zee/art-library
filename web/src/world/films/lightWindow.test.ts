import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pinchWindow, pullWindow, stepWindow, stretchWindow, type LightWindow } from './lightWindow.ts'

const START: LightWindow = { x: 0.5, y: 0.5, size: 0.6 }
const GLASS = { width: 200, height: 300 }

const near = (actual: LightWindow | null, expected: LightWindow) => {
  assert.ok(actual)
  for (const name of ['x', 'y', 'size'] as const) assert.ok(Math.abs(actual[name] - expected[name]) < 1e-9, `${name}: ${String(actual[name])} and not ${String(expected[name])}`)
}

void test('an arrow key moves the window by 1%, and with Shift by 10%', () => {
  near(stepWindow(START, 'ArrowLeft', false), { ...START, x: 0.49 })
  near(stepWindow(START, 'ArrowRight', true), { ...START, x: 0.6 })
  near(stepWindow(START, 'ArrowUp', true), { ...START, y: 0.4 })
  near(stepWindow(START, 'ArrowDown', false), { ...START, y: 0.51 })
})

void test('plus and minus change the size, with and without Shift', () => {
  for (const key of ['+', '=']) near(stepWindow(START, key, key === '+'), { ...START, size: 0.65 })
  for (const key of ['-', '_']) near(stepWindow(START, key, key === '_'), { ...START, size: 0.55 })
  assert.equal(stepWindow(START, 'Tab', false), null)
})

void test('the window goes with the finger, and its size with two of them', () => {
  near(pullWindow(START, { x: 10, y: 10 }, { x: 30, y: 40 }, GLASS), { x: 0.6, y: 0.6, size: 0.6 })
  near(pinchWindow(START, [{ x: 50, y: 100 }, { x: 150, y: 100 }], [{ x: 75, y: 130 }, { x: 125, y: 130 }], GLASS), { x: 0.5, y: 0.6, size: 0.3 })
  // Two fingers on one point give no size of zero and no endless one.
  assert.ok(Number.isFinite(pinchWindow(START, [{ x: 5, y: 5 }, { x: 5, y: 5 }], [{ x: 5, y: 5 }, { x: 9, y: 5 }], GLASS).size))
})

void test('a pull at the corner keeps the middle of the window', () => {
  near(stretchWindow(START, { x: 100, y: 100 }, { x: 130, y: 140 }, { x: 115, y: 120 }), { ...START, size: 0.3 })
})
