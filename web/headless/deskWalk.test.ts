import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fakeBrowser.ts'

const { DeskWalk } = await import('../src/world/objects/DeskWalk.ts')

void test('the walk waits until nothing is in its way, and it ends at rest', () => {
  const walk = new DeskWalk()
  walk.goTo(-900)
  assert.equal(walk.isMoving, true)
  assert.equal(walk.isHome, false)
  for (let step = 0; step < 10; step++) assert.equal(walk.step(1 / 60, false), false)
  assert.equal(walk.x, 0)
  let steps = 0
  let last = 0
  for (; walk.step(1 / 60, true); steps++) {
    assert.ok(walk.x <= last, 'The desk goes in one direction only.')
    last = walk.x
    assert.ok(steps < 300)
  }
  assert.equal(walk.x, -900)
  assert.equal(walk.isMoving, false)
})

void test('a reader who turns around on the way comes back to the card', () => {
  const walk = new DeskWalk()
  walk.goTo(-900)
  for (let step = 0; step < 15; step++) walk.step(1 / 60, true)
  assert.ok(walk.x < -10)
  walk.goTo(0)
  assert.equal(walk.isHome, false)
  for (let step = 0; step < 300 && walk.isMoving; step++) walk.step(1 / 60, true)
  assert.equal(walk.isHome, true)
})

void test('at the right of the card no weight pulls, so the reader goes there and back with the same speed', () => {
  const walk = new DeskWalk()
  const fastestTo = (x: number) => {
    let fastest = 0
    walk.goTo(x)
    for (let step = 0; step < 600 && walk.isMoving; step++) {
      const before = walk.x
      walk.step(1 / 60, true)
      fastest = Math.max(fastest, Math.abs(walk.x - before))
    }
    assert.equal(walk.x, x)
    return fastest
  }
  const [there, back] = [fastestTo(760), fastestTo(0)]
  assert.ok(Math.abs(there - back) < 0.01, `${String(there)} mm there and ${String(back)} mm back in one frame`)
  assert.ok(fastestTo(-900) > there * 1.1, 'The weight of the keeper\'s side has no effect.')
})
