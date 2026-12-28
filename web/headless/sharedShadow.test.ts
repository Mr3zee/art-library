import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Mesh as MeshOf, Object3D } from 'three'
import { createRenderer } from './fakeBrowser.ts'

const { Mesh } = await import('three')
const { Engine } = await import('../src/world/Engine.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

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
