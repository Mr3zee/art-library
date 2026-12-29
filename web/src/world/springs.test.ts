import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Glide, Motor, SoftSpring, Spring } from './springs.ts'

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

void test('a soft spring starts from rest, and it comes to its target', () => {
  const token = { duration: 0.4, bounce: 0.1 }
  const [soft, usual] = [new SoftSpring(0, 0.001, token, 280), new Spring(0, 0.001, token)]
  soft.aim(1)
  usual.aim(1)
  for (let frame = 0; frame < 4; frame++) {
    soft.step(1 / 60)
    usual.step(1 / 60)
  }
  assert.ok(soft.value > 0 && soft.value < usual.value / 4, `${String(soft.value)} ${String(usual.value)}`)
  let frames = 0
  while (soft.step(1 / 60)) assert.ok(++frames < 200)
  assert.equal(soft.value, 1)
  // Back again, it starts softly too.
  soft.aim(0)
  const places: number[] = []
  while (soft.step(1 / 60)) {
    places.push(soft.value)
    assert.ok(++frames < 400)
  }
  assert.ok((places[0] ?? 0) > 0.99)
  assert.equal(soft.value, 0)
  // A thing that must get out of the way moves like a usual spring.
  const prompt = new SoftSpring(0, 0.001, token, 280)
  const other = new Spring(0, 0.001, token)
  prompt.aim(1)
  prompt.takeAtOnce()
  other.aim(1)
  prompt.step(1 / 60)
  other.step(1 / 60)
  assert.equal(prompt.value, other.value)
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

void test('behind the shutter, a motion ends in a few frames, and the leading motion is still the first in each step', () => {
  const motor = new Motor()
  motor.isHurried = true
  let leader = 0
  let follower = 0
  let late = 0
  motor.start((seconds) => {
    follower += seconds
    if (Math.abs(leader - follower) > 1e-9) late++
    return follower < 1
  })
  const lead = (seconds: number) => (leader += seconds) < 1
  motor.lead(lead)
  motor.start(lead)
  let frames = 0
  while (motor.isMoving) {
    motor.tick(1 / 1000)
    frames++
  }
  assert.ok(frames <= 3, String(frames))
  assert.ok(follower >= 1, String(follower))
  assert.equal(late, 0)
})

void test('the leading motion is the first in each step of a slow frame', () => {
  const motor = new Motor()
  const order: string[] = []
  motor.start(() => order.push('follower') > 0)
  const lead = () => order.push('leader') > 0
  motor.lead(lead)
  motor.start(lead)
  motor.tick(0.08)
  assert.deepEqual(order, ['leader', 'follower', 'leader', 'follower'])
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

void test('a slow frame ends with the step where a motion needs a picture, and the other motions take this step too', () => {
  const motor = new Motor()
  const ways = { wheel: 0, follower: 0 }
  motor.start((seconds) => {
    ways.wheel += seconds
    if (ways.wheel < 0.05) motor.endFrame()
    return true
  })
  motor.start((seconds) => (ways.follower += seconds) > 0)
  motor.tick(0.1)
  assert.deepEqual(ways, { wheel: 1 / 24, follower: 1 / 24 })
  // The next frame has all its steps again.
  motor.tick(0.1)
  assert.ok(Math.abs(ways.follower - 1 / 24 - 0.1) < 1e-9, String(ways.follower))
})

void test('a glide is at its target after its time, in both directions, and it can turn around on its way', () => {
  const framesTo = (glide: Glide, target: number) => {
    glide.aim(target)
    let frames = 0
    while (glide.step(1 / 60)) frames++
    assert.equal(glide.value, target)
    return frames
  }
  const glide = new Glide(0, 1)
  assert.ok(Math.abs(framesTo(glide, 1) - 60) <= 1)
  assert.ok(Math.abs(framesTo(glide, 0) - 60) <= 1)
  glide.aim(1)
  for (let frame = 0; frame < 30; frame++) glide.step(1 / 60)
  assert.ok(Math.abs(framesTo(glide, 0) - 30) <= 1)
  glide.pace = 2
  assert.ok(Math.abs(framesTo(glide, 1) - 30) <= 1)
})
