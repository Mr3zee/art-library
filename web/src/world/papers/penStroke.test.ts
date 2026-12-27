import assert from 'node:assert/strict'
import test from 'node:test'
import { strokesOf } from './penStroke.ts'

const row = { left: 40, right: 140, middle: 30, height: 20 }
const numbers = (path: string) => (path.match(/-?[\d.]+/g) ?? []).map(Number)

void test('A stroke of the pen ends with the words of its row', () => {
  const xs = strokesOf(row, 0).flatMap(({ path }) => numbers(path).filter((_, index) => index % 2 === 0))
  assert.ok(Math.min(...xs) >= 40 - 3 && Math.max(...xs) <= 140 + 3, String(xs))
})

void test('A stroke never starts outside of its paper', () => {
  const xs = strokesOf({ ...row, left: 0 }, 0).flatMap(({ path }) => numbers(path).filter((_, index) => index % 2 === 0))
  assert.ok(Math.min(...xs) >= 0)
})

void test('The hand presses: a part of the stroke is thicker, and two rows have different strokes', () => {
  const [thin, thick] = strokesOf(row, 0)
  assert.ok(thick.width > thin.width)
  assert.notEqual(strokesOf(row, 0)[0].path, strokesOf(row, 1)[0].path)
})
