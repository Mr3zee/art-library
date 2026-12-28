import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Motor } from './springs.ts'
import { BOOK_WHEEL, FILM_WHEEL, loadedAt, WheelWay } from './objects/wheelPlan.ts'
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

void test('the shelves follow a finger exactly and wait for it, also after a pause', async () => {
  const { travel, motor, run } = start()
  travel.goTo(3)
  run(20)
  for (let count = 0; count < 4; count++) travel.follow(10)
  run(1)
  assert.equal(travel.position, 3 * ROW + 40)
  await new Promise((resolve) => setTimeout(resolve, 300))
  run(1)
  assert.equal(motor.isMoving, false)
  travel.follow(120)
  assert.equal(travel.position, 3 * ROW + 160)
  travel.release()
  run(20)
  assert.equal(travel.position, 4 * ROW)
})

void test('a flick glides on in its direction and never swings over the stop', async () => {
  const { travel, run } = start()
  travel.goTo(5)
  run(20)
  for (let count = 0; count < 4; count++) {
    await new Promise((resolve) => setTimeout(resolve, 8))
    travel.follow(-18)
  }
  travel.release()
  assert.ok(travel.target < 5 * ROW)
  let least = Infinity
  travel.onStop = () => undefined
  for (let count = 0; count < 200; count++) {
    run(1 / 60)
    least = Math.min(least, travel.position)
  }
  assert.equal(travel.position, travel.target)
  assert.ok(least >= travel.target - 1)
})

void test('the stop of a fast travel is unknown until the shelves become slow', () => {
  const { travel, run } = start()
  assert.equal(travel.stop, 0)
  travel.drive(1)
  run(1)
  assert.equal(travel.stop, null)
  travel.drive(0)
  run(0.3)
  assert.equal(travel.stop, travel.shelf)
  run(20)
  travel.drive(0.35)
  run(1)
  assert.equal(travel.stop, travel.shelf)
})

void test('each travel tells one time that it stopped, also at the last shelf', () => {
  const { travel, run } = start(4)
  let stops = 0
  travel.onStop = () => stops++
  for (const input of [() => { travel.goTo(2) }, () => { travel.drive(1) }, () => { travel.drive(0) }, () => { travel.follow(-5) }, () => { travel.release() }]) {
    input()
    run(20)
  }
  // The lever at the end of the way rests before the hand lets it go.
  assert.equal(stops, 3)
})

void test('held shelves wait for their new goal, and they rest when the goal is their own place again', () => {
  const { travel, motor, run } = start(4)
  let isHeld = true
  travel.isHeld = () => isHeld
  travel.goTo(2)
  run(5)
  assert.deepEqual([travel.position, travel.isWaiting, motor.isMoving], [0, true, true])
  travel.goTo(0)
  run(5)
  assert.deepEqual([travel.isMoving, motor.isMoving], [false, false])
  travel.goTo(2)
  isHeld = false
  run(20)
  assert.equal(travel.position, 2 * ROW)
})

/** A wheel, and a check of each picture: a load comes or goes only at a whole tray. */
function startWheel(size = BOOK_WHEEL, rows = 98) {
  const motor = new Motor()
  const way = new WheelWay(size)
  const pictures: number[] = []
  const loadAt = (turn: number) => {
    const [first, last] = loadedAt(size, turn)
    return Array.from({ length: last - first + 1 }, (_, index) => `${String(first + index)}: ${String(way.boardOn(first + index))}`)
  }
  let before = { turn: 0, load: loadAt(0) }
  const travel: Travel = new Travel(motor, 0.6, () => {
    const turn = travel.position / ROW
    const load = loadAt(turn)
    const isWhole = [turn, before.turn].some((each) => Math.abs(each - Math.round(each)) < 1e-6)
    if (!isWhole) assert.deepEqual(load, before.load, `a load changed between the turns ${String(before.turn)} and ${String(turn)}`)
    pictures.push(turn)
    before = { turn, load }
  }, way)
  travel.setLimit(ROW, rows)
  const run = (seconds: number) => {
    for (let time = 0; time < seconds && motor.isMoving; time += 1 / 60) motor.tick(1 / 60)
  }
  const inFront = () => [0, 1].map((step) => way.boardOn(Math.round(travel.position / ROW) + step))
  return { motor, travel, way, run, pictures, inFront }
}

void test('a wheel comes to rest with the right boards in front, after each input', () => {
  for (const size of [BOOK_WHEEL, FILM_WHEEL]) {
    const { motor, travel, run, inFront } = startWheel(size)
    for (const input of [
      () => { travel.push(110) },
      () => { travel.stepBy(3) },
      () => { travel.goTo(1000) },
      () => { travel.stepBy(-1) },
      () => { travel.goTo(40) },
      () => { travel.goTo(0) },
      () => { travel.goTo(60); run(0.25); travel.goTo(3) },
      () => { travel.goTo(90); run(0.3); travel.follow(20); travel.release() },
      () => { travel.goTo(5); run(0.3); travel.drive(0.7); run(0.4); travel.drive(0) },
      () => { travel.goTo(0); run(0.2); travel.follow(-5000); travel.release() },
    ]) {
      input()
      run(20)
      assert.equal(motor.isMoving, false)
      assert.deepEqual(inFront(), [travel.shelf, travel.shelf + 1])
      assert.ok(Math.abs(travel.progress - travel.shelf) < 1e-6)
    }
    assert.equal(travel.shelf, 0)
  }
})

void test('a wheel has a picture at each whole tray, and a far jump has two full turns', () => {
  const { travel, run, pictures } = startWheel()
  travel.goTo(80)
  run(20)
  const wholes = new Set(pictures.filter((turn) => Math.abs(turn - Math.round(turn)) < 1e-6).map((turn) => Math.round(turn)))
  assert.deepEqual([...wholes], [1, 2, 3, 4, 5, 6])
  assert.equal(travel.position, 6 * ROW)
  assert.equal(travel.target, 80 * ROW)
})

void test('the crank turns the wheel to the ends of the pile and not further', () => {
  const { travel, run, motor, inFront } = startWheel(BOOK_WHEEL, 4)
  for (const [pull, end] of [[1, 4], [-1, 0]] as const) {
    travel.drive(pull)
    run(20)
    assert.equal(motor.isMoving, false)
    assert.equal(travel.canMove(pull), false)
    travel.drive(0)
    run(20)
    assert.deepEqual(inFront(), [end, end + 1])
  }
})

void test('a wheel begins with the tray where the reader left it', () => {
  const { travel, run, inFront } = startWheel()
  travel.jumpTo(37 * ROW)
  assert.deepEqual(inFront(), [37, 38])
  travel.stepBy(1)
  run(20)
  assert.deepEqual(inFront(), [38, 39])
})

void test('a wheel hides the trays from a number on, and then its first trays come back', () => {
  for (const size of [BOOK_WHEEL, FILM_WHEEL]) {
    const { travel, run, inFront, way } = startWheel(size)
    // Before the first tray, an empty one comes up. The pointer and the counter stay at the start.
    assert.equal(travel.hide(1, 2), false)
    run(20)
    assert.equal(travel.hide(1, 2), true)
    assert.deepEqual([inFront(), travel.shelf, travel.progress, travel.target], [[-1, 0], 0, 0, 0])
    assert.equal(way.trayOf(1, travel.position / ROW), null)
    travel.showFirst()
    run(20)
    assert.deepEqual(inFront(), [0, 1])

    travel.goTo(20)
    run(20)
    travel.hide(21, 2)
    run(20)
    assert.deepEqual(inFront(), [19, 20])
    // They are behind already.
    assert.equal(travel.hide(40, 2), true)
    travel.showFirst()
    assert.deepEqual([inFront(), travel.isMoving], [[19, 20], false])
  }
})
