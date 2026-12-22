import assert from 'node:assert/strict'
import { test } from 'node:test'
import { limiterCurve, recipes } from './recipes.ts'

void test('the limiter keeps quiet sounds and never passes the ceiling', () => {
  const curve = limiterCurve()
  const at = (input: number) => curve[Math.round((input + 1) * 1024)] ?? NaN
  assert.ok(Math.abs(at(0.2) - 0.2) < 0.001)
  assert.ok(curve.every((value, index) => Math.abs(value) <= 0.5 && (index === 0 || value >= (curve[index - 1] ?? 0))))
})

void test('no sound starts before the audio, and all of them come to an end', () => {
  const times: number[] = []
  const parameter = () => {
    const record = (_value: number, time: number) => times.push(time)
    return { value: 0, setValueAtTime: record, linearRampToValueAtTime: record, exponentialRampToValueAtTime: record, setTargetAtTime: record }
  }
  const node = () => {
    const created = {
      gain: parameter(), frequency: parameter(), Q: parameter(), type: '', buffer: null,
      start: (time: number) => times.push(time),
      stop: (time: number) => times.push(time),
      connect: (target: unknown) => target,
    }
    return created
  }
  const context = { currentTime: 0, createGain: node, createBiquadFilter: node, createOscillator: node, createBufferSource: node }
  const tokens = { 'sound.variation': 0.3, 'sound.brightness': 2000, 'sound.friction': 1, 'sound.impact': 1 }
  for (const play of Object.values(recipes)) {
    for (let count = 0; count < 50; count++) {
      play({ context, output: node(), noise: { duration: 2 }, start: 0.005, tokens, weight: 0.5 } as never)
    }
  }
  assert.ok(times.length > 1000 && times.every((time) => time >= 0 && time < 4))
})
