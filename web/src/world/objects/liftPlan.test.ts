import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Matrix4, type BufferGeometry } from 'three'
import { box, depthBetween, piecesOf, type Piece, type Solid, type Triple } from '../solids.ts'
import { addCounter, addLiftShaft, buildCrank, buildFlap, buildPlatform } from './liftForm.ts'
import { bookLift, flapAngle, liftRegion, LiftRun, PIN_MM, pinOf, platformShare, restFront, spaceOfCounter, TURNS, Winch, type LiftPlace } from './liftPlan.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { addFilmCounter, filmLift } from '../rooms/films/liftCounter.ts'

const FLOOR = 34
const FLOOR_BOARD = 12
const TOP = 88
/** The height of the base of the film cabinet. */
const FILM_TOP = 214
/** The back of a thing in the first lane. `headless/lift.test.ts` compares the counters with the real lane. */
const FIRST_LANE = 229
const FRAME = 1 / 60
const WAY_SECONDS = 1.1
/** Two parts that touch are not in each other. */
const TOUCH = 0.05

/** A round pin turns in its place. Only the box around it has corners that come into the wood. */
const isPin = ({ low, high }: Piece) => [0, 1].every((axis) => Math.abs(low[axis as 0] + high[axis as 0]) < 0.01 && high[axis as 0] < PIN_MM + 0.01)
const solidsOf = (geometry: BufferGeometry, matrix: Matrix4): Solid[] => piecesOf(geometry).filter((piece) => !isPin(piece)).map(({ low, high }) => box(matrix.elements, low, high))
const plain = (low: Triple, high: Triple) => box(new Matrix4().elements, low, high)
const deepest = (some: readonly Solid[], others: readonly Solid[]) => Math.max(...some.flatMap((one) => others.map((other) => depthBetween(one, other))))
const WAY = Array.from({ length: 401 }, (_, index) => (index / 400) * TURNS.all)

/** A lift with its parts at each moment. @param addFront builds the counter @param thingAt the largest thing on the platform at this height */
function assemble(lift: LiftPlace, addFront: (wood: SolidBuilder) => void, thingAt: (level: number, middle: { x: number; z: number }) => Solid) {
  const { hole, counter: { top } } = lift
  const middle = { x: (hole.left + hole.right) / 2, z: (hole.back + hole.front) / 2 }
  const [flap, board, crank] = [buildFlap(lift), buildPlatform(lift), buildCrank(lift)]
  const levelOf = (turns: number) => top - lift.way * (1 - platformShare(turns))
  const wood = new SolidBuilder()
  addFront(wood)
  addLiftShaft(wood, lift, FLOOR_BOARD)
  return {
    lift,
    flap,
    board,
    crank,
    levelOf,
    counter: solidsOf(wood.build(), new Matrix4()),
    flapsAt: (turns: number) => (['left', 'right'] as const).map((side, index): Solid[] => {
      const pin = pinOf(lift, side)
      const matrix = new Matrix4().makeRotationY(index * Math.PI).multiply(new Matrix4().makeRotationZ(flapAngle(turns, lift))).setPosition(pin.x, pin.y, middle.z)
      return [...solidsOf(flap.wood, matrix), ...solidsOf(flap.brass, matrix)]
    }),
    platformAt: (turns: number) => [board.wood, board.felt, board.brass].flatMap((geometry) => solidsOf(geometry, new Matrix4().makeTranslation(middle.x, levelOf(turns), middle.z))),
    thingAt: (turns: number) => thingAt(levelOf(turns), middle),
  }
}

const bookPlace = bookLift({ left: 41, right: 944 }, FLOOR, TOP)
/** The largest book of the room. */
const BOOK = { height: 262, depth: 183, thick: 80 }
const books = assemble(bookPlace, (wood) => { addCounter(wood, bookPlace, -40) }, (level, { x }) =>
  plain([x - BOOK.depth / 2, level, restFront(bookPlace)], [x + BOOK.depth / 2, level + BOOK.height, restFront(bookPlace) + BOOK.thick]))
const filmPlace = filmLift({ left: 504, right: 944 }, FLOOR, FILM_TOP)
/** The travel case of 20 seasons. */
const CASE = { height: 200, depth: 186, wide: 400 }
const films = assemble(filmPlace, (wood) => { addFilmCounter(wood, new SolidBuilder(), filmPlace, 1.6) }, (level, { x, z }) =>
  plain([x - CASE.wide / 2, level, z - CASE.depth / 2], [x + CASE.wide / 2, level + CASE.height, z + CASE.depth / 2]))
const LIFTS = Object.entries({ books, films })

void test('the lift of the books has the sizes of the plan', () => {
  const { lift, levelOf } = books
  assert.deepEqual(lift.hole, { left: 738, right: 942, back: 22, front: 110 })
  assert.deepEqual(lift.counter, { left: 730, right: 954, bottom: 34, top: 85.6, front: 121 })
  assert.equal(levelOf(0), lift.counter.top - 282)
  assert.equal(levelOf(TURNS.all), lift.counter.top)
})

void test('the lift of the films is 212 mm deep, and a can stands in the groove of its platform', () => {
  const { lift, board } = films
  assert.deepEqual(lift.hole, { left: 505, right: 917, back: 10, front: 202 })
  assert.deepEqual(lift.counter, { left: 497, right: 951, bottom: 34, top: 211.6, front: 209 })
  assert.equal(lift.counter.front + lift.over, 212)
  const heights = Array.from(board.felt.getAttribute('position').array).filter((_, index) => index % 3 === 1)
  assert.ok(Math.abs(Math.max(...heights)) < 1e-6)
  // The middle of a can of 184 mm is as deep in the groove as on a board.
  const position = board.felt.getAttribute('position')
  const inside = Array.from({ length: position.count }, (_, point) => point).filter((point) => Math.abs(position.getZ(point)) < 22.5)
  assert.ok(inside.length > 0 && inside.every((point) => Math.abs(position.getY(point) + 3) < 1e-6))
})

for (const [name, { lift, flap, board, crank, counter, flapsAt, platformAt, thingAt }] of LIFTS) {
  void test(`${name}: the plan of the lift leaves the ways of the other things free`, () => {
    const top = name === 'books' ? TOP : FILM_TOP
    assert.ok(lift.counter.top + 2 * PIN_MM <= top, 'The hinges end below the way of a thing to a lower board.')
    const { left, right } = liftRegion(lift)
    const corners = flapsAt(TURNS.flaps).flat()
    assert.ok(left <= Math.min(...corners.map(({ min }) => min[0])) && right >= Math.max(...corners.map(({ max }) => max[0])), 'The region has the open flaps in it.')
    assert.ok(spaceOfCounter(lift).front <= FIRST_LANE, 'A thing in the first lane passes in front of the counter.')
  })

  void test(`${name}: only the pins of the four hinges are left out of the check of the way`, () => {
    assert.equal(piecesOf(flap.brass).filter(isPin).length, 2)
    assert.equal([flap.wood, board.wood, board.felt, board.brass].flatMap(piecesOf).filter(isPin).length, 0)
  })

  void test(`${name}: on the whole way, the flaps, the platform, and the largest thing go through nothing`, () => {
    for (const turns of WAY) {
      const [flaps, platform, thing] = [flapsAt(turns).flat(), platformAt(turns), [thingAt(turns)]]
      for (const [pair, one, other] of [
        ['flaps and counter', flaps, counter],
        ['flaps and platform', flaps, platform],
        ['flaps and thing', flaps, thing],
        ['platform and counter', platform, counter],
        ['thing and counter', thing, counter],
        ['thing and platform', thing, platform],
      ] as const) {
        const depth = deepest(one, other)
        assert.ok(depth <= TOUCH, `${pair} at ${turns.toFixed(3)} turns: ${depth.toFixed(2)} mm`)
      }
    }
  })

  void test(`${name}: the two flaps never touch, and open they leave the whole opening free`, () => {
    for (const turns of WAY) {
      const [left = [], right = []] = flapsAt(turns)
      assert.ok(deepest(left, right) <= 0, String(turns))
    }
    const [left = [], right = []] = flapsAt(TURNS.flaps)
    assert.ok(Math.max(...left.map(({ max }) => max[0])) <= lift.hole.left + TOUCH)
    assert.ok(Math.min(...right.map(({ min }) => min[0])) >= lift.hole.right - TOUCH)
  })

  void test(`${name}: the shaft goes on below the platform`, () => {
    assert.ok(Math.min(...counter.map(({ min }) => min[1])) < Math.min(...platformAt(0).map(({ min }) => min[1])) - 20)
  })

  void test(`${name}: the crank turns in front of the counter and over the floor`, () => {
    for (const turns of WAY) {
      const matrix = new Matrix4().makeRotationZ(-turns * Math.PI * 2).setPosition(lift.crank.x, lift.crank.y, lift.counter.front)
      const all = [...solidsOf(crank.brass, matrix), ...solidsOf(crank.grip, matrix)]
      assert.ok(Math.min(...all.map(({ min }) => min[1])) > FLOOR)
      assert.ok(Math.max(...all.map(({ max }) => max[2])) <= lift.counter.front + lift.crank.reach + 1e-6)
      // The plate lies on the wood, so only the parts in front of it count.
      assert.ok(deepest(solidsOf(crank.grip, matrix), counter) <= 0)
    }
  })
}

void test('the flaps lie flat in the counter at rest, and they lean to the outside before the platform moves', () => {
  const { lift, flap } = books
  assert.equal(flapAngle(0, lift), 0)
  assert.equal(flapAngle(TURNS.flaps, lift), Math.PI / 2 + lift.lean)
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

/** Two faces nearer than this are in one plane for the graphics card: the picture changes between them from pixel to pixel. */
const ONE_PLANE = 0.05

/** The places where the reader sees two faces in one plane. @param axis the way of the look @param from 1 for a look from the higher end of the axis */
function doubledFaces(geometry: BufferGeometry, axis: 0 | 1 | 2, from: 1 | -1): string[] {
  const [position, index] = [geometry.getAttribute('position'), geometry.getIndex()]
  const [across, up] = [0, 1, 2].filter((each) => each !== axis) as [0 | 1 | 2, 0 | 1 | 2]
  const triangles = Array.from({ length: (index?.count ?? position.count) / 3 }, (_, triangle) => [0, 1, 2].map((corner) => {
    const point = index?.getX(triangle * 3 + corner) ?? triangle * 3 + corner
    return [position.getX(point), position.getY(point), position.getZ(point)] as const
  }) as unknown as [Triple, Triple, Triple])
  const found: string[] = []
  const ends = (which: 0 | 1 | 2) => [Math.min(...triangles.flat().map((point) => point[which])), Math.max(...triangles.flat().map((point) => point[which]))] as const
  const [[left, right], [low, high]] = [ends(across), ends(up)]
  // The steps are odd, so no line of sight goes through an edge.
  for (let x = left + 0.317; x < right; x += 4.1373) for (let y = low + 0.291; y < high; y += 1.0711) {
    const depths = triangles.flatMap(([a, b, c]) => {
      const area = (b[across] - a[across]) * (c[up] - a[up]) - (c[across] - a[across]) * (b[up] - a[up])
      // The graphics card leaves out a face that looks away.
      if (Math.abs(area) < 1e-6) return []
      const v = ((x - a[across]) * (c[up] - a[up]) - (c[across] - a[across]) * (y - a[up])) / area
      const w = ((b[across] - a[across]) * (y - a[up]) - (x - a[across]) * (b[up] - a[up])) / area
      if (v < 0 || w < 0 || v + w > 1) return []
      const faces = area * from * (axis === 1 ? -1 : 1) > 0
      const [alongB, alongC] = [b[axis] - a[axis], c[axis] - a[axis]]
      const lean = [((c[up] - a[up]) * alongB - (b[up] - a[up]) * alongC) / area, ((b[across] - a[across]) * alongC - (c[across] - a[across]) * alongB) / area] as const
      return faces ? [{ depth: (a[axis] + v * alongB + w * alongC) * from, lean }] : []
    }).sort((one, other) => other.depth - one.depth)
    const [first, second] = [depths.at(0), depths.at(1)]
    // Two faces that cross meet in a line, and this is no fault.
    if (first && second && first.depth - second.depth < ONE_PLANE && Math.hypot(first.lean[0] - second.lean[0], first.lean[1] - second.lean[1]) < 0.02) found.push(`${x.toFixed(0)}, ${y.toFixed(0)}`)
  }
  return found
}

for (const [name, add] of [['books', (wood: SolidBuilder) => { addCounter(wood, bookPlace, -40) }], ['films', (wood: SolidBuilder) => { addFilmCounter(wood, new SolidBuilder(), filmPlace, 1.6) }]] as const) {
  void test(`no two faces of the counter are in one plane for the reader, in the room of the ${name}`, () => {
    const wood = new SolidBuilder()
    add(wood)
    const geometry = wood.build()
    const looks = [['from the front', 2, 1], ['from the left', 0, -1], ['from the right', 0, 1], ['from above', 1, 1]] as const
    assert.deepEqual(looks.flatMap(([look, axis, from]) => {
      const found = doubledFaces(geometry, axis, from)
      return found.length > 0 ? [`${look}: ${String(found.length)} places, ${found.slice(0, 6).join('; ')}`] : []
    }), [])
  })
}
