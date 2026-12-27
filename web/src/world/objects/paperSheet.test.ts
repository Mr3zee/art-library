import assert from 'node:assert/strict'
import test from 'node:test'
import type { BufferGeometry } from 'three'
import { buildSheet, createPaper, PAPER_MM, SheetCrop } from './paperSheet.ts'

const valuesOf = (geometry: BufferGeometry, name: string, axis: 'getX' | 'getY' | 'getZ') => {
  const attribute = geometry.getAttribute(name)
  return Array.from({ length: attribute.count }, (_, index) => attribute[axis](index))
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-4

void test('A sheet has its real size, and its front is at a depth of 0', () => {
  const sheet = buildSheet({ width: 90, height: 60, thickness: PAPER_MM.card })
  sheet.computeBoundingBox()
  const { min, max } = sheet.boundingBox ?? assert.fail()
  assert.ok(near(min.x, 0) && near(max.x, 90) && near(min.y, 0) && near(max.y, 60))
  assert.ok(near(max.z, 0) && near(min.z, -PAPER_MM.card))
})

void test('A card is thicker than a slip', () => { assert.ok(PAPER_MM.card > PAPER_MM.slip) })

void test('The cut edge is brighter at the top than at the bottom, so a sheet is not one flat color', () => {
  const sheet = buildSheet({ width: 90, height: 60 })
  const [tints, ys] = [valuesOf(sheet, 'tint', 'getX'), valuesOf(sheet, 'position', 'getY')]
  const at = (y: number) => tints.filter((_, index) => near(ys[index] ?? -1, y))
  assert.ok(Math.max(...at(60)) > 1)
  assert.ok(Math.min(...at(0)) < 0.8)
})

void test('Each triangle of a sheet looks to the side of its normal', () => {
  const sheet = buildSheet({ width: 40, height: 30, thickness: 0.5, corner: 2 })
  const [position, normal, index] = [sheet.getAttribute('position'), sheet.getAttribute('normal'), sheet.getIndex() ?? assert.fail()]
  for (let at = 0; at < index.count; at += 3) {
    const [a, b, c] = [index.getX(at), index.getX(at + 1), index.getX(at + 2)]
    const side = (to: number) => [position.getX(to) - position.getX(a), position.getY(to) - position.getY(a), position.getZ(to) - position.getZ(a)] as const
    const [[ax, ay, az], [bx, by, bz]] = [side(b), side(c)]
    const cross = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx] as const
    if (Math.hypot(...cross) < 1e-6) continue
    assert.ok(cross[0] * normal.getX(a) + cross[1] * normal.getY(a) + cross[2] * normal.getZ(a) > -1e-6, `triangle ${String(at / 3)}`)
  }
})

void test('Only the front of a sheet shows its words', () => {
  const sheet = createPaper(40, 30, [0.2, 0.3, 0.5, 0.4], { thickness: 0.5 })
  const [normals, wide] = [valuesOf(sheet, 'normal', 'getZ'), valuesOf(sheet, 'pictureRect', 'getZ')]
  assert.ok(normals.every((z, index) => z > -0.5 || wide[index] === 0))
  assert.ok(wide.some((width) => near(width, 0.5)))
})

void test('A sheet in a pocket shows only its upper part, and its fibers stay in their places', () => {
  const sheet = buildSheet({ width: 40, height: 30 })
  const before = valuesOf(sheet, 'uv', 'getY')
  const crop = new SheetCrop(sheet)
  crop.show(12, 30)
  assert.ok(near(Math.min(...valuesOf(sheet, 'position', 'getY')), 12))
  const ys = valuesOf(sheet, 'position', 'getY')
  const uvs = valuesOf(sheet, 'uv', 'getY')
  const step = (uvs[ys.indexOf(Math.max(...ys))] ?? 0) - (uvs[ys.findIndex((y) => near(y, 12))] ?? 0)
  assert.ok(near(step, 18 / 325), String(step))
  crop.show(0, 30)
  assert.ok(valuesOf(sheet, 'uv', 'getY').every((value, index) => near(value, before[index] ?? -1)))
})
