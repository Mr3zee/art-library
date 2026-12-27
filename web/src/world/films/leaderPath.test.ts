import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { planCan, type CanPlan } from './canPlan.ts'
import { FRAME, HOLES_PER_FRAME, PITCH } from './film35.ts'
import { LeaderGeometry } from './leaderGeometry.ts'
import { createStation, DEPTH, FLANGE, LeaderWay, reelTurn, WOUND, type Station } from './leaderPath.ts'

const SIZES = [[1150, 650], [1920, 1080], [2560, 1080], [800, 650], [1000, 1000], [390, 844], [360, 640], [844, 390]] as const
const CAN_MM = 92
/** The depth of the strip below a usual can of 30 mm. */
const FLAT = -7.5

/** The way in CSS pixels, without the view of the room: Y goes up, and Z is the depth in pixels. */
function wayOf(plan: CanPlan, floor = -40) {
  const { can } = plan
  return new LeaderWay(plan, FLAT, CAN_MM, floor).place(1, (x, y, depth, target) => target.set(x - can.x, can.y - y, (depth / CAN_MM) * can.radius))
}
const forAll = (check: (way: LeaderWay, plan: CanPlan, name: string) => void) => {
  for (const [width, height] of SIZES) {
    const plan = planCan(width, height)
    check(wayOf(plan), plan, `${String(width)}x${String(height)}`)
  }
}
function* along(way: LeaderWay, from = 0, to = way.length, steps = 400): Generator<Station & { distance: number }> {
  for (let index = 0; index <= steps; index++) {
    const distance = from + ((to - from) * index) / steps
    yield { ...way.at(distance, createStation()), distance }
  }
}
const degrees = (a: Vector3, b: Vector3) => (Math.acos(Math.min(1, a.dot(b))) * 180) / Math.PI

void test('the leader is one ribbon: it has the same width everywhere, and no turn between two pieces is large enough to see', () => {
  forAll((way, { leader }, name) => {
    assert.equal(way.width, leader.height)
    const geometry = new LeaderGeometry()
    geometry.lay(way, way.length)
    let before: Station | null = null
    for (const station of along(way, -way.before * 0.9, way.length, Math.ceil((way.length + way.before) / (PITCH * way.width)))) {
      for (const [a, b] of [['along', 'across'], ['across', 'face'], ['along', 'face']] as const) assert.ok(Math.abs(station[a].dot(station[b])) < 0.01, `${name}: ${a} and ${b}`)
      if (before) {
        assert.ok(degrees(before.along, station.along) < 12, `${name}: a corner of ${String(degrees(before.along, station.along))} at ${String(station.distance)}`)
        assert.ok(degrees(before.face, station.face) < 12, `${name}: a facet of ${String(degrees(before.face, station.face))} at ${String(station.distance / way.width)}`)
      }
      before = station
    }
  })
})

void test('the leader leaves the wound film along its last turn, and it goes into the strip below the can without a corner', () => {
  forAll((way, { can, leader }, name) => {
    const at = (distance: number) => way.at(distance, createStation())
    const { middle, along: direction } = at(0)
    assert.ok(Math.abs(Math.hypot(middle.x, middle.y) / can.radius - WOUND) < 0.01, name)
    assert.ok(Math.abs(direction.dot(new Vector3(middle.x, middle.y, 0).normalize())) < 0.03, name)
    const end = at(way.length)
    assert.ok(Math.abs(end.middle.x - (leader.left - can.x)) < 1 && Math.abs(can.y - end.middle.y - leader.top - leader.height / 2) < 0.5, name)
    for (const station of along(way, way.length - leader.height * 3)) {
      assert.ok(degrees(station.along, new Vector3(-1, 0, 0)) < 1 && degrees(station.face, new Vector3(0, 0, 1)) < 1, name)
    }
  })
})

void test('the leader goes below the flange and over the lip, and it touches neither of them nor the wound film', () => {
  forAll((way, { can, card }, name) => {
    const mm = CAN_MM / can.radius
    for (const { middle, across, distance } of along(way, 0, way.length, 800)) {
      for (let share = -0.5; share <= 0.5; share += 0.05) {
        const [x, y, z] = [middle.x + across.x * share * way.width, middle.y + across.y * share * way.width, (middle.z + across.z * share * way.width) * mm]
        const ring = Math.hypot(x, y) / can.radius
        const where = `${name}, ${String(distance / way.width)} widths from the reel, ${share.toFixed(2)}: ${z.toFixed(2)} mm`
        if (ring < WOUND - 0.004) assert.ok(z > DEPTH.wound - 0.1, `in the wound film: ${where}, ring ${ring.toFixed(3)}`)
        if (ring < FLANGE.edge) assert.ok(z < DEPTH.flange - FLANGE.thickness - 0.1, `in the flange: ${where}`)
        if (ring > 0.98 && ring < 1.005) assert.ok(z > 0.2, `in the lip: ${where}`)
        const [left, top] = [can.x + x, can.y - y]
        assert.ok(left <= card.left || left >= card.left + card.width || top <= card.top, `on the card: ${where}`)
      }
    }
  })
})

void test('the reel turns by the length of the film that comes off it', () => {
  forAll((way, { can }) => {
    for (let step = 0; step <= 20; step++) {
      const out = (way.length * step) / 20
      let length = 0
      let last: Vector3 | null = null
      for (const { middle } of along(way, 0, out, 600)) {
        if (last) length += middle.distanceTo(last)
        last = middle.clone()
      }
      assert.ok(Math.abs(reelTurn(out, can.radius) * WOUND * can.radius - length) < 0.002 * way.length + 0.01)
    }
  })
})

void test('the holes have the pitch of 35 mm film in each bend, and a frame has four of them', () => {
  assert.equal(HOLES_PER_FRAME, 4)
  assert.ok(Math.abs(FRAME / PITCH - 4) < 1e-9 && Math.abs(PITCH * 35 - 4.75) < 1e-9)
  forAll((way, _, name) => {
    let last: Vector3 | null = null
    for (let hole = 0; hole < way.length / (PITCH * way.width) - 1; hole++) {
      const { middle } = way.at(way.length - (hole + 0.5) * PITCH * way.width, createStation())
      if (last) assert.ok(Math.abs(middle.distanceTo(last) / (PITCH * way.width) - 1) < 0.01, name)
      last = middle.clone()
    }
  })
})

void test('the film on the reel stays above the floor of the thinnest can, and the film outside of the can has its complete width', () => {
  const floor = -30 + 1.7 + 1.2
  for (const [width, height] of SIZES) {
    const plan = planCan(width, height)
    const way = wayOf(plan, floor)
    const mm = CAN_MM / plan.can.radius
    for (const { middle, across, low, distance } of along(way, -way.before, way.length)) {
      const where = `${String(width)}x${String(height)} at ${String(distance / way.width)}`
      assert.ok((middle.z + across.z * low * way.width) * mm > floor || Math.hypot(middle.x, middle.y) > plan.can.radius * 0.98, `${where}: ${((middle.z + across.z * low * way.width) * mm).toFixed(2)} mm, ring ${(Math.hypot(middle.x, middle.y) / plan.can.radius).toFixed(2)}`)
      if (Math.hypot(middle.x, middle.y) > plan.can.radius) assert.equal(low, -0.5, where)
    }
  }
})
