import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layBoard } from './floorBoard.ts'
import { SolidBuilder } from './SolidBuilder.ts'

const board = { left: 0, right: 600, back: 0, front: 90 }
const look = { top: 0, thickness: 18, seed: 5, tint: 1 }

void test('a groove between two boards is a line of shadow', () => {
  const floor = new SolidBuilder()
  layBoard(floor, board, [{ left: 200, right: 300, back: 30, front: 60 }], look)
  const geometry = floor.build()
  const [position, normal, tint] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('tint')]
  const top = Math.max(...Array.from({ length: position.count }, (_, index) => position.getY(index) > -0.01 ? tint.getX(index) : 0))
  for (let index = 0; index < position.count; index++) {
    const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
    if (y > -0.01) continue
    const isEdge = x < 0.01 || x > 599.99 || z < 0.01 || z > 89.99
    const share = tint.getX(index) / top
    assert.ok(share < (isEdge ? 0.2 : 0.7), `${String(share)} at ${[x, y, z].join()}`)
    // The light on the slope of an edge would turn to the reader, and the groove would be bright.
    if (y > -5) assert.ok(normal.getY(index) > 0.99 || share < 0.2)
  }
})
