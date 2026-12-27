import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Matrix4, type BufferGeometry } from 'three'
import { box, depthBetween, piecesOf, type Piece, type Solid, type Triple } from '../solids.ts'
import { addCounter, addLiftShaft, buildCrank, buildFlap, buildPlatform } from './liftForm.ts'
import { bookLift, depthOf, flapAngle, LEAN, liftRegion, LiftRun, PIN_MM, pinOf, platformShare, restFront, TURNS, Winch } from './liftPlan.ts'
import { SolidBuilder } from './SolidBuilder.ts'

const FLOOR = 34
const FLOOR_BOARD = 12
const TOP = 88
const lift = bookLift({ left: 41, right: 944 }, FLOOR, TOP)
const FRAME = 1 / 60
const WAY_SECONDS = 1.1
/** The largest book of the room. */
const BOOK = { height: 262, depth: 183, thick: 80 }
/** Two parts that touch are not in each other. */
const TOUCH = 0.05

/** A round pin turns in its place. Only the box around it has corners that come into the wood. */
const isPin = ({ low, high }: Piece) => [0, 1].every((axis) => Math.abs(low[axis as 0] + high[axis as 0]) < 0.01 && high[axis as 0] < PIN_MM + 0.01)
const solidsOf = (geometry: BufferGeometry, matrix: Matrix4): Solid[] => piecesOf(geometry).filter((piece) => !isPin(piece)).map(({ low, high }) => box(matrix.elements, low, high))
const plain = (low: Triple, high: Triple) => box(new Matrix4().elements, low, high)

const middle = { x: (lift.hole.left + lift.hole.right) / 2, z: (lift.hole.back + lift.hole.front) / 2 }
const levelOf = (turns: number) => lift.counter.top - lift.way * (1 - platformShare(turns))

const flap = buildFlap(lift)
const flapsAt = (turns: number) => (['left', 'right'] as const).flatMap((side, index): Solid[][] => {
  const pin = pinOf(lift, side)
  const matrix = new Matrix4().makeRotationY(index * Math.PI).multiply(new Matrix4().makeRotationZ(flapAngle(turns))).setPosition(pin.x, pin.y, middle.z)
  return [[...solidsOf(flap.wood, matrix), ...solidsOf(flap.brass, matrix)]]
})
const board = buildPlatform(lift)
const platformAt = (turns: number) => [board.wood, board.felt, board.brass].flatMap((geometry) => solidsOf(geometry, new Matrix4().makeTranslation(middle.x, levelOf(turns), middle.z)))
const bookAt = (turns: number) => {
  const level = levelOf(turns)
  return plain([middle.x - BOOK.depth / 2, level, restFront(lift)], [middle.x + BOOK.depth / 2, level + BOOK.height, restFront(lift) + BOOK.thick])
}
const counter = (() => {
  const wood = new SolidBuilder()
  addCounter(wood, lift, -40)
  addLiftShaft(wood, lift, FLOOR_BOARD)
  return solidsOf(wood.build(), new Matrix4())
})()
const deepest = (some: readonly Solid[], others: readonly Solid[]) => Math.max(...some.flatMap((one) => others.map((other) => depthBetween(one, other))))
const WAY = Array.from({ length: 401 }, (_, index) => (index / 400) * TURNS.all)

void test('the lift of the books has the sizes of the plan', () => {
  assert.deepEqual(lift.hole, { left: 738, right: 942, back: 22, front: 110 })
  assert.deepEqual(lift.counter, { left: 730, right: 954, bottom: 34, top: 85.6, front: 121 })
  assert.ok(lift.counter.top + 2 * PIN_MM <= TOP, 'The hinges end below the way of a book to a lower board.')
  const { left, right } = liftRegion(lift)
  const corners = flapsAt(TURNS.flaps).flat()
  assert.ok(left <= Math.min(...corners.map(({ min }) => min[0])) && right >= Math.max(...corners.map(({ max }) => max[0])), 'The region has the open flaps in it.')
  assert.equal(depthOf(lift), 124)
  assert.equal(levelOf(0), lift.counter.top - 282)
  assert.equal(levelOf(TURNS.all), lift.counter.top)
})

void test('only the pins of the four hinges are left out of the check of the way', () => {
  assert.equal(piecesOf(flap.brass).filter(isPin).length, 2)
  assert.equal([flap.wood, board.wood, board.felt, board.brass].flatMap(piecesOf).filter(isPin).length, 0)
})

void test('on the whole way, the flaps, the platform, and the largest book go through nothing', () => {
  for (const turns of WAY) {
    const [flaps, platform, book] = [flapsAt(turns).flat(), platformAt(turns), [bookAt(turns)]]
    for (const [name, one, other] of [
      ['flaps and counter', flaps, counter],
      ['flaps and platform', flaps, platform],
      ['flaps and book', flaps, book],
      ['platform and counter', platform, counter],
      ['book and counter', book, counter],
      ['book and platform', book, platform],
    ] as const) {
      const depth = deepest(one, other)
      assert.ok(depth <= TOUCH, `${name} at ${turns.toFixed(3)} turns: ${depth.toFixed(2)} mm`)
    }
  }
})

void test('the two flaps never touch, and open they leave the whole opening free', () => {
  for (const turns of WAY) {
    const [left = [], right = []] = flapsAt(turns)
    assert.ok(deepest(left, right) <= 0, String(turns))
  }
  const [left = [], right = []] = flapsAt(TURNS.flaps)
  assert.ok(Math.max(...left.map(({ max }) => max[0])) <= lift.hole.left + TOUCH)
  assert.ok(Math.min(...right.map(({ min }) => min[0])) >= lift.hole.right - TOUCH)
})

void test('the shaft goes on below the platform', () => {
  assert.ok(Math.min(...counter.map(({ min }) => min[1])) < Math.min(...platformAt(0).map(({ min }) => min[1])) - 20)
})

void test('the crank turns in front of the counter and over the floor', () => {
  const { brass, grip } = buildCrank(lift)
  for (const turns of WAY) {
    const matrix = new Matrix4().makeRotationZ(-turns * Math.PI * 2).setPosition(lift.crank.x, lift.crank.y, lift.counter.front)
    const crank = [...solidsOf(brass, matrix), ...solidsOf(grip, matrix)]
    assert.ok(Math.min(...crank.map(({ min }) => min[1])) > FLOOR)
    // The plate lies on the wood, so only the parts in front of it count.
    assert.ok(deepest(solidsOf(grip, matrix), counter) <= 0)
  }
})

void test('the flaps lie flat in the counter at rest, and they lean to the outside before the platform moves', () => {
  assert.equal(flapAngle(0), 0)
  assert.equal(flapAngle(TURNS.flaps), Math.PI / 2 + LEAN)
  assert.equal(platformShare(TURNS.flaps), 0)
  assert.equal(platformShare(TURNS.all), 1)
  const wood = solidsOf(flap.wood, new Matrix4().setPosition(0, pinOf(lift, 'left').y, 0))
  assert.ok(Math.max(...wood.map(({ max }) => max[1])) <= TOP)
})

void test('the winch starts and stops softly, also when it turns around on its way', () => {
  const winch = new Winch(WAY_SECONDS)
  let [speed, time] = [0, 0]
  const run = (until: () => boolean) => {
    while (!until()) {
      winch.step(FRAME)
      time += FRAME
      assert.ok(time < 10, 'the winch never stops')
      assert.ok(Math.abs(winch.speed - speed) < 0.2, `a jump of the speed from ${String(speed)} to ${String(winch.speed)}`)
      assert.ok(winch.turns >= 0 && winch.turns <= TURNS.all)
      speed = winch.speed
    }
  }
  winch.goal = 'up'
  run(() => winch.isAtRest)
  assert.ok(winch.isUp && time > 0.9 && time < 1.4, String(time))
  winch.goal = 'shut'
  run(() => winch.turns < 1.2)
  winch.goal = 'up'
  run(() => winch.isAtRest)
  assert.ok(winch.isUp)
  winch.goal = 'open'
  run(() => winch.isAtRest)
  assert.equal(winch.turns, TURNS.flaps)
  winch.goal = 'shut'
  run(() => winch.isAtRest)
  assert.ok(winch.isShut)
})

const goOn = (run: LiftRun, needs: { isCrossed: boolean; hasNext: boolean }) => {
  for (let frame = 0; frame < 600 && run.step(FRAME, needs); frame++);
}
const QUIET = { isCrossed: false, hasNext: false }

void test('one thing goes up, and the lift shuts only after the thing left', () => {
  const run = new LiftRun(WAY_SECONDS)
  assert.ok(run.take('one'))
  goOn(run, QUIET)
  assert.ok(run.winch.isUp)
  run.leave('another')
  goOn(run, QUIET)
  assert.ok(run.winch.isUp)
  run.leave('one')
  goOn(run, QUIET)
  assert.ok(run.isShut)
})

void test('the flaps stay open for the next thing, which gets on only when the platform is down', () => {
  const run = new LiftRun(WAY_SECONDS)
  run.take('one')
  goOn(run, { ...QUIET, hasNext: true })
  assert.equal(run.take('two'), false)
  run.leave('one')
  assert.equal(run.take('two'), false)
  goOn(run, { ...QUIET, hasNext: true })
  assert.equal(run.winch.turns, TURNS.flaps)
  assert.ok(run.take('two'))
  goOn(run, QUIET)
  assert.ok(run.winch.isUp)
})

void test('a thing that wants to cross the counter goes first, but a thing on its way up goes on', () => {
  const run = new LiftRun(WAY_SECONDS)
  const crossed = { isCrossed: true, hasNext: true }
  run.take('one')
  goOn(run, crossed)
  assert.ok(run.isShut)
  while (run.winch.isDown) run.step(FRAME, QUIET)
  goOn(run, crossed)
  assert.ok(run.winch.isUp)
  run.leave('one')
  goOn(run, crossed)
  assert.ok(run.isShut)
})
