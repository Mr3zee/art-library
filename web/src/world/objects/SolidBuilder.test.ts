import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GRAIN_TILE, SolidBuilder, type SolidPart } from './SolidBuilder.ts'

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
  // The front faces of the second and the third block are at the same depth.
  const parts = geometry.userData['parts'] as SolidPart[]
  const blocks = triangles.filter((_, at) => fronts[at] === 2).map(([corner = 0]) => parts.findIndex(({ start, end }) => corner >= start && corner < end))
  assert.deepEqual(new Set(blocks), new Set([1, 2]))
  assert.deepEqual(blocks, blocks.toSorted((a, b) => a - b))
})

void test('the grain of a board goes on in the bevels at its ends', () => {
  const geometry = new SolidBuilder().block({ x: 0, y: 0, z: 0, width: 400, height: 20, depth: 120, bevel: 3, grain: 'x', seed: 5 }).build()
  const [position, uv, index] = [geometry.getAttribute('position'), geometry.getAttribute('uv'), Array.from(geometry.getIndex()?.array ?? [])]
  let bevels = 0
  for (let first = 0; first < index.length; first += 3) {
    const corners = index.slice(first, first + 3)
    const places = corners.map((corner) => position.getX(corner))
    // A bevel at an end goes from the edge of a long side to the end. The end itself has all of its points at the same place.
    const [low, high] = [Math.min(...places), Math.max(...places)]
    if (high - low < 1 || high - low > 4) continue
    bevels++
    for (const other of corners.slice(1)) {
      const [one = 0] = corners
      const wood = Math.abs(uv.getX(one) - uv.getX(other)) * GRAIN_TILE.length
      assert.ok(Math.abs(wood - Math.abs(position.getX(one) - position.getX(other))) < 0.01, `${String(wood)} mm of the picture`)
    }
  }
  // Two ends with four edges of two triangles and four corners each.
  assert.equal(bevels, 2 * (4 * 2 + 4))
})
