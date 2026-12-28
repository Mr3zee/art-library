import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SpotLight } from 'three'
import { createRenderer } from './fakeBrowser.ts'

const { Vector3 } = await import('three')
const { Engine } = await import('../src/world/Engine.ts')
const { tokens } = await import('../src/design/design.ts')
const { LIGHT_COMES_MM, READING_Z } = await import('../src/world/depths.ts')
const { frameRoom } = await import('../src/world/framing.ts')
const { LENS } = await import('../src/world/room.ts')
const { reachOf } = await import('../src/world/objects/wheelPlan.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
const WINDOWS = [[1150, 650], [1440, 900], [1920, 1080], [1000, 600]] as const
/** The size of a point of the shadows on the shelves before the rooms had a wheel, in millimeters. */
const POINT_MM = { lamp: { x: 1.183, y: 0.62 }, moon: { x: 2.435, y: 1.19 } }

const rooms = await Promise.all(ROOMS.map(async ({ id, load }) => ({ id, description: (await load()).room })))

for (const { id, description } of rooms) {
  const engine = new Engine(createRenderer() as never, description, SHAPE, false)
  const { room, objects: { lamp } } = engine
  const { key, moon } = lamp as unknown as Record<'key' | 'moon', SpotLight>
  lamp.setShadowSize(2048)
  /** How far a place is from the middle of the picture of a light. At its edge, it is 1. */
  const placeIn = (light: SpotLight, x: number, y: number, z: number) => {
    lamp.group.updateMatrixWorld(true)
    light.shadow.updateMatrices(light)
    return Math.max(...new Vector3(x, y, z).project(light.shadow.camera).toArray().map(Math.abs))
  }

  for (const [name, light] of [['lamp', key], ['moon', moon]] as const) {
    // Outside of its picture, a light has its full brightness and no shadow, so the edge of the picture is a line on the thing.
    void test(`the reading plane is in the picture of the ${name}, ${id}`, () => {
      lamp.comeNear(1)
      for (const [width, height] of WINDOWS) {
        const { scale, stops, y } = frameRoom(width, height, room, tokens)
        const distance = height / scale / 2 / LENS
        const nearer = (distance - READING_Z) / distance
        for (const stop of stops) for (const across of [-0.95, 0, 0.95]) for (const up of [-0.9, 0, 0.9]) {
          const place = [stop + ((across * width) / scale / 2) * nearer, y + ((up * height) / scale / 2) * nearer, READING_Z] as const
          const far = placeIn(light, ...place)
          assert.ok(far <= 1, `${String(width)}x${String(height)}: ${place.map(Math.round).join()} is at ${far.toFixed(2)}`)
        }
      }
      lamp.comeNear(0)
    })

    void test(`a wheel that turns is in the picture of the ${name}, ${id}`, (context) => {
      const { wheel, cart } = room
      if (!wheel) {
        context.skip('The room has no wheel.')
        return
      }
      const tray = wheel.axle.y - wheel.hang
      for (const x of [cart.left, cart.right]) for (const y of [tray, tray + wheel.back]) assert.ok(placeIn(light, x, y, reachOf(wheel)) <= 1, `${String(x)}, ${String(y)}`)
    })

    void test(`the shadows of the ${name} on the shelves are as sharp as without a wheel, ${id}`, () => {
      lamp.group.updateMatrixWorld(true)
      light.shadow.updateMatrices(light)
      const { camera, mapSize } = light.shadow
      const at = (x: number, y: number) => new Vector3(x, y, 0).project(camera)
      const size = { x: 2 / (at(700, 400).distanceTo(at(701, 400)) * mapSize.x), y: 2 / (at(700, 400).distanceTo(at(700, 401)) * mapSize.y) }
      // The book room is 6 percent wider with its wheel, and its lamp has points that are 1 percent wider and flatter.
      for (const axis of ['x', 'y'] as const) assert.ok(size[axis] < POINT_MM[name][axis] * 1.01, `${axis}: ${size[axis].toFixed(3)} mm`)
    })
  }

  void test(`the light of the room is at its place when nothing is open, ${id}`, () => {
    const [before, target] = [key.position.z, key.target.position.z]
    lamp.comeNear(1)
    assert.equal(key.position.z, before + LIGHT_COMES_MM)
    // The walls beside the room get their light again when a neighbour comes, also behind an open thing.
    lamp.reachTo(room)
    assert.equal(key.position.z, before + LIGHT_COMES_MM)
    lamp.comeNear(0)
    assert.deepEqual([key.position.z, key.target.position.z], [before, target])
  })
}
