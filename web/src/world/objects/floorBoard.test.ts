import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { cellsOf, jointAt, layBoard } from './floorBoard.ts'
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
    // The light on another direction would turn to the reader: a bright groove, or white dots in a hole.
    assert.ok(normal.getY(index) > 0.99)
  }
})

void test('wood closes each inner corner of a hole, and a straight edge has none', () => {
  const holes = [{ left: 200, right: 300, back: 30, front: 60 }, { left: 220, right: 280, back: 20, front: 70 }]
  const corners = cellsOf(board, holes).flatMap((cell) => cell.corners.map(({ side, at }) => `${String(cell[side])},${String(cell[at])}`))
  // The hole has the form of a cross: eight inner corners, and each one closes the edges of both sides.
  assert.deepEqual([...new Set(corners)].sort(), ['200,30', '200,60', '220,20', '220,70', '280,20', '280,70', '300,30', '300,60', '20,220', '20,280', '30,200', '30,300', '60,200', '60,300', '70,220', '70,280'].sort())
  assert.equal(corners.length, 16)
  assert.deepEqual(cellsOf(board, []).flatMap(({ corners: none }) => none), [])
})

void test('no joint is at the edge of a hole', () => {
  const holes = [{ left: 200, right: 300, back: 30, front: 60 }, { left: 220, right: 280, back: 20, front: 70 }]
  for (let x = 100; x < 400; x += 0.5) {
    const joint = jointAt(x, holes)
    for (const edge of [200, 220, 280, 300]) assert.ok(Math.abs(joint - edge) >= 40, `${String(x)}: ${String(joint)}`)
  }
  assert.equal(jointAt(900, holes), 900)
})

void test('a hole across the complete board shows cut wood, and not the dirt of a groove', () => {
  const floor = new SolidBuilder()
  layBoard(floor, board, [{ left: 200, right: 300, back: -10, front: 100 }], look)
  const geometry = floor.build()
  const [position, tint] = [geometry.getAttribute('position'), geometry.getAttribute('tint')]
  const top = Math.max(...Array.from({ length: position.count }, (_, index) => tint.getX(index)))
  const deep = Array.from({ length: position.count }, (_, index) => index).filter((index) => [200, 300].includes(position.getX(index)) && position.getY(index) === -18)
  // The two cut ends have seven low points each, which bend the rings. The grooves at the back and at the front end there with their own dark points.
  assert.equal(deep.filter((index) => tint.getX(index) / top > 0.12).length, 14)
})

void test('no triangle of a knot is a line', () => {
  let knots = 0
  for (let seed = 0; seed < 30; seed++) {
    const floor = new SolidBuilder()
    layBoard(floor, { left: 0, right: 1080, back: 0, front: 90 }, [], { ...look, seed })
    const geometry = floor.build()
    const [position, index] = [geometry.getAttribute('position'), geometry.getIndex()]
    if (!index) throw new Error('The floor has no triangles.')
    if (index.count > 600) knots++
    for (let at = 0; at < index.count; at += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => new Vector3().fromBufferAttribute(position, index.getX(at + corner))) as [Vector3, Vector3, Vector3]
      assert.ok(b.sub(a).cross(c.sub(a)).length() > 1e-5, `seed ${String(seed)}, triangle ${String(at / 3)}`)
    }
  }
  assert.ok(knots > 3)
})
