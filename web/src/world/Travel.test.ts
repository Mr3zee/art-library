import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Motor } from './springs.ts'
import { Travel } from './Travel.ts'

// The tests run without a browser.
Object.assign(globalThis, { window: { matchMedia: () => ({ matches: false }) } })

const ROW = 289

function start(rows = 60) {
  const motor = new Motor()
  const travel = new Travel(motor, 0.6, () => undefined)
  travel.setLimit(ROW, rows)
  const run = (seconds: number) => {
    for (let time = 0; time < seconds && motor.isMoving; time += 1 / 60) motor.tick(1 / 60)
  }
  return { motor, travel, run }
}

void test('each input comes to rest on a whole shelf', () => {
  const { motor, travel, run } = start()
  for (const input of [
    () => { travel.push(110) },
    () => { travel.push(900) },
    () => { travel.push(-333) },
    () => { travel.stepBy(7) },
    () => { travel.goTo(1000) },
    () => { travel.push(500) },
    () => { travel.goTo(-5) },
    () => { travel.reveal(17, 2) },
  ]) {
    input()
    run(20)
    assert.equal(motor.isMoving, false)
    assert.equal(travel.position % ROW, 0)
    assert.equal(travel.position, travel.shelf * ROW)
  }
  assert.equal(travel.shelf, 16)
})

void test('the lever moves the shelves while it is out of its middle, and a further pull is faster', () => {
  const way = (pull: number) => {
    const { travel, motor, run } = start()
    travel.drive(pull)
    run(1)
    const { position } = travel
    travel.drive(0)
    run(20)
    assert.equal(motor.isMoving, false)
    assert.equal(travel.position % ROW, 0)
    assert.ok(travel.position >= position)
    return position
  }
  assert.ok(way(1) > way(0.5) * 2 && way(0.5) > 0)
})

void test('the lever at the last shelf draws no frames', () => {
  const { motor, travel, run } = start(3)
  travel.drive(1)
  run(20)
  assert.equal(travel.shelf, 3)
  assert.equal(motor.isMoving, false)
  travel.drive(-1)
  run(20)
  assert.equal(travel.shelf, 0)
  assert.equal(motor.isMoving, false)
})

void test('small motions of the wheel add up, and a pause forgets them', async () => {
  const { travel } = start()
  for (let count = 0; count < 5; count++) travel.push(25)
  assert.equal(travel.shelf, 1)
  await new Promise((resolve) => setTimeout(resolve, 260))
  travel.push(90)
  assert.equal(travel.shelf, 1)
})
