import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3, type BufferAttribute } from 'three'
import { wholeWidth } from './seriesPlan.ts'
import { CORNER_MM, frontTrait, LEATHER, PANEL, panelSize, PICTURE, pictureOf, PLATE_ROUND_MM } from './travelCaseForm.ts'
import { CASE_ORDER, createFrontWall, createOpenCase, createTravelCase } from './travelCaseGeometry.ts'
import { CASE_PART } from './travelCaseShader.ts'

/** The sizes of cases with 1, 5, and 20 cans. */
const SIZES = [[31, 200, 186], [109, 200, 186], [400, 200, 186]] as const

for (const size of SIZES) {
  for (const [name, geometry, triangles] of [['a case', createTravelCase(), 484 + 72], ['an open case', createOpenCase(), 408], ['a front wall', createFrontWall(), 248]] as const) {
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

void test('the plates of a case have no metal and no paint outside of their round corner', () => {
  for (const geometry of [createTravelCase(), createOpenCase(), createFrontWall()]) {
    const [anchor, position, part] = (['anchor', 'position', 'part'] as const).map((each) => geometry.getAttribute(each)) as [BufferAttribute, BufferAttribute, BufferAttribute]
    let seen = 0
    for (let point = 0; point < position.count; point++) {
      const value = part.getX(point)
      if (value < CASE_PART.corner || value >= CASE_PART.strap) continue
      seen++
      const [x, y, z] = [position.getX(point), position.getY(point), position.getZ(point)].map(Math.abs) as [number, number, number]
      assert.ok(anchor.getX(point) % 1 === 0)
      // Two of the three distances are on the plate, and the third one is the depth of its rim.
      const [, middle, most] = [x, y, z].sort((one, other) => one - other) as [number, number, number]
      const straight = CORNER_MM - PLATE_ROUND_MM
      assert.ok(Math.hypot(Math.max(0, middle - straight), Math.max(0, most - straight)) < PLATE_ROUND_MM + 0.001, `${String(x)}, ${String(y)}, ${String(z)}`)
    }
    assert.ok(seen > 0)
  }
})

void test('the reader sees the round plates of a case, and its shadow has the plain ones', () => {
  const geometry = createTravelCase()
  const part = geometry.getAttribute('part')
  const index = geometry.getIndex()
  assert.ok(index)
  const isPlate = Array.from({ length: index.count }, (_, corner) => part.getX(index.getX(corner))).map((value) => value >= CASE_PART.corner && value < CASE_PART.strap)
  const { cast, seen } = CASE_ORDER
  assert.equal(isPlate.indexOf(false), cast)
  assert.equal(isPlate.lastIndexOf(false), seen - 1)
  // Eight plates with three sides, and each side has three triangles.
  assert.equal(index.count - seen, 8 * 3 * 3 * 3)
})

/** The strap goes around the leather. A plate from one side to the other would go through the cans or the tray. */
for (const [name, geometry] of [['an open case', createOpenCase()], ['a front wall', createFrontWall()]] as const) {
  void test(`the strap of ${name} stays outside of its leather`, () => {
    const [anchor, position, part] = (['anchor', 'position', 'part'] as const).map((each) => geometry.getAttribute(each)) as [BufferAttribute, BufferAttribute, BufferAttribute]
    const index = geometry.getIndex()
    assert.ok(index)
    const [width, , depth] = SIZES[1]
    /** How far a point is below the surface of the leather. */
    const below = (x: number, back: number) => Math.min(x - LEATHER.side, width - LEATHER.side - x, back - LEATHER.front, depth - LEATHER.end - back)
    let seen = 0
    for (let each = 0; each < index.count; each += 3) {
      const corners: number[] = [0, 1, 2].map((corner) => index.getX(each + corner))
      if (!corners.every((point) => part.getX(point) === CASE_PART.strap)) continue
      seen++
      const middle = (of: (point: number) => number) => corners.reduce((sum, point) => sum + of(point) / 3, 0)
      const deep = below(middle((point) => anchor.getX(point) * width + position.getX(point)), middle((point) => anchor.getZ(point) * depth - position.getZ(point)))
      // The edges of the leather are round, so the corner of its box is empty, and the cut edge of the cloth goes 0.1 mm into the leather.
      assert.ok(deep < LEATHER.round * (1 - Math.SQRT1_2) + 0.1, `triangle ${String(each / 3)} is ${String(deep)} mm in the leather`)
    }
    assert.ok(seen > 0)
  })
}

void test('the front of a folded case shows the complete poster, and only a case that folds does', () => {
  const folded = panelSize(wholeWidth(5)).width
  for (const cans of [6, 13, 40]) {
    const { top, width, height } = pictureOf(folded, cans)
    assert.equal(width / height, 2 / 3)
    assert.ok(top > PANEL.frame && width < folded - 2 * PANEL.frame)
    assert.ok(frontTrait(cans) >= 2)
  }
  assert.equal(pictureOf(folded, 5).height, PICTURE.middle.height)
  assert.ok(frontTrait(5) < 2)
  // The smallest case that folds has its usual front while it is wide.
  assert.ok(panelSize(wholeWidth(6)).width > PICTURE.folded.below && folded < PICTURE.folded.below)
  assert.equal(frontTrait(4, 24), 2)
})
