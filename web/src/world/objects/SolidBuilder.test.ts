import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SolidBuilder } from './SolidBuilder.ts'

const block = (z: number, seed: number) => ({ x: 0, y: 0, z, width: 10, height: 10, depth: 2, bevel: 0.5, grain: 'x', seed }) as const

void test('the triangles go from the front to the back, and equal ones keep their order', () => {
  const builder = new SolidBuilder()
  builder.block(block(-40, 1))
  builder.block(block(0, 2))
  builder.block(block(0, 3))
  const geometry = builder.build()
  const position = geometry.getAttribute('position')
  const index = Array.from(geometry.getIndex()?.array ?? [])
  const triangles = Array.from({ length: index.length / 3 }, (_, at) => index.slice(at * 3, at * 3 + 3))
  const fronts = triangles.map((corners) => Math.max(...corners.map((corner) => position.getZ(corner))))
  assert.deepEqual(fronts, fronts.toSorted((a, b) => b - a))
  // Each block has 24 corners. The front faces of the second and the third block are at the same depth.
  const blocks = triangles.filter((_, at) => fronts[at] === 2).map(([corner = 0]) => Math.floor(corner / 24))
  assert.deepEqual(new Set(blocks), new Set([1, 2]))
  assert.deepEqual(blocks, blocks.toSorted((a, b) => a - b))
})
