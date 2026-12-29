import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Matrix4, SphereGeometry, Vector3, type BufferGeometry } from 'three'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { aroundFoot } from './bookFoot.ts'
import { gutterAt, printStart, ribbonTraits } from './bookForm.ts'
import { createBlock, createCase, createFootRibbon, createOpenBlock, createOpenRibbon, createPages, TRIANGLES } from './bookGeometry.ts'
import { BOARD_MM, boardOf, OVERHANG_MM, PART, SHOULDER_MM } from './caseGeometry.ts'
import { createSheet } from './sheetGeometry.ts'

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
  for (const pages of [createPages(), createBlock(), createOpenBlock(130)]) assert.equal(wrongShare(pages, pointsOf(pages)), 0)
  // The shader bends the free part, so here only its first form counts.
  for (const [name, ribbon] of Object.entries({ foot: createFootRibbon(), open: createOpenRibbon(5, 9) })) {
    assert.equal(wrongShare(ribbon, pointsOf(ribbon)), 0, name)
  }
})

void test('the numbers of triangles are the ones of the parts of a book', () => {
  const geometries = {
    CLOTH: createCase('CLOTH', 'whole'), PAPER: createCase('PAPER', 'whole'), LEATHER: createCase('LEATHER', 'whole'),
    block: createBlock(), footRibbon: createFootRibbon(),
  }
  const counts = Object.fromEntries(Object.entries(geometries).map(([name, geometry]) => [name, (geometry.getIndex()?.count ?? 0) / 3]))
  assert.deepEqual(counts, TRIANGLES)
})

void test('the boards of a bound book are wider than its spine, and the joint between them is not deeper than a board', () => {
  for (const binding of ['CLOTH', 'LEATHER'] as const) {
    const geometry = createCase(binding, 'whole')
    const [point, part] = [pointsOf(geometry), geometry.getAttribute('part')]
    const middle = Array.from({ length: part.count }, (_, index) => ({ kind: part.getX(index), x: point(index).x, y: point(index).y })).filter(({ y }) => y > 2 && y < 3)
    assert.ok(SHOULDER_MM[binding] > 0.5, binding)
    const right = (kind: number) => Math.max(...middle.filter((each) => each.kind === kind).map(({ x }) => x))
    assert.ok(Math.abs(right(PART.spine) - (size[0] - SHOULDER_MM[binding])) < 0.01, binding)
    assert.equal(right(PART.front), size[0], binding)
    const joint = Math.min(...middle.filter(({ kind }) => kind === PART.front).map(({ x }) => x))
    assert.ok(joint > size[0] - BOARD_MM[binding] && joint < size[0] - SHOULDER_MM[binding] - 0.5, binding)
  }
})

void test('the pages of each book are thicker than its two boards', () => {
  for (const binding of ['CLOTH', 'LEATHER'] as const) {
    for (let thickness = 4; thickness < 80; thickness++) {
      const boards = 2 * boardOf(binding, thickness)
      assert.ok(thickness - boards > 2 * boards, `${binding}, ${String(thickness)} mm`)
    }
    assert.equal(boardOf(binding, 40), BOARD_MM[binding])
  }
})

void test('the cloth goes from the spine to both boards in one piece', () => {
  for (const binding of ['CLOTH', 'PAPER', 'LEATHER'] as const) {
    const part = createCase(binding, 'whole').getAttribute('part')
    const arcs = (kind: number) => new Set(Array.from({ length: part.count }, (_, index) => index).filter((index) => part.getX(index) === kind).map((index) => part.getZ(index)))
    const spine = arcs(PART.spine)
    assert.deepEqual([...arcs(PART.front)], [Math.max(...spine)], `${binding}: the front starts at the end of the spine`)
    assert.deepEqual([...arcs(PART.back)], [Math.min(...spine)], `${binding}: the back starts at the other end`)
  }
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

/** The points of a ribbon from the pages to its cut end, on the left edge. `up` is over the end of the book, and `out` over its surface. */
function pathOf(ribbon: BufferGeometry) {
  const [offset, part] = [ribbon.getAttribute('position'), ribbon.getAttribute('part')]
  return Array.from({ length: offset.count / 2 }, (_, index) => ({ up: offset.getY(index * 2), out: offset.getZ(index * 2), free: part.getZ(index * 2) }))
}

void test('the ribbon of a shut book comes out at the foot, under the end of the spine, and nothing of it is at the head', () => {
  const path = pathOf(createFootRibbon())
  const [first] = path
  assert.ok(first.up > 4 && first.out < -8, 'it starts between the pages')
  const around = path.filter(({ free }) => free === 0)
  assert.ok(around.every(({ up }, index) => index === 0 || up <= (around[index - 1]?.up ?? 0)), 'it goes only down')
  const last = around.at(-1)
  assert.ok(last && last.up > 0 && last.up < 0.5 && last.out <= 0, 'it lies between the foot of the book and the board')
  const ribbon = createFootRibbon().getAttribute('anchor')
  assert.ok(Array.from({ length: ribbon.count }, (_, index) => ribbon.getY(index)).every((share) => share === 0), 'it is fixed at the foot and not at the head')
})

void test('the ribbon of the open book is fixed at the spine, and no part of it stands over the head of the pages', () => {
  for (const toSpine of [3.8, 9, 15]) {
    const ribbon = createOpenRibbon(5, toSpine)
    const [position, part] = [ribbon.getAttribute('position'), ribbon.getAttribute('part')]
    assert.ok((position.getX(0) + position.getX(1)) / 2 <= -toSpine + 0.01, 'it begins at the spine')
    assert.ok(position.getZ(0) < -1, 'its fixed end is behind the page')
    const points = Array.from({ length: position.count }, (_, index) => index)
    assert.ok(points.every((index) => position.getY(index) < 2.5), 'the boards are higher')
    // The bend goes on into the straight part without a step.
    const first = points.find((index) => part.getZ(index) > 0) ?? 0
    assert.deepEqual([position.getX(first - 2), position.getY(first - 2)], [0, -7])
  }
})

void test('the numbers of a ribbon keep the place of the board in a 32-bit float', () => {
  for (const above of [0, 0.5, 123.25, 400]) {
    for (const front of [-120, 0, 37.5, 400]) {
      const numbers = ribbonTraits(0.4321, 0.2, 11, { above, front })
      const [first, third] = [Math.fround(numbers[0]), Math.fround(numbers[2])]
      assert.equal((third % 4096) / 8, above)
      assert.equal(Math.floor(third / 4096) / 4 - 256, front)
      assert.equal(Math.floor(first) / 4 - 16, 11)
      assert.ok(Math.abs((first % 1) - 0.4321) < 1e-4)
    }
  }
})

void test('the ribbon goes around the corner from the spine to the joint of the front, without a jump and never through the book', () => {
  for (const [thickness, wide, place, curve] of [[60, 5, 22, 0.19], [60, 5, 22, 0], [24, 5, 7, 0.15], [8, 4, 2, 0.15]] as const) {
    const steps = 200
    const back = curve * thickness
    const form = { thickness, wide, place, out: 0, back }
    // The front of the spine at a place, see `createCase`.
    const radius = back > 0 ? (thickness ** 2 / 4 + back ** 2) / (2 * back) : Infinity
    const spineAt = (x: number) => (back > 0 ? Math.sqrt(radius ** 2 - (x - thickness / 2) ** 2) - radius : 0)
    let before = aroundFoot(form, 0)
    assert.deepEqual([before.x, before.z, before.angle].map((value) => Math.round(value * 1000) / 1000 + 0), [place, 0, 0])
    for (let step = 1; step <= steps; step++) {
      const now = aroundFoot(form, step / steps)
      const [end, endBefore] = [now, before].map(({ x, z, angle }) => ({ x: x + Math.cos(angle) * wide, z: z - Math.sin(angle) * wide }))
      // Both edges of the ribbon are in front of the spine or beside the front.
      for (const { x, z } of [now, end]) assert.ok(x >= thickness - 1e-6 || z >= spineAt(x) - 1e-6, `${String(thickness)} mm, step ${String(step)}: ${x.toFixed(2)} ${z.toFixed(2)}`)
      for (const [one, other] of [[now, before], [end, endBefore]] as const) assert.ok(Math.hypot(one.x - other.x, one.z - other.z) < 1, `${String(thickness)} mm, step ${String(step)}`)
      assert.ok(now.angle >= before.angle)
      // The end in the pages doesn't come out of the back cover of a thin book.
      assert.ok(now.x - Math.sin(now.angle) * 10 * now.deep > 0)
      before = now
    }
    assert.ok(Math.abs(before.x - thickness) < 1e-6 && Math.abs(before.angle - Math.PI / 2) < 1e-6)
    // On the front, it is on the board and beside the print.
    assert.ok(before.z < -back && before.z - wide > -printStart(back) + 1)
  }
})

void test('the open page goes down into the fold with its block, and it is flat where the words are', () => {
  const sheet = { left: 0, top: 0, width: 130, height: 200 }
  const [page, cover] = [createSheet(sheet, 'left', true), createSheet(sheet, 'left')]
  const [position, block] = [page.getAttribute('position'), createOpenBlock(130)]
  const heights = Array.from({ length: position.count }, (_, index) => [position.getX(index), position.getZ(index)] as const)
  assert.ok(heights.every(([x, z]) => Math.abs(z + gutterAt(x)) < 1e-4))
  assert.ok(gutterAt(0) > 2 && gutterAt(25) < 0.1)
  assert.ok(Array.from({ length: position.count }, (_, index) => cover.getAttribute('position').getZ(index)).every((z) => z === 0), 'the paper on the cover')
  const drops = new Set(Array.from({ length: block.getAttribute('position').count }, (_, index) => -block.getAttribute('position').getX(index)).filter((drop) => drop !== 0).map((drop) => drop.toFixed(3)))
  for (const [x] of heights) assert.ok(drops.has(gutterAt(x).toFixed(3)), `the block is at the page, ${x.toFixed(1)} mm from the fold`)
})
