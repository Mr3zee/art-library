import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { ShutterRun } = await import('../src/world/figures/ShutterRun.ts')
const FRAME = 1 / 60
/** One frame of the way of 0.9 s. */
const MOST = 0.02

void test('the room changes one time, and only when a frame showed the shutter completely down', () => {
  const run = new ShutterRun()
  const moments: number[] = [run.moment]
  let [changes, ends] = [0, 0]
  run.start(() => {
    changes++
    assert.equal(moments.at(-1), 0, 'The reader sees how the wall changes.')
  }, () => {
    ends++
    assert.equal(run.moment, 1, 'The way sign starts behind the shutter.')
  })
  for (let frame = 0; frame < 600 && run.isMoving; frame++) {
    run.step(FRAME)
    moments.push(run.moment)
  }
  assert.deepEqual([changes, ends], [1, 1])
  assert.ok(moments.length * FRAME > 1.8 && moments.length * FRAME < 2.2, `The way takes ${(moments.length * FRAME).toFixed(2)} s.`)
  moments.slice(1).forEach((moment, index) => { assert.ok(Math.abs(moment - (moments[index] ?? 0)) < MOST, 'The shutter jumps.') })
})

void test('a shutter that goes away on its way still changes the room, one time', () => {
  const run = new ShutterRun()
  const calls: string[] = []
  run.start(() => { calls.push('change') }, () => { calls.push('end') })
  for (let frame = 0; frame < 20; frame++) run.step(FRAME)
  assert.deepEqual(calls, [])
  run.finish()
  run.finish()
  assert.deepEqual(calls, ['change', 'end'])
  assert.ok(!run.isMoving && !run.step(FRAME))
})

void test('the shutter stays down until the room behind it is ready, and nothing moves in that time', async () => {
  const run = new ShutterRun()
  let [isReady, isUp, wakes] = [false, false, 0]
  run.onReady = () => { wakes++ }
  let finish: () => void = () => undefined
  run.start(() => new Promise<void>((resolve) => { finish = resolve }).then(() => { isReady = true }), () => { isUp = true })
  for (let frame = 0; frame < 300; frame++) run.step(FRAME)
  assert.ok(run.moment === 0 && run.isWaiting && !isUp, 'The reader sees a room that is not ready.')
  finish()
  for (let turn = 0; turn < 8; turn++) await Promise.resolve()
  assert.ok(isReady && !run.isWaiting)
  assert.equal(wakes, 1)
  for (let frame = 0; frame < 120; frame++) run.step(FRAME)
  assert.ok(isUp)
})

void test('a second change on the way up brings the shutter down again from where it is, and the reader sees no change', () => {
  const run = new ShutterRun()
  let last = 1
  const seen: number[] = []
  const change = () => { seen.push(last) }
  const go = (until: () => boolean) => {
    for (let frame = 0; frame < 600 && !until(); frame++) {
      run.step(FRAME)
      assert.ok(Math.abs(run.moment - last) < MOST, 'The shutter jumps.')
      last = run.moment
    }
  }
  let ends = 0
  const end = () => { ends++ }
  run.start(change, end)
  go(() => seen.length === 1)
  go(() => run.moment > 0.5)
  run.start(change, end)
  go(() => !run.isMoving)
  assert.deepEqual(seen, [0, 0])
  assert.equal(ends, 2)
})
