import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, LineCurve3, Matrix4, Vector3, type BufferGeometry } from 'three'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { addSoftBlock, Coil, drilledDisc, farFacets, farTurned, hoop, ribbon, softPlate, woundFilm } from './forms.ts'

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

void test('a drilled disc has open holes, no triangle twice, and exact normals', () => {
  const holes = { reach: 20.4, radius: 4.2, first: Math.PI / 3, step: (27 * Math.PI) / 180, count: 10 }
  const disc = drilledDisc({ radius: 28.4, inner: 9, depth: 1.6, holes })
  const { min, max } = boxOf(disc)
  near(max.x - min.x, 56.8, 'width')
  near(max.z - min.z, 1.6, 'depth')
  const [position, normal, index] = [disc.getAttribute('position'), disc.getAttribute('normal'), disc.getIndex()]
  const point = (at: number) => new Vector3().fromBufferAttribute(position, at)
  let front = 0
  for (let first = 0; first < (index?.count ?? 0); first += 3) {
    const [a, b, c] = [0, 1, 2].map((each) => index?.getX(first + each) ?? 0) as [number, number, number]
    const face = point(b).sub(point(a)).cross(point(c).sub(point(a)))
    if (face.length() < 1e-6) continue
    assert.ok(face.dot(new Vector3().fromBufferAttribute(normal, a)) > -1e-6, 'a triangle looks to the wrong side')
    if ([a, b, c].every((each) => normal.getZ(each) === 1)) front += face.length() / 2
  }
  const area = Math.PI * (28.05 ** 2 - 9 ** 2 - holes.count * 4.55 ** 2)
  assert.ok(Math.abs(front / area - 1) < 0.01, `${String(front)} instead of ${String(area)}`)
})

void test('the wound film has the width of the film between its first and its last turn', () => {
  const { min, max } = boxOf(woundFilm(20, 68, 14))
  near(max.x, 68, 'radius')
  assert.ok(max.y <= 7.001 && min.y >= -7.001 && max.y > 6.6)
})

void test('a far round piece keeps its facets in the builder, and nobody sees a corner on it', () => {
  for (const radius of [1.7, 5, 13, 27, 78]) {
    const facets = farFacets(radius)
    assert.ok(radius * (1 - Math.cos(Math.PI / facets)) <= 0.15, `${String(radius)} has ${String(facets)} facets`)
    const form = farTurned([[radius, 0], [radius, 4], [0, 4]])
    // The side is one ring of facets, and the flat top is another one. The points in the middle make empty triangles.
    const triangles = (form.getIndex()?.count ?? 0) / 3
    assert.equal(triangles, facets * 4)
    const builder = new SolidBuilder()
    builder.add(form, new Matrix4())
    assert.equal((builder.build().getIndex()?.count ?? 0) / 3, triangles)
  }
})

void test('an edge of a far round piece stays sharp, and a bend is smooth', () => {
  const normals = (profile: readonly (readonly [number, number])[]) => {
    const [position, normal] = [farTurned(profile).getAttribute('position'), farTurned(profile).getAttribute('normal')]
    return new Set(Array.from({ length: position.count }, (_, index) => index).filter((index) => Math.abs(position.getY(index) - 4) < 1e-6 && Math.hypot(position.getX(index), position.getZ(index)) > 9).map((index) => normal.getY(index).toFixed(2)))
  }
  assert.deepEqual([...normals([[10, 0], [10, 4], [0, 4]])].sort(), ['0.00', '1.00'])
  assert.equal(normals([[10, 0], [10, 4], [9, 6]]).size, 1)
})
