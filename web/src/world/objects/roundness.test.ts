import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CylinderGeometry, LatheGeometry, Vector2, Vector3, type BufferGeometry } from 'three'
import { facetsOf, facetsOfRing, MOST_TURN } from './roundness.ts'
import { slab } from './shapes.ts'
import { GRAIN_TILE, SolidBuilder } from './SolidBuilder.ts'
import { rounded, turned } from './turned.ts'

/** The largest angle between the light at two corners of one triangle. */
function mostBend(geometry: BufferGeometry): number {
  const normal = geometry.getAttribute('normal')
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const at = (corner: number) => index?.getX(corner) ?? corner
  let most = 0
  for (let first = 0; first < (index?.count ?? position.count); first += 3) {
    // At the axis, all directions of the surface meet.
    const corners = [0, 1, 2].map((step) => at(first + step)).filter((corner) => Math.hypot(position.getX(corner), position.getZ(corner)) > 1e-3)
    const normals = corners.map((corner) => new Vector3().fromBufferAttribute(normal, corner))
    for (const one of normals) for (const two of normals) most = Math.max(most, one.angleTo(two))
  }
  return most
}

/** The different directions around the axis. */
const facets = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute('position')
  return new Set(Array.from({ length: position.count }, (_, at) => at).filter((at) => Math.hypot(position.getX(at), position.getZ(at)) > 1e-3)
    .map((at) => Math.round((Math.atan2(position.getX(at), position.getZ(at)) + Math.PI * 2) * 1000) % Math.round(Math.PI * 2000))).size
}

const KNOB = [[0, 0], [9, 0], [9.5, 2], [6, 5], [7, 9], [4, 12], [0, 13]] as const

void test('a circle has no corner that a person sees near, at any size', () => {
  for (const radius of [3, 5, 9, 20, 75, 180]) {
    assert.ok(radius * (1 - Math.cos(Math.PI / facetsOf(radius))) <= 0.05, `${String(radius)} mm`)
    assert.ok((Math.PI * 2) / facetsOf(radius) <= MOST_TURN + 1e-9, `${String(radius)} mm`)
  }
  // A tiny screw is only some pixels wide.
  for (const radius of [0.6, 1.5, 2.5]) assert.ok(radius * (1 - Math.cos(Math.PI / facetsOf(radius))) < 0.09, `${String(radius)} mm`)
  assert.ok(facetsOf(0.5) < facetsOf(2) && facetsOf(9) < facetsOf(75))
})

void test('the size of a turned piece decides its facets, and not the caller', () => {
  assert.equal(facets(turned(KNOB, 14, 1)), facetsOf(9.5))
  assert.equal(facets(turned(KNOB.map(([r, h]) => [r * 8, h] as const), 32)), facetsOf(76))
})

void test('the line of light on a ring has no corners', () => {
  // The ring of the old labels, and one of the rings of the key.
  for (const [radius, wire] of [[7, 0.9], [4.5, 1]] as const) assert.ok(facetsOfRing(radius, wire) >= 48)
  for (const radius of [0.9, 3, 14, 40]) assert.equal(facetsOfRing(radius, 1) % 4, 0)
})

void test('the light flows over a turned piece from ring to ring', () => {
  assert.ok(mostBend(turned(KNOB)) < 0.95)
  // With the raw points of the profile, the light jumps.
  assert.ok(mostBend(turned(KNOB, 12)) > mostBend(turned(KNOB)))
})

void test('a piece with corners on purpose keeps them', () => {
  assert.equal(facets(turned(KNOB, 6)), 6)
  const nut = new CylinderGeometry(4, 4, 3, 6)
  assert.equal(rounded(nut), nut)
})

void test('a piece that its caller drew very fine stays exactly so: the lock of the red cabinet', () => {
  const ring = [[16.5, 0], [16.5, 1.6], [16, 2.3], [13.1, 5]] as const
  const own = turned(ring, 56, 2)
  assert.equal(facets(own), 56)
  assert.equal(rounded(own), own)
  // Two points make a straight part, so the raw forms of three.js agree.
  const pipe = [[10, 0], [10, 5]] as const
  const expected = new LatheGeometry(pipe.map(([x, y]) => new Vector2(x, y)), 60)
  assert.deepEqual(turned(pipe, 60, 2).getAttribute('position').array, expected.getAttribute('position').array)
  assert.deepEqual(turned(pipe, 60, 2).getAttribute('normal').array, expected.getAttribute('normal').array)
})

void test('a raw cylinder gets the facets of its size in the room, and a bent one stays as it is', () => {
  assert.equal(facets(rounded(new CylinderGeometry(20, 20, 5, 16))), facetsOf(20))
  assert.equal(facets(rounded(new CylinderGeometry(1, 1, 1, 16), 20)), facetsOf(20))
  const bent = new CylinderGeometry(20, 20, 5, 16)
  bent.getAttribute('position').setX(3, 40)
  assert.equal(rounded(bent), bent)
})

void test('the round corners of a plate have no flat parts in the light, and its faces stay flat', () => {
  const plate = slab({ width: 80, height: 50, depth: 4, round: 12, bevel: 1 })
  // three.js gives each triangle its own light. Two triangles of the side that meet at a point must have the same light there.
  const [place, light] = [plate.getAttribute('position'), plate.getAttribute('normal')]
  const known = new Map<string, Vector3>()
  let most = 0
  for (let at = 0; at < place.count; at++) {
    const normal = new Vector3().fromBufferAttribute(light, at)
    if (Math.abs(normal.z) > 0.3) continue
    const key = [place.getX(at), place.getY(at), place.getZ(at)].map((value) => value.toFixed(3)).join()
    const other = known.get(key)
    if (other) most = Math.max(most, normal.angleTo(other))
    else known.set(key, normal)
  }
  assert.ok(known.size > 20 && most < 0.05, String(most))
  const { array } = plate.getAttribute('normal')
  assert.ok(array.some((value, at) => at % 3 === 2 && value > 0.99))
})

const board = (seed: number, size: { width: number; height: number; depth: number }) => new SolidBuilder().block({ x: 0, y: 0, z: 0, ...size, bevel: 1, grain: 'x', seed }).build()
/** How far the picture goes along a millimeter of the front. */
const waysOf = (geometry: BufferGeometry) => {
  const [uv, position, normal] = [geometry.getAttribute('uv'), geometry.getAttribute('position'), geometry.getAttribute('normal')]
  for (let one = 0; one < 24; one++) for (let two = 0; two < 24; two++) {
    if (normal.getZ(one) < 0.9 || normal.getZ(two) < 0.9) continue
    const [across, same] = [position.getX(two) - position.getX(one), Math.hypot(position.getY(two) - position.getY(one), position.getZ(two) - position.getZ(one))]
    if (across > 50 && same < 1e-6) return Math.round(((uv.getX(two) - uv.getX(one)) / across) * GRAIN_TILE.length)
  }
  throw new Error('No front.')
}

void test('some boards are mirrored, a wall never is, and the frame of the red cabinet isn\'t', () => {
  const seeds = Array.from({ length: 40 }, (_, seed) => seed)
  assert.deepEqual(new Set(seeds.map((seed) => waysOf(board(seed, { width: 300, height: 30, depth: 20 })))), new Set([1, -1]))
  assert.deepEqual(new Set(seeds.map((seed) => waysOf(board(seed, { width: 3000, height: 2000, depth: 20 })))), new Set([1]))
  assert.equal(waysOf(board(4, { width: 300, height: 30, depth: 30 })), 1)
})

void test('the cut end of a wide board shows arcs, and a thin strip or a shelf doesn\'t pay for them', () => {
  const triangles = (size: { width: number; height: number; depth: number }) => (board(1, size).getIndex()?.count ?? 0) / 3
  // A block has six faces, twelve edges, and eight corners.
  const plain = 6 * 2 + 12 * 2 + 8
  assert.ok(triangles({ width: 300, height: 60, depth: 20 }) > plain)
  assert.equal(triangles({ width: 300, height: 22, depth: 250 }), plain)
  assert.equal(triangles({ width: 300, height: 9, depth: 9 }), plain)
})

void test('a hollow of a turned piece is darker than its rim', () => {
  const shade = turned([[0, 0], [8, 0], [8, 2], [5, 2.4], [5, 4], [8, 4.4], [8, 7], [0, 7]]).getAttribute('shade')
  assert.ok(Math.min(...shade.array) < 0.7)
  assert.equal(Math.max(...shade.array), 1)
})
