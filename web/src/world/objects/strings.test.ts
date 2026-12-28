import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferGeometry } from 'three'
import { buildHanger, PIN } from './ringForm.ts'
import { CASE, CASE_DEPTH, WINDOW } from './caseForm.ts'
import { casePose, COURSES, restOf } from './caseMoves.ts'
import { planCases, RING, RING_CASES, RING_MIDDLE } from './ringPlan.ts'
import { buildHook, buildRing, buildTwine, twineLength } from './tagRing.ts'

const pointsOf = (geometry: BufferGeometry) => {
  const place = geometry.getAttribute('position')
  return Array.from({ length: place.count }, (_, index) => new Vector3().fromBufferAttribute(place, index))
}
const fromPin = ({ x, y }: Vector3) => Math.hypot(x, y)

/** The sides of the triangles and the normals of their points agree. */
function turnsOutward(geometry: BufferGeometry): boolean {
  const [points, normal, index] = [pointsOf(geometry), geometry.getAttribute('normal'), geometry.getIndex()]
  for (let corner = 0; corner < (index?.count ?? 0); corner += 3) {
    const [a, b, c] = [0, 1, 2].map((each) => points[index?.getX(corner + each) ?? 0] ?? new Vector3()) as [Vector3, Vector3, Vector3]
    const face = b.clone().sub(a).cross(c.clone().sub(a))
    if (face.dot(new Vector3().fromBufferAttribute(normal, index?.getX(corner) ?? 0)) < -1e-6) return false
  }
  return true
}

void test('the string of a spare label lies on the shaft of its nail and never goes into it', () => {
  const near = Math.min(...pointsOf(buildHanger(40, 17, 1.9, 3.9)).map(fromPin))
  assert.ok(near > PIN.radius - 0.05 && near < PIN.radius + 0.12, String(near))
})

void test('the ring of old labels rests in the lowest place of its hook, and the hook comes out of the wall', () => {
  const hook = pointsOf(buildHook())
  const near = Math.min(...pointsOf(buildRing()).map(fromPin))
  assert.ok(Math.abs(near - RING.hook) < 0.05, String(near))
  assert.ok(Math.abs(Math.min(...hook.map(({ z }) => z)) + RING.out) < 0.1)
  // The end of the hook is higher than the wire of the ring, so the ring can't slide off.
  assert.ok(Math.max(...hook.filter(({ z }) => z > 4).map(({ y }) => y)) > RING.hook + 2 * RING.wire + 2)
  // Around the ring, the hook is lowest at the ring.
  const top = (from: number, to: number) => Math.max(...hook.filter(({ y, z }) => z > from && z < to && y > -4).map(({ y }) => y))
  assert.ok(top(-0.8, 0.8) < top(-9, -7) && top(-0.8, 0.8) < top(4, 6))
})

const STRANDS = [0, 0, 1, 1] as const
/** The area of all triangles. It tells how much twine there is. */
const areaOf = (geometry: BufferGeometry) => {
  const [points, index] = [pointsOf(geometry), geometry.getIndex()]
  let sum = 0
  for (let corner = 0; corner < (index?.count ?? 0); corner += 3) {
    const [a, b, c] = [0, 1, 2].map((each) => points[index?.getX(corner + each) ?? 0] ?? new Vector3()) as [Vector3, Vector3, Vector3]
    sum += b.clone().sub(a).cross(c.clone().sub(a)).length() / 2
  }
  return sum
}

void test('each twine goes around the wire of the ring and through the hole of its case', () => {
  for (const [index, place] of planCases(RING_CASES, 250).places.entries()) {
    const twine = buildTwine(place.on, place, twineLength(place.on, place), STRANDS)
    const points = pointsOf(twine)
    const wire = RING_MIDDLE - Math.sqrt(RING.radius ** 2 - place.on ** 2)
    assert.ok(Math.max(...points.map(({ y }) => y)) > wire + RING.wire, String(index))
    // The twine at the hole has the case between its two sides.
    const atHole = points.filter(({ x, y }) => Math.hypot(x - place.x, y - place.y) < CASE.hole)
    assert.ok(atHole.some(({ z }) => z > place.z) && atHole.some(({ z }) => z < place.z - CASE_DEPTH), String(index))
    assert.ok(turnsOutward(twine), String(index))
    assert.ok((twine.getIndex()?.count ?? 0) / 3 < 600, String((twine.getIndex()?.count ?? 0) / 3))
  }
})

void test('no twine crosses the name of another case', () => {
  for (let count = 1; count <= RING_CASES; count++) {
    const { places } = planCases(count, 250)
    for (const [index, place] of places.entries()) {
      const twine = buildTwine(place.on, place, twineLength(place.on, place), STRANDS)
      const [points, corners] = [pointsOf(twine), twine.getIndex()]
      // The pieces are long, so the points between their ends count too.
      const all = Array.from({ length: (corners?.count ?? 0) - 1 }, (_, corner) => [corners?.getX(corner) ?? 0, corners?.getX(corner + 1) ?? 0] as const)
        .flatMap(([a, b]) => Array.from({ length: 9 }, (_, step) => (points[a] ?? new Vector3()).clone().lerp(points[b] ?? new Vector3(), step / 8)))
      for (const [other, { x, y, z, turn }] of places.entries()) {
        if (other === index) continue
        const isCrossed = all.some((point) => {
          const [dx, dy] = [point.x - x, point.y - y]
          const [across, along] = [dx * Math.cos(turn) + dy * Math.sin(turn), dy * Math.cos(turn) - dx * Math.sin(turn)]
          return point.z > z - CASE_DEPTH && Math.abs(across) < WINDOW.width / 2 && Math.abs(along - WINDOW.y) < WINDOW.height / 2
        })
        assert.ok(!isCrossed, `${String(count)}: the twine of ${String(index)} on ${String(other)}`)
      }
    }
  }
})

void test('the twine keeps its length when its case comes nearer to the ring', () => {
  for (const [index, place] of planCases(RING_CASES, 250).places.entries()) {
    const length = twineLength(place.on, place)
    const hanging = areaOf(buildTwine(place.on, place, length, STRANDS))
    const level = buildTwine(place.on, casePose(restOf(place), 1, 1, COURSES.wide), length, STRANDS)
    assert.ok(Math.abs(areaOf(level) / hanging - 1) < 0.12, `${String(index)}: ${String(areaOf(level) / hanging)}`)
    assert.ok(turnsOutward(level), String(index))
    // In front of the case, the twine is beside the window, so it covers no name.
    const { x, y, z, turn } = casePose(restOf(place), 1, 1, COURSES.wide)
    const isOverName = pointsOf(level).some((point) => {
      const [dx, dy] = [point.x - x, point.y - y]
      const [across, along] = [dx * Math.cos(turn) + dy * Math.sin(turn), dy * Math.cos(turn) - dx * Math.sin(turn)]
      return point.z > z && Math.abs(across) < WINDOW.width / 2 && Math.abs(along - WINDOW.y) < WINDOW.height / 2
    })
    assert.ok(!isOverName, String(index))
  }
})
