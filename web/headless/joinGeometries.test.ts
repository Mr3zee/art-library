import './fakeBrowser.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BufferAttribute, CylinderGeometry, PlaneGeometry, Shape, type BufferGeometry } from 'three'

const { cutPaper } = await import('../src/world/friends/TornCard3D.ts')
const { SteelBuilder, facingReader, outlineOf } = await import('../src/world/rooms/games/SteelBuilder.ts')
const { roundedSheet } = await import('../src/world/objects/DeskCards.ts')
const { SolidBuilder } = await import('../src/world/objects/SolidBuilder.ts')
const { buildFeatherHead } = await import('../src/world/objects/featherHead.ts')
const { feltCap } = await import('../src/world/objects/feltCap.ts')
const { joinGeometries } = await import('../src/world/objects/joinGeometries.ts')
const { createPaper } = await import('../src/world/objects/paperSheet.ts')
const { extrude, slab, tube } = await import('../src/world/objects/shapes.ts')
const { createTagCard } = await import('../src/world/objects/tagCard.ts')
const { rounded, turned } = await import('../src/world/objects/turned.ts')

const block = () => {
  const solid = new SolidBuilder()
  solid.block({ x: 0, y: 0, z: 0, width: 10, height: 10, depth: 2, bevel: 0.5, grain: 'x', seed: 1 })
  return solid.build()
}
const square = () => new Shape().moveTo(0, 0).lineTo(10, 0).lineTo(10, 10).closePath()

/** One output of each shared builder. */
const BUILDERS: Readonly<Record<string, () => BufferGeometry>> = {
  SolidBuilder: block,
  SteelBuilder: () => new SteelBuilder().sheet(facingReader(0, 0, 0), [outlineOf({ left: 0, right: 10, bottom: 0, top: 10 }, { radius: 0.6, corner: 1, depth: 2, light: [0.7, 0.2] })]).build(),
  turned: () => turned([[0, 0], [8, 0], [8, 6], [0, 7]]),
  rounded: () => rounded(new CylinderGeometry(5, 5, 4, 24)),
  slab: () => slab({ width: 20, height: 10, depth: 3 }),
  extrude: () => extrude(square(), 3, 0.5),
  tube: () => tube([[0, 0, 0], [5, 5, 0], [10, 0, 0]], 1),
  feltCap: () => feltCap(20),
  buildFeatherHead: () => buildFeatherHead(80, true),
  createPaper: () => createPaper(20, 10, [0, 0, 1, 1]),
  createTagCard: () => createTagCard(20, 10, [0, 0, 1, 1], { below: 2, radius: 0.8 }),
  roundedSheet: () => roundedSheet({ width: 20, height: 10, thickness: 0.4, corner: 1 }),
  cutPaper: () => cutPaper([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], 20, 10, 0.9),
}

const cornersOf = (geometry: BufferGeometry) => geometry.index?.count ?? geometry.getAttribute('position').count

for (const [name, build] of Object.entries(BUILDERS)) {
  void test(`a piece of "${name}" and a plain plane make one geometry, in both orders`, () => {
    const [piece, plane] = [build(), new PlaneGeometry(3, 3)]
    const [own, points] = [piece.getAttribute('position').count, plane.getAttribute('position').count]
    for (const parts of [[piece, plane], [plane, piece]]) {
      const joined = joinGeometries(parts)
      assert.equal(joined.getAttribute('position').count, own + points)
      assert.equal(cornersOf(joined), cornersOf(piece) + cornersOf(plane))
      for (const attribute of Object.keys(piece.attributes)) assert.equal(joined.getAttribute(attribute).count, own + points, attribute)
    }
    assert.deepEqual(Object.keys(plane.attributes).toSorted(), ['normal', 'position', 'uv'], 'The parts stay as they are.')
  })
}

void test('a plain plane has the full brightness beside a dark piece', () => {
  const joined = joinGeometries([turned([[0, 0], [8, 0], [8, 2], [5, 2.4], [5, 4], [8, 4.4], [8, 7], [0, 7]]), new PlaneGeometry(3, 3)])
  assert.deepEqual(Array.from(joined.getAttribute('shade').array.slice(-4)), [1, 1, 1, 1])
})

void test('an attribute without a neutral value gives an error with its name', () => {
  const plane = new PlaneGeometry(3, 3)
  plane.setAttribute('anchor', new BufferAttribute(new Float32Array(16), 4))
  assert.throws(() => joinGeometries([plane, new PlaneGeometry(3, 3)]), /"anchor"/)
})
