import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Mesh as MeshOf, Object3D } from 'three'
import { createRenderer } from './fakeBrowser.ts'

const { Mesh } = await import('three')
const { Engine } = await import('../src/world/Engine.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')
const { paintNamed } = await import('../src/world/materials/paintNamed.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }

for (const { id, load } of ROOMS) {
  const { room: description } = await load()
  // While the lamp changes, two lights draw each shadow again. Seven drawings of a projector were fourteen of the budget of a frame.
  void test(`all parts of one standing thing in the room "${id}" throw one shadow`, () => {
    const engine = new Engine(createRenderer() as never, description, SHAPE, false)
    engine.setRow([id, 'b'])
    const { standing } = engine as unknown as { standing: { group: Object3D } }
    const drawings = new Map<string, number>()
    for (const object of standing.group.children) {
      // A mesh of several things has a shadow of its own.
      if (!(object instanceof Mesh) || !object.name || (object as MeshOf).geometry.userData['pieces']) continue
      drawings.set(object.name, (drawings.get(object.name) ?? 0) + Number(object.castShadow))
    }
    assert.ok([...drawings.values()].includes(1), 'no thing has a shadow')
    assert.deepEqual([...drawings].filter(([, count]) => count > 1), [])
  })
}

void test('the film and the glass of the projector are in its shadow with each of their points', async () => {
  const films = ROOMS.find(({ id }) => id === 'FILM' || id === 'films')
  assert.ok(films)
  const { room: description } = await films.load()
  const engine = new Engine(createRenderer() as never, description, SHAPE, false)
  engine.setRow([films.id, 'b'])
  const { standing } = engine as unknown as { standing: { group: Object3D } }
  const parts = standing.group.children.filter((object): object is MeshOf => object instanceof Mesh && object.name === 'projector' && !(object as MeshOf).geometry.userData['pieces'])
  const [caster] = parts.filter(({ castShadow }) => castShadow)
  assert.ok(caster)
  // The film is near to the front plate. In a coarser form, its holes went away, and its thin shadow changed by a fifth of the light.
  const key = (geometry: MeshOf['geometry'], index: number) => ['X', 'Y', 'Z'].map((axis) => geometry.getAttribute('position')[`get${axis as 'X'}`](index).toFixed(2)).join()
  const thrown = new Set<string>()
  const { index, drawRange } = caster.geometry
  for (let corner = drawRange.count; index && corner < index.count; corner++) thrown.add(key(caster.geometry, index.getX(corner)))
  for (const name of ['stock', 'glass']) {
    // The rolls of film on the reels have the same paint and a plain shadow. The film between them has the exact one.
    const missing = parts.filter(({ material }) => material === paintNamed(engine.materials, name))
      .map(({ geometry }) => Array.from({ length: geometry.getAttribute('position').count }, (_, point) => key(geometry, point)).filter((point) => !thrown.has(point)).length)
    assert.ok(missing.includes(0), `${name}: ${missing.join(' and ')} points aren't in the shadow`)
  }
})
