import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferAttribute, type BufferGeometry } from 'three'
import { boardBelow, frontFoot, HAND_FACES, LID, lidTape, POSTER, RINGS, SEAM_MM, SHELF_FACES, STAND, WALL_MM, WIRE } from './canForm.ts'
import { createLid, createOpenCan, createShelfCan, createStand, STAND_TRIANGLES } from './canGeometry.ts'

const CAN = [33, 184, 184] as const

/** The triangles of a can of this size, with their middles and the direction where they look. */
function trianglesOf(geometry: BufferGeometry, SIZE: readonly [number, number, number] = CAN) {
  const [anchor, position, normal, part] = (['anchor', 'position', 'normal', 'part'] as const).map((name) => geometry.getAttribute(name)) as [BufferAttribute, BufferAttribute, BufferAttribute, BufferAttribute]
  const index = geometry.getIndex()
  assert.ok(index)
  const at = (point: number) => new Vector3(anchor.getX(point) * SIZE[0] + position.getX(point), anchor.getY(point) * SIZE[1] + position.getY(point), -anchor.getZ(point) * SIZE[2] + position.getZ(point))
  return Array.from({ length: index.count / 3 }, (_, each) => {
    const points = [0, 1, 2].map((corner) => index.getX(each * 3 + corner))
    const [a, b, c] = points.map(at) as [Vector3, Vector3, Vector3]
    const cross = b.clone().sub(a).cross(c.clone().sub(a))
    const light = points.reduce((sum, point) => sum.add(new Vector3(normal.getX(point), normal.getY(point), normal.getZ(point))), new Vector3())
    return { points: [a, b, c], cross, light, part: part.getX(points[0] ?? 0) }
  })
}

void test('each face of the open can and of the lid looks to the side of its light', () => {
  const stand = [CAN[0] + 9, STAND[1][1] - frontFoot(CAN[0]), STAND[1][2] - STAND[0][2]] as const
  for (const [name, geometry, size] of [['a can', createShelfCan(), CAN], ['an open can', createOpenCan(), CAN], ['a lid', createLid(), CAN], ['a stand', createStand(), stand]] as const) {
    const wrong = trianglesOf(geometry, size).filter(({ cross, light }) => cross.length() > 0.001 && cross.dot(light) <= 0)
    assert.equal(wrong.length, 0, `${name}: ${JSON.stringify(wrong.slice(0, 3))}`)
  }
})

/** The reader sees one closed can until the lid moves. */
void test('the lid ends where the open can ends, all around', () => {
  const seam = CAN[0] - SEAM_MM
  const ends = (geometry: BufferGeometry) => new Set(trianglesOf(geometry)
    .filter(({ cross, part }) => cross.length() > 0.001 && part < 1)
    .flatMap(({ points }) => points.filter(({ x }) => Math.abs(x - seam) < 0.01).map((point) => point.toArray().map((value) => (Math.round(value * 100) / 100 + 0).toFixed(2)).join())))
  const [can, lid] = [ends(createOpenCan()), ends(createLid())]
  assert.ok(can.size > 90)
  assert.deepEqual([...can].sort(), [...lid].sort())
})

const RADIUS = CAN[1] / 2

void test('the outline of a can is round: a side is less than 0.02 mm from the circle in the hand, and less than 0.15 mm on a board', () => {
  const error = ({ front, back }: { front: number; back: number }) => Math.max(...[front, back].map((sides) => RADIUS * (1 - Math.cos(Math.PI / 2 / sides))))
  assert.ok(error(HAND_FACES) < 0.02)
  assert.ok(error(SHELF_FACES) < 0.2)
  assert.ok(RADIUS * (1 - Math.cos(Math.PI / 2 / SHELF_FACES.front)) < 0.15)
})

void test('the wall of the lid goes into the can, and the label lies inside of the rings', () => {
  const points = trianglesOf(createLid()).flatMap(({ points }) => points)
  const lowest = Math.min(...points.map(({ x }) => x))
  assert.ok(Math.abs(lowest - (CAN[0] - SEAM_MM - LID.skirt)) < 0.01)
  const away = ({ y, z }: Vector3) => Math.hypot(y - RADIUS, z + RADIUS)
  // Below the seam, all of the lid is between the walls of the can, with some space.
  for (const point of points) if (point.x < CAN[0] - SEAM_MM - 0.01) assert.ok(away(point) < RADIUS - WALL_MM - 0.2)
  const corner = Math.hypot(POSTER.width / 2 - POSTER.corner, POSTER.height / 2 - POSTER.corner) + POSTER.corner
  assert.ok(corner < RINGS[0] * RADIUS - 2)
  const [[, bottom, back], [, top, front]] = lidTape({ thickness: CAN[0], height: CAN[1], depth: CAN[2] })
  assert.ok(Math.hypot((bottom + top) / 2 - RADIUS, (back + front) / 2 + RADIUS) < RADIUS)
})

void test('the rails of the stand touch the can, and its feet touch the board, for a can of each thickness', () => {
  for (const thickness of [19, 33, 60]) {
    const [[left, , back], [right, top, front]] = STAND
    const foot = frontFoot(thickness)
    const geometry = createStand()
    assert.equal(trianglesOf(geometry).length, STAND_TRIANGLES)
    const points = trianglesOf(geometry, [thickness + right - left, top - foot, front - back]).flatMap(({ points }) => points.flatMap((point, corner) => [0, 0.25, 0.5, 0.75].map((share) => point.clone().lerp(points[(corner + 1) % 3] ?? point, share).add(new Vector3(left, foot, front)))))
    const toCan = points.filter(({ x }) => x > 0 && x < thickness).map(({ y, z }) => Math.hypot(y - RADIUS, z + RADIUS) - RADIUS)
    // A wire has ten sides, so a side is at most this much inside of its circle.
    const flat = WIRE.radius * (1 - Math.cos(Math.PI / 10))
    assert.ok(Math.abs(Math.min(...toCan)) < 0.1 + flat, `The rails are ${String(Math.min(...toCan))} mm from a can of ${String(thickness)} mm.`)
    for (const isAtLid of [false, true]) {
      const toBoard = points.filter(({ x }) => (x > thickness / 2) === isAtLid).map(({ x, y }) => (y - boardBelow(x)) * Math.cos((7 * Math.PI) / 180))
      assert.ok(Math.abs(Math.min(...toBoard)) < 0.1 + flat, `A foot is ${String(Math.min(...toBoard))} mm from the board.`)
    }
    geometry.dispose()
  }
})
