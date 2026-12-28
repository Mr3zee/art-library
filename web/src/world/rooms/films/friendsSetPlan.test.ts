import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../../../design/validate.ts'
import { frameRoom } from '../../framing.ts'
import { layOutFilmRoom } from './layout.ts'
import { BEHIND_SLOT, CARTRIDGE, DIVIDER, FRONT_Z, GLASS, LANE_Z, OPENING, PLACES, placeX, planSetView, planStep, RACK, seenThrough, SET, SLOT, UNSEEN_PLACES, viewOn, VISIT_X, type LanePoint } from './friendsSetPlan.ts'

const design = new URL('../../../design/warm-study.design.json', import.meta.url)
const { tokens } = parseDesign(JSON.parse(readFileSync(design, 'utf8')))
const room = layOutFilmRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens)
const LENS = Math.tan((tokens['scene.lens'] * Math.PI) / 360)
const WINDOWS = [[1000, 420], [1000, 600], [1150, 650], [1440, 900], [1920, 1080], [2560, 1100], [3440, 1440], [834, 1112], [390, 844], [600, 900]] as const
const TIMES = Array.from({ length: 401 }, (_, at) => at / 400)

const touch = (a: LanePoint, b: LanePoint) => Math.abs(a.x - b.x) < CARTRIDGE.width - 1e-6 && Math.abs(a.z - b.z) < CARTRIDGE.depth - 1e-6

void test('during a step, no cartridge touches another one or the wall between the two halves', () => {
  for (const direction of ['left', 'right'] as const) {
    for (const hasSpace of [false, true]) {
      for (const time of TIMES) {
        const { row, closed } = planStep(direction, time, hasSpace)
        const all = [{ x: placeX(0), z: LANE_Z.open }, ...row, ...closed, { x: placeX(PLACES - 1), z: LANE_Z.open }]
        for (const [at, one] of all.entries()) {
          for (const other of all.slice(at + 1)) assert.ok(!touch(one, other), `${direction} ${String(time)}: ${JSON.stringify([one, other])}`)
          const isInWall = one.z - CARTRIDGE.depth / 2 < DIVIDER.front && one.z + CARTRIDGE.depth / 2 > DIVIDER.back
          if (isInWall) assert.ok(OPENING.places.some((place) => Math.abs(placeX(place) - one.x) <= (OPENING.width - CARTRIDGE.width) / 2 + 1e-6), `${direction} ${String(time)}: ${JSON.stringify(one)}`)
        }
      }
    }
  }
})

void test('after a step, each cartridge stands at a place, and the gap is at the other opening', () => {
  const { row, closed } = planStep('left', 1, false)
  assert.deepEqual([...row.slice(1), ...closed.slice(6)].map(({ x }) => x), Array.from({ length: 8 }, (_, at) => placeX(at + 1)))
  assert.ok([...row.slice(1), ...closed.slice(6)].every(({ z }) => z === LANE_Z.open))
  assert.deepEqual([...row.slice(0, 1), ...closed.slice(0, 6)].map(({ x }) => x), Array.from({ length: 7 }, (_, at) => placeX(at + 1)))
})

void test('nobody sees a cartridge that gets another name', () => {
  const [low, high] = [placeX(UNSEEN_PLACES[0]) - CARTRIDGE.width / 2, placeX(UNSEEN_PLACES[1]) + CARTRIDGE.width / 2]
  const { right } = room.bookcase
  for (const [width, height] of WINDOWS) {
    const { scale, stops } = frameRoom(width, height, room, tokens)
    const view = planSetView({ width, height }, tokens['size.near-margin'])
    const eyes = [
      ...stops.map((x) => ({ x: x - right, z: height / 2 / LENS / scale })),
      ...[view.left, view.right].map((x) => ({ x, z: FRONT_Z + height / 2 / LENS / view.scale })),
    ]
    for (const eye of eyes) {
      const [first, last] = OPENING.places.map((place) => seenThrough(place, eye))
      assert.ok(first.right < low && last.left > high, `${String(width)}x${String(height)}: ${JSON.stringify([first, last, low, high])}`)
    }
  }
})

/** @param values from the left to the right, or from the back to the front */
const inOrder = (...values: readonly number[]) => values.every((value, index) => index === 0 || value > (values[index - 1] ?? NaN))

void test('the set and the rack stand on the cabinet with all their parts inside', () => {
  const half = CARTRIDGE.width / 2
  assert.ok(inOrder(-room.bookcase.right, SET.left, SET.left + SET.width, RACK.left, RACK.left + RACK.width, -69 - 42))
  assert.ok(inOrder(SET.left, GLASS.left, GLASS.left + GLASS.width, SLOT.x - SLOT.width / 2, SLOT.x + SLOT.width / 2, SET.left + SET.width))
  assert.ok(inOrder(RACK.left, placeX(0) - half, placeX(PLACES - 1) + half, RACK.left + RACK.width))
  // The closed half holds its lane, and the wall is behind it.
  assert.ok(inOrder(FRONT_Z - RACK.depth, LANE_Z.closed - CARTRIDGE.depth / 2, LANE_Z.closed + CARTRIDGE.depth / 2, DIVIDER.back))
})

void test('a cartridge goes completely into the slot, with the space for one letter behind it', () => {
  assert.ok(inOrder(CARTRIDGE.width, SLOT.width) && inOrder(CARTRIDGE.height, SLOT.height))
  assert.ok(CARTRIDGE.depth + BEHIND_SLOT <= SET.depth)
})

void test('the near view shows the set and its rack, or it goes along them', () => {
  for (const [width, height] of WINDOWS) {
    const view = planSetView({ width, height }, tokens['size.near-margin'])
    const half = width / view.scale / 2
    assert.ok(view.scale >= 2.65 && view.scale <= 3.4)
    assert.ok(view.left <= view.right)
    for (let place = 0; place < PLACES; place++) {
      const middle = viewOn(view, placeX(place))
      assert.ok(Math.abs(placeX(place) - middle) + CARTRIDGE.width / 2 < half, `${String(width)}x${String(height)}, place ${String(place)}`)
    }
  }
})

void test('a phone sees the glass and the slot of a visit', () => {
  const screen = { width: 390, height: 844 }
  const view = planSetView(screen, 12)
  const [middle, half] = [viewOn(view, VISIT_X), screen.width / 2 / view.scale]
  assert.ok(middle - half <= GLASS.left && middle + half >= SLOT.x + SLOT.width / 2)
})
