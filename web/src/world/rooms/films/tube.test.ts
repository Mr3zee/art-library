import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planTube, TUBE_SECONDS, type TubeFrame, type TubeShow } from './tube.ts'

const same = (one: TubeFrame, two: TubeFrame, step = 0.02) => (['light', 'width', 'height'] as const).every((key) => Math.abs(one[key] - two[key]) < step)

void test('no show jumps: each one goes on from the light and the size of the one before', () => {
  assert.equal(planTube('line', 0).light, 0)
  assert.ok(same(planTube('snow', 0), { ...planTube('line', 9), light: 0 }))
  // The picture opens from the line, and the tube goes off from what it showed.
  const [line, room] = [planTube('line', 9), planTube('room', 0)]
  assert.ok(Math.abs(line.width - room.width) < 1e-9 && Math.abs(line.height - room.height) < 1e-9)
  for (const before of ['line', 'room', 'snow'] as const) {
    const [from, to] = [planTube(before, 99), planTube('dot', 0, before)]
    assert.ok(same(from, to), JSON.stringify([before, from, to]))
    assert.equal(to.picture, before)
  }
})

void test('the light and the size change in small steps', () => {
  for (const show of Object.keys(TUBE_SECONDS) as TubeShow[]) {
    let last = planTube(show, 0)
    for (let time = 0; time <= TUBE_SECONDS[show]; time += 1 / 240) {
      const next = planTube(show, time)
      assert.ok(same(last, next, 0.12), JSON.stringify([show, time, last, next]))
      last = next
    }
  }
})

void test('the tube is dark after the dot, and each show comes to rest', () => {
  assert.equal(planTube('dot', TUBE_SECONDS.dot).picture, 'none')
  assert.ok(planTube('dot', TUBE_SECONDS.dot - 0.01).light < 0.02)
  for (const show of Object.keys(TUBE_SECONDS) as TubeShow[]) assert.deepEqual(planTube(show, TUBE_SECONDS[show]), planTube(show, 3600))
})

void test('the snow moves for 10 seconds, and then it is a still picture', () => {
  assert.equal(TUBE_SECONDS.snow, 10)
  assert.notEqual(planTube('snow', 1).grain, planTube('snow', 1.2).grain)
  assert.equal(planTube('snow', 10).grain, planTube('snow', 60).grain)
})
