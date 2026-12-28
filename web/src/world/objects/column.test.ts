import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { parseDesign } from '../../design/validate.ts'
import { createRoom } from '../room.ts'
import { COLUMN_MM, withWays } from '../ways.ts'
import { BASE, buildHalfColumn, COLUMN_DEPTH, shaftOutline } from './column.ts'
import { WALL_Z } from './parts.ts'
import { BOOK_WHEEL } from './wheelPlan.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../../design/warm-study.design.json', import.meta.url), 'utf8')))
const room = withWays(createRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens, BOOK_WHEEL), { left: 'a', right: 'b' })

for (const side of ['left', 'right'] as const) {
  const geometry = buildHalfColumn(room, side)
  const [position, normal, index] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getIndex()]
  assert.ok(index)

  void test(`each face of the column looks out of the wood: ${side}`, () => {
    for (let first = 0; first < index.count; first += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => new Vector3().fromBufferAttribute(position, index.getX(first + corner))) as [Vector3, Vector3, Vector3]
      const face = b.clone().sub(a).cross(c.clone().sub(a))
      if (face.length() < 1e-4) continue
      for (const corner of [0, 1, 2]) assert.ok(new Vector3().fromBufferAttribute(normal, index.getX(first + corner)).dot(face) > 0)
    }
  })

  void test(`the column stays in its own half: ${side}`, () => {
    for (let point = 0; point < position.count; point++) {
      const out = (position.getX(point) - room.ends[side]) * (side === 'right' ? -1 : 1)
      assert.ok(out > 0.3 && out <= COLUMN_MM / 2 + 9.5, String(out))
      if (position.getY(point) > room.floor + 110) assert.ok(position.getZ(point) <= WALL_Z + COLUMN_DEPTH + 0.01, 'The signs hang in front of the shaft.')
    }
  })
}

void test('the hollows of the column are round', () => {
  const { points } = shaftOutline()
  const turns = points.slice(2).map(([x, z], at) => {
    const [[x0, z0], [x1, z1]] = [points[at] ?? [0, 0], points[at + 1] ?? [0, 0]]
    return Math.abs(Math.atan2((x1 - x0) * (z - z1) - (z1 - z0) * (x - x1), (x1 - x0) * (x - x1) + (z1 - z0) * (z - z1)))
  })
  // Only the two edges of a hollow are sharp.
  assert.ok(turns.filter((turn) => turn > 0.62).length <= 7 + 18 + 2, String(turns.filter((turn) => turn > 0.62).length))
  assert.ok(BASE.every(([out]) => out < 9.5))
})
