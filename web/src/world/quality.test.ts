import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { QualityControl, REST_MS, SharpRest } from './quality.ts'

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

void test('a browser that draws only 30 frames in a second loses the best quality only for a moment', () => {
  const control = new QualityControl()
  let low = 0
  run(control, 1000, () => {
    if (control.level > 0) low++
    return 33.3
  })
  assert.equal(control.level, 0)
  assert.ok(low <= 48)
})

void test('one slow phase changes nothing', () => {
  const control = new QualityControl()
  for (let phase = 0; phase < 20; phase++) {
    run(control, 90, () => 45)
    assert.equal(control.level, 0)
    run(control, 60, () => 16.7)
  }
})

void test('a pause of the tab starts the count again', () => {
  const control = new QualityControl()
  for (let phase = 0; phase < 20; phase++) {
    run(control, 100, () => 45)
    control.restart()
  }
  assert.equal(control.level, 0)
})

void test('the higher level comes back after a slow time, and a useless try makes the next one later', () => {
  const control = new QualityControl()
  run(control, 200, (level) => (level === 0 ? 40 : 17))
  assert.equal(control.level, 1)
  run(control, 1200, () => 17)
  assert.equal(control.level, 0)

  let tries = 0
  let last = control.level
  for (let count = 0; count < 20_000; count++) {
    control.add(control.level === 0 ? 40 : 17)
    if (control.level < last) tries++
    last = control.level
  }
  assert.ok(tries >= 1 && tries <= 4, String(tries))
})

void test('a low level is only for motions, and the picture at rest has the best level', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const levels: number[] = []
  const rest = new SharpRest((level) => levels.push(level))
  // A frame without a motion, for example for a new cover.
  rest.frame(false, 3)
  assert.deepEqual(levels, [])
  for (let count = 0; count < 5; count++) rest.frame(true, 3)
  assert.deepEqual(levels, [3])
  rest.frame(false, 3)
  mock.timers.tick(REST_MS - 1)
  assert.deepEqual(levels, [3])
  // The next motion of the same gesture starts before the rest.
  rest.frame(true, 3)
  mock.timers.tick(REST_MS * 5)
  assert.deepEqual(levels, [3])
  rest.frame(false, 3)
  mock.timers.tick(REST_MS)
  assert.deepEqual(levels, [3, 0])
  rest.frame(false, 3)
  mock.timers.tick(REST_MS * 5)
  assert.deepEqual(levels, [3, 0])
  rest.frame(true, 2)
  assert.deepEqual(levels, [3, 0, 2])
  mock.timers.reset()
})
