import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferAttribute } from 'three'
import { createFrontWall, createOpenCase, createTravelCase } from './travelCaseGeometry.ts'

/** The sizes of cases with 1, 5, and 20 cans. */
const SIZES = [[31, 200, 186], [109, 200, 186], [400, 200, 186]] as const

for (const size of SIZES) {
  const isWide = size[0] > 160
  for (const [name, geometry, triangles] of [['a case', createTravelCase(isWide), isWide ? 136 : 126], ['an open case', createOpenCase(), 120], ['a front wall', createFrontWall(isWide), isWide ? 116 : 106]] as const) {
    const [anchor, position, normal] = (['anchor', 'position', 'normal'] as const).map((name) => geometry.getAttribute(name)) as [BufferAttribute, BufferAttribute, BufferAttribute]
    const index = geometry.getIndex()
    assert.ok(index)
    const at = (point: number) => new Vector3(anchor.getX(point) * size[0] + position.getX(point), anchor.getY(point) * size[1] + position.getY(point), -anchor.getZ(point) * size[2] + position.getZ(point))

    void test(`nothing stands out of ${name} of ${String(size[0])} mm`, () => {
      for (let point = 0; point < position.count; point++) {
        const { x, y, z } = at(point)
        assert.ok(x > -1e-4 && x < size[0] + 1e-4 && y > -1e-4 && y < size[1] + 1e-4 && z < 1e-4 && z > -size[2] - 1e-4, `${String(point)}: ${String(x)}, ${String(y)}, ${String(z)}`)
      }
    })

    void test(`each face of ${name} of ${String(size[0])} mm looks to the side of its light`, () => {
      assert.equal(index.count / 3, triangles)
      for (let each = 0; each < index.count; each += 3) {
        const corners: number[] = [0, 1, 2].map((corner) => index.getX(each + corner))
        const [a, b, c] = corners.map(at) as [Vector3, Vector3, Vector3]
        const light: Vector3 = corners.reduce((sum, point) => sum.add(new Vector3(normal.getX(point), normal.getY(point), normal.getZ(point))), new Vector3())
        const cross = b.clone().sub(a).cross(c.clone().sub(a))
        assert.ok(cross.length() > 0.001 && cross.dot(light) > 0, `triangle ${String(each / 3)}`)
      }
    })
  }
}
