import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { LEVELS, QualityControl, ratioAt, REST_MS, restOf, SharpRest } from './quality.ts'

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

void test('one late frame in four is too many, and one in ten is not', () => {
  const late = (share: number) => {
    const control = new QualityControl()
    for (let count = 0; count < 200; count++) control.add(control.level === 0 && count % share === 0 ? 33.3 : 16.7)
    return control.level
  }
  assert.equal(late(4), 1)
  assert.equal(late(10), 0)
})

void test('the first level is the best one that the graphics card draws in time', () => {
  const startWith = (times: readonly number[]) => {
    const control = new QualityControl()
    const steps: (number | 'simplify')[] = []
    control.start(
      (level) => {
        steps.push(level)
        // The simple room needs three quarters of the time.
        return (times[level] ?? 0) * (steps.includes('simplify') ? 0.75 : 1)
      },
      () => steps.push('simplify'),
    )
    return { level: control.level, steps }
  }
  assert.deepEqual(startWith([2]), { level: 0, steps: [0] })
  // The simple room alone is enough.
  assert.deepEqual(startWith([14]), { level: 0, steps: [0, 'simplify', 0] })
  assert.deepEqual(startWith([19, 14]), { level: 1, steps: [0, 'simplify', 0, 1] })
  // Also when no level is fast enough.
  assert.deepEqual(startWith([90, 60, 45, 30]), { level: 3, steps: [0, 'simplify', 0, 1, 2, 3] })
  assert.equal(startWith([900, 600, 450, 300]).level, LEVELS.length - 1)
})

void test('a level that was measured stays for more than a minute of smooth motion', () => {
  const control = new QualityControl()
  control.start((level) => (level === 0 ? 20 : 9), () => undefined)
  run(control, 3600, () => 16.7)
  assert.equal(control.level, 1)
})

void test('each screen has a faster level, and no level has more pixels than the screen', () => {
  assert.deepEqual([0, 1, 2, 3].map((level) => ratioAt(level, 2)), [2, 1.5, 1.25, 1])
  assert.deepEqual([0, 1, 2, 3].map((level) => ratioAt(level, 1)), [1, 0.75, 0.75, 0.75])
  assert.deepEqual([4, 5].map((level) => ratioAt(level, 1)), [0.75, 0.5])
})

void test('one slow phase changes nothing', () => {
  const control = new QualityControl()
  for (let phase = 0; phase < 20; phase++) {
    run(control, 40, () => 45)
    assert.equal(control.level, 0)
    run(control, 60, () => 16.7)
  }
})

void test('a pause of the tab starts the count again', () => {
  const control = new QualityControl()
  for (let phase = 0; phase < 20; phase++) {
    run(control, 40, () => 45)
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

void test('a computer without a graphics card gets the lowest level after a few frames', () => {
  for (const [milliseconds, most] of [[120, 6], [500, 5], [1500, 3], [7000, 3]] as const) {
    const control = new QualityControl()
    let frames = 0
    while (!control.isCrawling && frames < 1000) {
      control.add(milliseconds)
      frames++
    }
    assert.ok(frames <= most, `${String(milliseconds)}: ${String(frames)}`)
    assert.equal(control.level, LEVELS.length - 1)
    // It stays there, also when the frames don't get faster.
    run(control, 300, () => milliseconds)
    assert.equal(control.level, LEVELS.length - 1)
  }
})

void test('single long frames and slow frames of a graphics card never give the levels without one', () => {
  const control = new QualityControl()
  for (let phase = 0; phase < 50; phase++) {
    run(control, 2, () => 900)
    run(control, 5, () => 16.7)
  }
  assert.ok(!control.isCrawling)
  const slow = new QualityControl()
  run(slow, 2000, (level) => [95, 70, 45, 30][level] ?? 1)
  assert.equal(slow.level, 3)
})

void test('after another program slowed the computer down, the quality comes back within seconds', () => {
  const control = new QualityControl()
  run(control, 10, () => 300)
  assert.ok(control.isCrawling)
  let frames = 0
  while (control.level > 0 && frames < 5000) {
    control.add(16.7)
    frames++
  }
  assert.ok(frames <= 300, String(frames))
})

void test('a computer that is smooth only with few pixels tries the others less and less', () => {
  assert.ok(new QualityControl(true).isCrawling)
  const control = new QualityControl()
  let drops = 0
  let last = 0
  for (let count = 0; count < 20_000; count++) {
    control.add(control.level > 3 ? 20 : 150)
    if (control.level > last) drops++
    last = control.level
  }
  assert.ok(drops >= 2 && drops <= 8, String(drops))
})

void test('the picture at rest costs a slow computer no full resolution, and it comes only in a real pause', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const control = new QualityControl()
  assert.equal(restOf(control).level, 0)
  run(control, 6, () => 500)
  const { level, milliseconds } = restOf(control)
  assert.equal(LEVELS[level]?.pixelRatio, 1)
  const levels: number[] = []
  const rest = new SharpRest((next) => levels.push(next))
  rest.frame(true, control.level, restOf(control))
  rest.frame(false, control.level, restOf(control))
  mock.timers.tick(milliseconds - 1)
  assert.deepEqual(levels, [5])
  assert.ok(rest.isPending)
  mock.timers.tick(1)
  assert.deepEqual(levels, [5, 3])
  assert.ok(!rest.isPending)
  mock.timers.reset()
})
