import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QualityControl } from './quality.ts'

function run(control: QualityControl, frames: number, time: (level: number) => number) {
  for (let count = 0; count < frames; count++) control.add(time(control.level))
}

void test('the quality goes down until the motions are smooth', () => {
  const control = new QualityControl()
  run(control, 500, (level) => [40, 30, 17, 10][level] ?? 0)
  assert.equal(control.level, 2)
})

void test('the quality stays low on a slow computer', () => {
  const control = new QualityControl()
  run(control, 500, (level) => [90, 70, 50, 40][level] ?? 0)
  assert.equal(control.level, 3)
})

void test('a browser that draws only 30 frames in a second keeps the best quality', () => {
  const control = new QualityControl()
  run(control, 500, () => 33.3)
  assert.equal(control.level, 0)
})
