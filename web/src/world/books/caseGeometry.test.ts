import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Matrix4, SphereGeometry, Vector3, type BufferGeometry } from 'three'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { createCase, createPages, OVERHANG_MM, PART } from './caseGeometry.ts'

/**
 * Each face must look to the side of its normals. Otherwise its light is wrong. Returns the part of the surface with
 * wrong faces. The sharp corners of a thin board have a few that are too small to see.
 */
function wrongShare(geometry: BufferGeometry, point: (index: number) => Vector3, skip: (at: Vector3) => boolean = () => false): number {
  const normal = geometry.getAttribute('normal')
  const order = geometry.getIndex()
  assert.ok(order)
  let wrong = 0
  let all = 0
  for (let index = 0; index < order.count; index += 3) {
    const [a, b, c] = [0, 1, 2].map((step) => order.getX(index + step)) as [number, number, number]
    if ([a, b, c].some((corner) => skip(point(corner)))) continue
    const face = point(b).sub(point(a)).cross(point(c).sub(point(a)))
    const mean = new Vector3()
    for (const corner of [a, b, c]) mean.add(new Vector3().fromBufferAttribute(normal, corner))
    all += face.length()
    if (face.dot(mean) < 0) wrong += face.length()
  }
  return wrong / all
}

const size = [24, 210, 140] as const

function pointsOf(geometry: BufferGeometry) {
  const anchor = geometry.getAttribute('anchor')
  const offset = geometry.getAttribute('position')
  return (index: number) =>
    new Vector3(
      anchor.getX(index) * size[0] + offset.getX(index),
      anchor.getY(index) * size[1] + offset.getY(index),
      -anchor.getZ(index) * size[2] - anchor.getW(index) * size[0] + offset.getZ(index),
    )
}

void test('the faces of a book look to the outside', () => {
  for (const binding of ['CLOTH', 'PAPER', 'LEATHER'] as const) {
    for (const parts of ['whole', 'without-front', 'front'] as const) {
      const geometry = createCase(binding, parts)
      // The inner side of the thin boards folds over itself at the corners. The pages hide it.
      const rim = OVERHANG_MM[binding] + 1
      const isInner = ({ y }: Vector3) => Math.abs(y - rim) < 0.01 || Math.abs(size[1] - rim - y) < 0.01
      assert.ok(wrongShare(geometry, pointsOf(geometry), isInner) < 0.001, `${binding} ${parts}`)
    }
  }
  const pages = createPages()
  assert.equal(wrongShare(pages, pointsOf(pages)), 0)
})

void test('a book is not larger than its size, except for the raised bands', () => {
  for (const binding of ['CLOTH', 'PAPER', 'LEATHER'] as const) {
    const geometry = createCase(binding, 'whole')
    const point = pointsOf(geometry)
    for (let index = 0; index < geometry.getAttribute('position').count; index++) {
      const { x, y, z } = point(index)
      assert.ok(x >= -1.8 && x <= size[0] + 1.8 && y >= -0.01 && y <= size[1] + 0.01 && z <= 1.8 && z >= -size[2] - 0.01, binding)
    }
  }
})

void test('the faces of a block look to the outside', () => {
  const builder = new SolidBuilder()
  builder.block({ x: 0, y: 0, z: 0, width: 100, height: 20, depth: 50, bevel: 1, grain: 'x', seed: 1 })
  builder.add(new SphereGeometry(5), new Matrix4())
  const geometry = builder.build()
  const position = geometry.getAttribute('position')
  assert.equal(wrongShare(geometry, (index) => new Vector3().fromBufferAttribute(position, index)), 0)
  // Six faces, twelve edges, and eight corners.
  const block = new SolidBuilder()
  block.block({ x: 0, y: 0, z: 0, width: 9, height: 9, depth: 9, bevel: 1, grain: 'y', seed: 1 })
  assert.equal((block.build().getIndex()?.count ?? 0) / 3, 44)
})

void test('the spine is the first part of a book, because it covers the other ones on a shelf', () => {
  for (const binding of ['CLOTH', 'PAPER', 'LEATHER'] as const) {
    const geometry = createCase(binding, 'whole')
    const [{ index }, part] = [geometry, geometry.getAttribute('part')]
    const isSpine = Array.from({ length: (index?.count ?? 0) / 3 }, (_, triangle) => [0, 1, 2].every((corner) => part.getX(index?.getX(triangle * 3 + corner) ?? 0) === PART.spine))
    const spines = isSpine.filter(Boolean).length
    assert.ok(spines > 0 && spines < isSpine.length)
    assert.equal(isSpine.lastIndexOf(true), spines - 1, binding)
  }
})
