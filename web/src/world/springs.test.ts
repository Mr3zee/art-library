import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Motor, Spring } from './springs.ts'

// The tests run without a browser.
Object.assign(globalThis, { window: { matchMedia: () => ({ matches: false }) } })

void test('each allowed spring comes to rest', () => {
  for (const duration of [0.05, 0.4, 1.5]) {
    for (const bounce of [0, 0.3, 0.6]) {
      for (const weight of [0, 1]) {
        const spring = new Spring(0, 0.01, { duration, bounce }, weight, 1.5)
        spring.target = 100
        let frames = 0
        while (spring.step(1 / 60)) {
          frames++
          assert.ok(Math.abs(spring.value) < 260 && frames < 1500, `${String(duration)} ${String(bounce)}`)
        }
        assert.equal(spring.value, 100)
      }
    }
  }
})

void test('the motor requests frames only while something moves', () => {
  const motor = new Motor()
  let requests = 0
  motor.requestFrame = () => requests++
  let left = 3
  motor.start(() => --left > 0)
  while (motor.isMoving) motor.tick(1 / 60)
  assert.equal(requests, 3)
  motor.tick(1 / 60)
  assert.equal(requests, 3)
})

void test('a small motion draws at most every second frame of a fast screen', async () => {
  const motor = new Motor()
  const requests: number[] = []
  motor.requestFrame = () => requests.push(performance.now())
  motor.start(() => true, true)
  for (let frame = 0; frame < 6; frame++) motor.tick(1 / 120, 1000 / 120)
  const before = requests.length
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(requests.length, before + 1)

  // A large motion doesn't wait.
  motor.tick(1 / 60, 1000 / 60)
  const waiting = requests.length
  motor.start(() => true)
  assert.equal(requests.length, waiting + 1)
  motor.tick(1 / 120, 1000 / 120)
  assert.equal(requests.length, waiting + 2)
  motor.dispose()
})

void test('a slow frame moves all things by the same time, in small steps', () => {
  const motor = new Motor()
  const steps: number[] = []
  let clock = 0
  const spring = new Spring(0, 0.01, { duration: 0.6, bounce: 0 })
  spring.aim(1)
  motor.start((seconds) => spring.step(seconds))
  motor.start((seconds) => {
    steps.push(seconds)
    clock += seconds
    return true
  })
  motor.tick(0.08)
  assert.ok(steps.every((step) => step <= 1 / 24 + 1e-9), String(steps))
  assert.ok(Math.abs(clock - 0.08) < 1e-9, String(clock))
  const fast = new Spring(0, 0.01, { duration: 0.6, bounce: 0 })
  fast.aim(1)
  for (let frame = 0; frame < 8; frame++) fast.step(0.01)
  assert.ok(Math.abs(spring.value - fast.value) < 0.005, `${String(spring.value)} ${String(fast.value)}`)
})

void test('a very slow frame shows a part of a motion, and not its end', () => {
  const motor = new Motor()
  let clock = 0
  motor.start((seconds) => (clock += seconds) < 1)
  let frames = 0
  while (motor.isMoving) {
    motor.tick(0.5)
    frames++
  }
  assert.ok(frames >= 9 && frames <= 11, String(frames))
})
