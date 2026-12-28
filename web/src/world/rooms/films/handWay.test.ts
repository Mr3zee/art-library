import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SIDE } from './friendsSetForms.ts'
import { CARTRIDGE, FRONT_Z, LANE_Z, PLACES, placeX, planSetView, SLOT } from './friendsSetPlan.ts'
import { planBlankWay, planHand, planHandWay, planPushWay, sideCorners, type HandPoint, type TurningWay } from './handWay.ts'
import { IN_SLOT_Z, SLOT_Y } from './slotWay.ts'

const SCREENS = [[1440, 900], [390, 844], [844, 390], [2560, 1100]] as const
const MARGIN = 16
const LENS = Math.tan((16 * Math.PI) / 360)
const handIn = (width: number, height: number) => {
  const view = planSetView({ width, height }, MARGIN)
  return { view, ...planHand({ width, height }, { margin: MARGIN, lens: LENS }, view, { x: (view.left + view.right) / 2, y: view.y }) }
}
/** The four corners of the floor of a cartridge. */
const floorOf = ({ x, z, turn }: HandPoint) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([right = 0, front = 0]) => {
  const [a, b] = [(right * CARTRIDGE.width) / 2, (front * CARTRIDGE.depth) / 2]
  return { x: x + a * Math.cos(turn) + b * Math.sin(turn), z: z - a * Math.sin(turn) + b * Math.cos(turn) }
})

const isAt = (point: HandPoint, other: HandPoint) => (['x', 'y', 'z', 'turn'] as const).every((key) => Math.abs(point[key] - other[key]) < 1e-9)
const hasNoJump = ({ length, at }: TurningWay) => {
  for (let along = 1; along <= length; along++) {
    const [last, now] = [at(along - 1), at(along)]
    if (Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z) > 2.6 || Math.abs(now.turn - last.turn) > 0.02) return false
  }
  return true
}

void test('each way starts and ends at its places, without a jump', () => {
  for (const [width, height] of SCREENS) {
    const { point } = handIn(width, height)
    for (let place = 0; place < PLACES; place++) {
      const way = planHandWay(place, point)
      assert.ok(isAt(way.at(0), { x: placeX(place), y: CARTRIDGE.above, z: LANE_Z.open, turn: 0 }) && isAt(way.at(way.length), point) && hasNoJump(way), String(place))
    }
    const push = planPushWay(point)
    assert.ok(isAt(push.at(0), point) && isAt(push.at(push.length), { x: SLOT.x, y: SLOT_Y, z: IN_SLOT_Z, turn: 0 }) && hasNoJump(push))
    // The catch measures the last part in millimeters.
    assert.ok(Math.abs(push.at(push.length - 5).z - IN_SLOT_Z - 5) < 1e-9)
  }
})

void test('a blank comes out of the closed half through the first opening, and it stays straight until it is in front of the row', () => {
  for (const [width, height] of SCREENS) {
    const { point } = handIn(width, height)
    const way = planBlankWay(point)
    assert.ok(isAt(way.at(0), { x: placeX(1), y: CARTRIDGE.above, z: LANE_Z.closed, turn: 0 }) && isAt(way.at(way.length), point) && hasNoJump(way))
    for (let along = 0; along <= way.length; along++) {
      const now = way.at(along)
      if (now.x !== placeX(1) || now.turn !== 0) assert.ok(Math.min(...floorOf(now).map(({ z }) => z)) > FRONT_Z + 11, JSON.stringify([width, along, now]))
    }
  }
})

void test('a cartridge moves to the side or turns only in front of its neighbors and of the knob', () => {
  for (const [width, height] of SCREENS) {
    const { point } = handIn(width, height)
    const ways = [...Array.from({ length: PLACES }, (_, place) => ({ x: placeX(place), way: planHandWay(place, point) })), { x: SLOT.x, way: planPushWay(point) }]
    for (const { x, way } of ways) for (let along = 0; along <= way.length; along++) {
      const now = way.at(along)
      if (Math.abs(now.turn) < 1e-9 && Math.abs(now.x - x) < 1e-9) continue
      assert.ok(Math.min(...floorOf(now).map(({ z }) => z)) > FRONT_Z + 11, JSON.stringify([width, x, along, now]))
    }
  }
})

void test('the broad side is in the window as large as the text needs, and it looks to the reader', () => {
  for (const [width, height] of SCREENS) {
    const { view, scale, point } = handIn(width, height)
    const eye = FRONT_Z + height / 2 / LENS / view.scale
    const seen = sideCorners(point).map(({ x, y, z }) => {
      const size = height / 2 / LENS / (eye - z)
      return { x: (x - point.x) * size, y: (y - point.y - CARTRIDGE.height / 2) * size }
    })
    const [topLeft, topRight, lowLeft] = seen as [(typeof seen)[number], (typeof seen)[number], (typeof seen)[number]]
    assert.ok(topLeft.x < topRight.x && topLeft.y > lowLeft.y, 'not mirrored')
    assert.ok(Math.abs(topRight.x - topLeft.x - SIDE.width * scale) < 0.2, String(topRight.x - topLeft.x))
    assert.ok(scale > view.scale && CARTRIDGE.depth * scale <= width - 2 * MARGIN + 1e-6 && CARTRIDGE.height * scale <= height - 2 * MARGIN + 1e-6)
  }
  assert.ok(SIDE.width * handIn(1440, 900).scale >= 340 && SIDE.width * handIn(390, 844).scale >= 300)
})
