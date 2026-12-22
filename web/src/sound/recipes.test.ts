import assert from 'node:assert/strict'
import { test } from 'node:test'
import { limiterCurve } from './recipes.ts'

void test('the limiter keeps quiet sounds and never passes the ceiling', () => {
  const curve = limiterCurve()
  const at = (input: number) => curve[Math.round((input + 1) * 1024)] ?? NaN
  assert.ok(Math.abs(at(0.2) - 0.2) < 0.001)
  assert.ok(curve.every((value, index) => Math.abs(value) <= 0.5 && (index === 0 || value >= (curve[index - 1] ?? 0))))
})
