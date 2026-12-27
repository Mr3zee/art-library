import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type BufferGeometry, Matrix4, Vector3 } from 'three'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { addCastor, FIELD, insideTufts, pad, puffAt, SEAT, tuftedLeather } from './chairForm.ts'

type Triangle = [Vector3, Vector3, Vector3]

const pointsOf = (geometry: BufferGeometry) => {
  const position = geometry.getAttribute('position')
  return Array.from({ length: position.count }, (_, index) => new Vector3().fromBufferAttribute(position, index))
}

function trianglesOf(geometry: BufferGeometry): Triangle[] {
  const points = pointsOf(geometry)
  const indices = geometry.getIndex()?.array ?? []
  return Array.from({ length: indices.length / 3 }, (_, index) => [0, 1, 2].map((corner) => points[indices[index * 3 + corner] ?? 0]) as Triangle)
}

void test('the leather of the back is one whole sheet', () => {
  const triangles = trianglesOf(tuftedLeather())
  const edges = new Map<string, number>()
  const name = ({ x, y }: Vector3) => `${x.toFixed(2)} ${y.toFixed(2)}`
  for (const [a, b, c] of triangles) {
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    assert.ok(area > -1e-3, 'Each triangle looks to the reader.')
    for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
      const key = [name(from), name(to)].sort().join('|')
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
  }
  // An edge with one triangle is the end of the sheet. A tooth or a hole would have such an edge far from the outline.
  for (const [key, count] of edges) {
    const [from = '', to = ''] = key.split('|')
    if (count !== 1 || from === to) continue
    for (const point of [from, to]) {
      const [x = 0, y = 0] = point.split(' ').map(Number)
      assert.ok(Math.abs(insideTufts(x, y).inside) < 0.05, `${point} is ${String(insideTufts(x, y).inside)} mm from the outline.`)
    }
  }
})

void test('the leather of the back ends flat on the frame', () => {
  for (const { x, y, z } of pointsOf(tuftedLeather())) {
    const { inside } = insideTufts(x, y)
    if (inside > 0.5) assert.ok(Math.abs(z - puffAt(x, y)) < 1e-3)
    if (inside < 0.01) assert.ok(z < 0.6, String(z))
  }
})

void test('a pad has no ridge: two faces beside each other around its middle have almost the same direction', () => {
  for (const form of [SEAT, FIELD]) {
    const neighbors = new Map<string, Vector3>()
    for (const [a, b, c] of trianglesOf(pad({ ...form, folds: 0 }))) {
      if ([a, b, c].some(({ x, y, z }) => y < form.height / 2 || Math.abs(x) > form.width * 0.36 || Math.abs(z) > form.depth * 0.36)) continue
      const normal = b.clone().sub(a).cross(c.clone().sub(a))
      if (normal.length() < 1e-3) continue
      normal.normalize()
      for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
        const key = [from, to].map(({ x, z }) => `${x.toFixed(2)} ${z.toFixed(2)}`).sort().join('|')
        const other = neighbors.get(key)
        if (other) assert.ok(other.angleTo(normal) < 0.21, `${String(other.angleTo(normal))} at ${key}`)
        else neighbors.set(key, normal)
      }
    }
  }
})

void test('the wheel of a castor stands on the floor', () => {
  const brass = new SolidBuilder()
  addCastor(brass, new Matrix4())
  const lowest = Math.min(...pointsOf(brass.build()).map(({ y }) => y))
  assert.ok(Math.abs(lowest) < 0.05, String(lowest))
})
