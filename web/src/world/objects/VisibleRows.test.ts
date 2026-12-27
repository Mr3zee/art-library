import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SolidBuilder } from './SolidBuilder.ts'
import { VisibleRows } from './VisibleRows.ts'

const ROW = 100
const BOARDS = 12

/** Boards from the top down, and one upright back behind all of them. */
function build() {
  const wood = new SolidBuilder()
  for (let board = 0; board < BOARDS; board++) wood.block({ x: 0, y: -(board + 1) * ROW, z: -20, width: 300, height: 10, depth: 20, bevel: 1, grain: 'x', seed: board })
  wood.block({ x: 0, y: -BOARDS * ROW, z: -26, width: 300, height: BOARDS * ROW, depth: 6, bevel: 1, grain: 'y', seed: 50 })
  return wood.build()
}

/** The triangles that the graphics card draws, as text. */
function drawn(geometry: ReturnType<typeof build>) {
  const { start, count } = geometry.drawRange
  const index = Array.from(geometry.getIndex()?.array ?? []).slice(start, start + count)
  return Array.from({ length: index.length / 3 }, (_, at) => index.slice(at * 3, at * 3 + 3).join())
}

void test('each triangle in the opening is there at each place of the shelves, in the order of the complete geometry', () => {
  const [geometry, whole] = [build(), build()]
  const position = whole.getAttribute('position')
  const all = drawn(whole)
  const rows = new VisibleRows(geometry, ROW)
  // Down in small steps, then back up in one jump.
  const tops = [...Array.from({ length: 80 }, (_, step) => 30 - step * 13), 0]
  for (const top of tops) {
    const bottom = top - 2 * ROW
    rows.show(bottom, top)
    const shown = drawn(geometry)
    const inOpening = all.filter((corners) => {
      const heights = corners.split(',').map((corner) => position.getY(Number(corner)))
      return Math.max(...heights) >= bottom && Math.min(...heights) <= top
    })
    const set = new Set(shown)
    assert.deepEqual(inOpening.filter((corners) => !set.has(corners)), [], `the opening from ${String(top)} down`)
    assert.deepEqual(shown, all.filter((corners) => set.has(corners)))
    assert.ok(shown.length < all.length * 0.6)
  }
})

void test('a short way of the shelves writes nothing to the graphics card', () => {
  const geometry = build()
  const rows = new VisibleRows(geometry, ROW)
  rows.show(-500, -300)
  const version = geometry.getIndex()?.version
  rows.show(-540, -340)
  assert.equal(geometry.getIndex()?.version, version)
  rows.show(-640, -440)
  assert.notEqual(geometry.getIndex()?.version, version)
})
