import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, LineCurve3, Vector3, type BufferGeometry } from 'three'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { addSoftBlock, Coil, drilledDisc, hoop, ribbon, softPlate, woundFilm } from './forms.ts'

/** The smallest cosine between the plane of a triangle and the direction of the light at its corners. */
function worstFacet(geometry: BufferGeometry): number {
  const [position, normal, index] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getIndex()]
  let worst = 1
  for (let first = 0; first < (index ?? position).count; first += 3) {
    const corners = [0, 1, 2].map((each) => index?.getX(first + each) ?? first + each)
    const [a, b, c] = corners.map((corner) => new Vector3().fromBufferAttribute(position, corner)) as [Vector3, Vector3, Vector3]
    const plane = b.clone().sub(a).cross(c.clone().sub(a))
    if (plane.length() < 1e-6) continue
    plane.normalize()
    for (const corner of corners) worst = Math.min(worst, plane.dot(new Vector3().fromBufferAttribute(normal, corner)))
  }
  return worst
}
const boxOf = (geometry: BufferGeometry) => new Box3().setFromBufferAttribute(geometry.getAttribute('position') as never)
const near = (actual: number, expected: number, message: string) => { assert.ok(Math.abs(actual - expected) < 0.01, `${message}: ${String(actual)} instead of ${String(expected)}`) }
/** Two neighbors of a round form turn by at most this angle, so no corner shows near. */
const SMOOTH = Math.cos((20 * Math.PI) / 180)

void test('a soft plate has its size, faces outward, and has no visible facets', () => {
  const plate = softPlate({ width: 80, height: 110, depth: 24, round: 15, bevel: 7 })
  const { min, max } = boxOf(plate)
  near(max.x - min.x, 80, 'width')
  near(max.y - min.y, 110, 'height')
  near(max.z, 24, 'depth')
  near(min.z, 0, 'back')
  assert.ok(worstFacet(plate) > SMOOTH, String(worstFacet(plate)))
})

void test('a soft block has its size and round edges', () => {
  const wood = new SolidBuilder()
  addSoftBlock(wood, { x: 5, y: 2, z: -30, width: 200, height: 13, depth: 90, bevel: 4.4, grain: 'x', seed: 26 })
  const block = wood.build()
  const { min, max } = boxOf(block)
  for (const [actual, expected] of [[min.x, 5], [max.x, 205], [min.y, 2], [max.y, 15], [min.z, -30], [max.z, 60]] as const) near(actual, expected, 'side')
  assert.ok(worstFacet(block) > SMOOTH, String(worstFacet(block)))
})

void test('a hoop is one strip around the four sides', () => {
  const frame = hoop({ width: 84, height: 50, depth: 46, wall: 4, round: 6, bevel: 1.2 })
  const { min, max } = boxOf(frame)
  near(max.x - min.x, 84, 'width')
  near(max.y - min.y, 50, 'height')
  near(max.z - min.z, 46, 'depth')
  assert.ok(worstFacet(frame) > Math.cos((32 * Math.PI) / 180), String(worstFacet(frame)))
})

void test('a ribbon has its width and its thickness', () => {
  const strip = ribbon(new LineCurve3(new Vector3(0, 0, 0), new Vector3(0, 50, 0)), 4, 10, 0.3)
  const { min, max } = boxOf(strip)
  near(max.z - min.z, 10, 'width')
  near(max.x - min.x, 0.3, 'thickness')
  assert.ok(worstFacet(strip) > 0.99)
})

void test('a coil starts and ends on its line, and turns around it', () => {
  const [from, to] = [new Vector3(0, 40, 5), new Vector3(0, -40, 5)]
  const coil = new Coil(new LineCurve3(from, to), 20, 2.9)
  assert.ok(coil.getPoint(0).distanceTo(from) < 0.1)
  assert.ok(coil.getPoint(1).distanceTo(to) < 0.1)
  const middle = coil.getPoint(0.51)
  near(Math.hypot(middle.x, middle.z - 5), 2.9, 'radius')
})

void test('a drilled disc has real holes and a round outline', () => {
  const disc = drilledDisc({ radius: 28, depth: 1.6, holes: [[20, 0, 4.5], [0, 20, 4.5]] })
  const { min, max } = boxOf(disc)
  near(max.x - min.x, 56, 'width')
  near(max.z - min.z, 1.6, 'depth')
  const position = disc.getAttribute('position')
  for (let index = 0; index < position.count; index++) assert.ok(Math.hypot(position.getX(index) - 20, position.getY(index)) > 4.49, 'a corner is in the hole')
  // The edge around a hole is 0.35 mm wide, so two parts are enough for it.
  assert.ok(worstFacet(disc) > Math.cos((25 * Math.PI) / 180), String(worstFacet(disc)))
})

void test('the wound film has the width of the film between its first and its last turn', () => {
  const { min, max } = boxOf(woundFilm(20, 68, 14))
  near(max.x, 68, 'radius')
  assert.ok(max.y <= 7.001 && min.y >= -7.001 && max.y > 6.6)
})
