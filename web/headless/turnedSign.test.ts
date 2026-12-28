import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Mesh as MeshType, Object3D } from 'three'
import type { Side } from '../src/world/ways.ts'
import { createRenderer } from './fakeBrowser.ts'

const { Mesh, Raycaster, Vector3 } = await import('three')
const { Engine } = await import('../src/world/Engine.ts')
const { tokens } = await import('../src/design/design.ts')
const { frameRoom } = await import('../src/world/framing.ts')
const { LENS } = await import('../src/world/room.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
const WINDOWS = [[390, 844], [600, 900], [834, 1112], [1000, 600], [1150, 650], [1440, 900], [1920, 1080], [2560, 1100]] as const
/** The paper with the reason, see `print` of the way signs. It is a little smaller than the sign. */
const WORDS = { width: 94, height: 26 }
interface Turning { side: Side; board: Object3D; near: { jump: (value: number) => void } }

const rooms = await Promise.all(ROOMS.map(async ({ id, load }) => ({ id, description: (await load()).room })))

// No name of a thing is in this test, so it also holds for furniture that comes later or gets another place.
for (const { id, description } of rooms) {
  void test(`nothing in the room "${id}" hides the words of a turned way sign, in each window`, () => {
    const engine = new Engine(createRenderer() as never, description, SHAPE, false)
    engine.setRow(['a', id, 'b'])
    const { room, objects, standing: { group } } = engine as unknown as { room: typeof engine.room; objects: { waySign: { group: Object3D; signs: Turning[]; step: (seconds: number) => boolean } }; standing: { group: Object3D } }
    const { waySign } = objects
    for (const { near } of waySign.signs) near.jump(1)
    waySign.step(0)
    group.updateMatrixWorld(true)
    const own = new Set<Object3D>()
    waySign.group.traverse((part) => own.add(part))
    const solids: MeshType[] = []
    group.traverseVisible((part) => { if (part instanceof Mesh && !own.has(part) && (part.castShadow || part.userData['isSolid'] === true)) solids.push(part as MeshType) })
    assert.ok(solids.length > 10, 'The room has no things.')
    assert.deepEqual(waySign.signs.map(({ side }) => side), ['left', 'right'])
    const hidden = new Set<string>()
    for (const { side, board } of waySign.signs) {
      for (const [width, height] of WINDOWS) {
        const { scale, stops, y } = frameRoom(width, height, room, tokens)
        const distance = height / scale / 2 / LENS
        const eye = new Vector3(stops.at(side === 'left' ? 0 : -1) ?? 0, y, distance)
        for (let column = 0; column <= 12; column++) for (let row = 0; row <= 6; row++) {
          // The words are on the back.
          const point = board.localToWorld(new Vector3((column / 12 - 0.5) * WORDS.width, (row / 6 - 0.5) * WORDS.height, -0.2))
          const window = `${side}, ${String(width)}x${String(height)}`
          const share = distance / (distance - point.z)
          const [across, up] = [Math.abs(point.x - eye.x) * share, Math.abs(point.y - eye.y) * share]
          if (across > width / scale / 2 || up > height / scale / 2) hidden.add(`${window}: outside of the window`)
          const way = point.clone().sub(eye)
          const [hit] = new Raycaster(eye, way.clone().normalize(), 0, way.length() - 0.5).intersectObjects(solids, false)
          if (hit) hidden.add(`${window}: ${hit.object.name || hit.object.parent?.name || 'a thing'} at ${hit.point.toArray().map(Math.round).join()}`)
        }
      }
    }
    engine.dispose()
    assert.deepEqual([...hidden].slice(0, 12), [])
  })
}
