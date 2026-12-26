import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Matrix4, Vector3, type BufferGeometry } from 'three'
import { box, depthBetween } from '../../solids.ts'
import { buildCabinet, doorOf, hoodAt, lockOf, openingOf, ventsOf } from './cabinet.ts'
import { CABINET, DOOR_BACK_MM, FOLD_MM, GAP_MM, LID, LOCK, SHEET_MM, VENT, VENTS } from './measures.ts'

const SIDES = ['left', 'right'] as const
const NEAR = 0.01
const { body, frame, dark, doors, behindVents, locks } = buildCabinet()
const all = [body, frame, dark, doors.left, doors.right, behindVents.left, behindVents.right, locks.left, locks.right]

const isNear = (value: number, expected: number, message: string) => { assert.ok(Math.abs(value - expected) < NEAR, `${message}: ${value.toFixed(3)} and not ${expected.toFixed(3)}`) }

/** The points of a geometry, or of one part of it. */
function pointsOf(geometry: BufferGeometry, { start, end } = { start: 0, end: geometry.getAttribute('position').count }): Vector3[] {
  const places = geometry.getAttribute('position')
  return Array.from({ length: end - start }, (_, index) => new Vector3().fromBufferAttribute(places, start + index))
}
const partsOf = (geometry: BufferGeometry) => (geometry.userData['parts'] as { start: number; end: number }[]).map((part) => new Box3().setFromPoints(pointsOf(geometry, part)))
const solidOf = ({ min, max }: Box3) => box(new Matrix4().elements, min.toArray(), max.toArray())

void test('the cabinet has the size of "One scale"', () => {
  assert.deepEqual(CABINET, { width: 1190, height: 630, depth: 360, free: 181, body: 199 })
  // The hoods and the locks stand out of the doors, a little over the front of the lid.
  const whole = new Box3()
  for (const geometry of [body, frame, dark]) whole.union(new Box3().setFromPoints(pointsOf(geometry)))
  for (const [axis, from, to] of [['x', 0, 1190], ['y', 0, 630], ['z', -360, 0]] as const) {
    isNear(whole.min[axis], from, `the lowest ${axis}`)
    isNear(whole.max[axis], to, `the highest ${axis}`)
  }
  for (const geometry of all) assert.ok(new Box3().setFromPoints(pointsOf(geometry)).max.z < 3)
  const red = new Box3().setFromPoints(pointsOf(body))
  isNear(red.min.y, CABINET.body, 'the lower edge of the red body')
  // The free space ends at the lower edge of the rails, and the legs are the only parts below it.
  const low = partsOf(frame).filter(({ min }) => min.y < CABINET.free - NEAR)
  assert.equal(low.length, 4)
  for (const { min, max } of low) isNear(max.x - min.x, max.z - min.z, 'a leg is square')
})

void test('a gap of 3 mm is around each door, and the door is 1 mm behind the front', () => {
  assert.deepEqual([GAP_MM, DOOR_BACK_MM], [3, 1])
  const front = partsOf(body)[0]?.max.z ?? 0
  for (const side of SIDES) {
    const opening = openingOf(side)
    const door = new Box3().setFromPoints(pointsOf(doors[side]).filter(({ y }) => y < doorOf(side).bottom + VENTS.first - 20 || y > doorOf(side).top - 20))
    isNear(door.min.x - opening.left, 3, `${side}: the left gap`)
    isNear(opening.right - door.max.x, 3, `${side}: the right gap`)
    isNear(door.min.y - opening.bottom, 3, `${side}: the lower gap`)
    isNear(opening.top - door.max.y, 3, `${side}: the upper gap`)
    isNear(front - door.max.z, 1, `${side}: the face of the door`)
  }
})

void test('each fold has a radius from 1 to 2 mm, and the light sees a curve on it', () => {
  const radius: number = FOLD_MM
  assert.ok(radius >= 1 && radius <= 2)
  const { left, right, bottom, top } = doorOf('left')
  const y = (bottom + top) / 2
  const center = new Vector3(left + FOLD_MM, 0, -LID.out - DOOR_BACK_MM - FOLD_MM)
  const normals = doors.left.getAttribute('normal')
  const turns = new Set<string>()
  pointsOf(doors.left).forEach((point, index) => {
    const isOnFold = point.x < left + FOLD_MM - NEAR && point.z > center.z + NEAR && point.y > bottom + 2 * FOLD_MM - NEAR - 2 && point.y < top
    if (!isOnFold || Math.abs(point.y - y) > (top - bottom) / 2 - FOLD_MM + NEAR) return
    const away = new Vector3(point.x - center.x, 0, point.z - center.z)
    isNear(away.length(), FOLD_MM, 'the distance from the middle of the fold')
    const normal = new Vector3().fromBufferAttribute(normals, index)
    if (Math.abs(normal.y) < NEAR) assert.ok(away.normalize().distanceTo(normal) < NEAR, 'The normal of a fold is not the one of its curve.')
    turns.add(point.z.toFixed(3))
  })
  assert.ok(turns.size >= 5, `the fold has only ${String(turns.size)} rows between its ends`)
  assert.ok(right > left)
})

void test('each door has two groups of five vents with a round hood, the edge of the sheet, and an open slot', () => {
  for (const side of SIDES) {
    const vents = ventsOf(side)
    assert.equal(vents.length, 10)
    assert.equal(new Set(vents.map(({ x }) => x.toFixed(2))).size, 2)
    const face = -LID.out - DOOR_BACK_MM
    const points = pointsOf(doors[side])
    for (const { x, y } of vents) {
      const own = points.filter((point) => point.x > x - NEAR && point.x < x + VENTS.width + NEAR && point.y > y - VENT.slot - 1 && point.y < y + VENT.hood + NEAR)
      isNear(Math.max(...own.map(({ z }) => z)) - face, VENT.out, 'the hood stands out')
      // The lip goes from the outer to the inner side of the sheet, below the hood.
      const lip = own.filter((point) => Math.abs(point.x - x - VENTS.width / 2) < NEAR && point.y < y + NEAR && point.z > face + 1)
      isNear(Math.max(...lip.map(({ z }) => z)) - Math.min(...lip.map(({ z }) => z)), SHEET_MM, 'the thickness of the edge')
      const places = lip.map((point) => point.y)
      isNear(y - Math.min(...places), SHEET_MM / 2, 'the edge is round')
    }
    // No triangle of the door covers a slot.
    const index = doors[side].getIndex()
    assert.ok(index)
    const slots = vents.map(({ x, y }) => new Vector3(x + VENTS.width / 2, y - VENT.slot / 2, 0))
    for (let at = 0; at < index.count; at += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => points[index.getX(at + corner)] ?? new Vector3()) as [Vector3, Vector3, Vector3]
      const turn = (from: Vector3, to: Vector3, point: Vector3) => (to.x - from.x) * (point.y - from.y) - (to.y - from.y) * (point.x - from.x)
      for (const slot of slots) {
        const turns = [turn(a, b, slot), turn(b, c, slot), turn(c, a, slot)]
        assert.ok(!(turns.every((value) => value > NEAR) || turns.every((value) => value < -NEAR)), 'A part of the door covers a slot.')
      }
    }
  }
  // The hood grows from the crease to its edge and never sinks again.
  const middle = Array.from({ length: 15 }, (_, step) => hoodAt(VENTS.width / 2, VENT.hood - step))
  middle.slice(1).forEach((out, index) => { assert.ok(out > (middle[index] ?? 0)) })
})

void test('no part of the cabinet goes through another one', () => {
  const [front, lid] = partsOf(body) as [Box3, Box3]
  isNear(lid.min.y - front.max.y, LID.line, 'the dark line below the lid')
  const tubes = partsOf(frame)
  tubes.forEach((tube, index) => {
    for (const other of [...tubes.slice(index + 1), front]) assert.ok(depthBetween(solidOf(tube), solidOf(other)) <= NEAR, 'A tube of the frame is in another part.')
  })
  const inside = partsOf(dark)[0]
  assert.ok(inside)
  for (const side of SIDES) {
    const [door, sheet] = [new Box3().setFromPoints(pointsOf(doors[side])), new Box3().setFromPoints(pointsOf(behindVents[side]))]
    assert.ok(depthBetween(solidOf(door), solidOf(inside)) <= NEAR, 'The inside is in a door.')
    // The door is an open box, and the dark sheet is in it without a touch.
    const { left, right, bottom, top } = doorOf(side)
    assert.ok(sheet.min.x > left + SHEET_MM && sheet.max.x < right - SHEET_MM && sheet.min.y > bottom + SHEET_MM && sheet.max.y < top - SHEET_MM, 'The dark sheet is in the side of a door.')
    assert.ok(sheet.max.z < -LID.out - DOOR_BACK_MM - SHEET_MM && sheet.min.z > door.min.z, 'The dark sheet is in the front of a door.')
    const lock = new Box3().setFromPoints(pointsOf(locks[side]))
    isNear(lock.min.z, -LID.out - DOOR_BACK_MM, 'the lock stands on the door')
    const { x, y } = lockOf(side)
    assert.ok(x - LOCK.radius > left + FOLD_MM && x + LOCK.radius < right - FOLD_MM, 'A lock is on a fold.')
    const hoods = ventsOf(side).map((vent) => new Box3(new Vector3(vent.x, vent.y - VENT.slot, -LID.out - DOOR_BACK_MM), new Vector3(vent.x + VENTS.width, vent.y + VENT.hood, 0)))
    hoods.forEach((hood, index) => {
      assert.ok(depthBetween(solidOf(hood), solidOf(lock)) <= NEAR, 'A lock is in a vent.')
      for (const other of hoods.slice(index + 1)) assert.ok(depthBetween(solidOf(hood), solidOf(other)) <= NEAR, 'Two vents overlap.')
    })
    assert.ok(y > bottom)
  }
})

void test('the cabinet has few triangles', () => {
  const count = all.reduce((sum, geometry) => sum + (geometry.getIndex()?.count ?? geometry.getAttribute('position').count) / 3, 0)
  assert.ok(count < 21_500, `${String(count)} triangles`)
})
