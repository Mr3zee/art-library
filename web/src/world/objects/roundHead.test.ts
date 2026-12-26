import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferGeometry } from 'three'
import { nailHead, screwHead } from './roundHead.ts'
import { turned } from './turned.ts'

/** The heads of the rooms, from the crate to the door. */
const SIZES = [1.1, 1.4, 2, 2.6, 3.6]
const HEADS: [string, (radius: number) => BufferGeometry][] = [['screw', screwHead], ['nail', (radius) => nailHead(radius, 0.6)]]

const trianglesOf = (geometry: BufferGeometry) => (geometry.getIndex()?.count ?? 0) / 3

function cornersOf(geometry: BufferGeometry) {
  const [position, normal, index] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getIndex()]
  assert.ok(index)
  return Array.from({ length: index.count / 3 }, (_, triangle) => [0, 1, 2].map((step) => {
    const at = index.getX(triangle * 3 + step)
    return { place: new Vector3().fromBufferAttribute(position, at), normal: new Vector3().fromBufferAttribute(normal, at) }
  }))
}

void test('the outline of a small head has no corner in a near picture', () => {
  for (const [name, head] of HEADS) for (const radius of SIZES) {
    // The largest distance between an edge of the outline and the circle. A near picture has about 14 pixels for a millimeter.
    const edges = cornersOf(head(radius)).flatMap((corners) => corners.map(({ place }, at) => [place, corners[(at + 1) % 3]?.place ?? place] as const))
    const outline = edges.filter((edge) => edge.every(({ x, z }) => Math.hypot(x, z) > radius * 0.999))
    assert.ok(outline.length >= 24, name)
    for (const [one, two] of outline) assert.ok(radius - Math.hypot((one.x + two.x) / 2, (one.z + two.z) / 2) < 0.032, `${name} ${String(radius)} mm`)
  }
})

void test('each side of a small head looks out, in the direction of its light', () => {
  for (const [name, head] of HEADS) for (const corners of cornersOf(head(2))) {
    const [a, b, c] = corners.map(({ place }) => place)
    const face = b.clone().sub(a).cross(c.clone().sub(a))
    assert.ok(face.length() > 1e-6, name)
    for (const { normal } of corners) assert.ok(normal.dot(face) > 0, name)
  }
})

void test('a round screw head has fewer triangles than a turned one with corners', () => {
  const profile = [[1, 0], [1, 0.12], [0.9, 0.3], [0.62, 0.44], [0, 0.51]] as const
  for (const radius of SIZES) assert.ok(trianglesOf(screwHead(radius)) < trianglesOf(turned(profile.map(([r, y]) => [r * radius, y * radius] as const))))
})
