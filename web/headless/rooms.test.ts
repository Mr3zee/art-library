import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Box3 as Box } from 'three'
import type { Fixing, RoomDescription } from '../src/world/rooms/RoomDescription.ts'
import { createRenderer } from './fakeBrowser.ts'

const { Box3, Mesh } = await import('three')
const { Engine } = await import('../src/world/Engine.ts')
const { tokens } = await import('../src/design/design.ts')
const { SHUTTERS } = await import('../src/world/first/looks.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, cartBoardMm: 186 }
/** A thing touches its support when the gap is at most this. The pin of a note holds it in front of the picture rail. */
const GAP_MM: Record<Fixing, number> = { wall: 13, cabinet: 2, cart: 2, boards: 2, floor: 2, ceiling: 2 }
const rooms = await Promise.all(ROOMS.map(async ({ id, wing, load }) => ({ id, wing, description: (await load()).room })))

/** The things that don't reach what holds them, and the number of all things. */
function looseThings(description: RoomDescription): { count: number; loose: string[] } {
  const engine = new Engine(createRenderer() as never, description, SHAPE, false)
  engine.root.updateMatrixWorld(true)
  const { room, objects, field, materials } = engine
  const boxOf = (names: string[]) => {
    const box = new Box3()
    for (const mesh of field.group.parent?.children ?? []) if (mesh instanceof Mesh && names.includes(mesh.name)) box.expandByObject(mesh)
    return box
  }
  const [cabinet, cart] = [boxOf(['bookcase']), boxOf(['cart'])]
  const wall = description.furniture.walls(room, materials).filter(({ name }) => name !== 'floor').map(({ geometry }) => {
    geometry.computeBoundingBox()
    return geometry.boundingBox ?? new Box3()
  })
  const between = (a: Box, b: Box) => Math.max(...(['x', 'y', 'z'] as const).map((axis) => Math.max(a.min[axis] - b.max[axis], b.min[axis] - a.max[axis], 0)))
  const measure: Record<Fixing, (thing: Box) => number> = {
    // The paper, the boards below it, or a rail.
    wall: (thing) => Math.min(...wall.map((part) => between(thing, part))),
    cabinet: (thing) => between(thing, cabinet),
    cart: (thing) => between(thing, cart),
    boards: (thing) => between(thing, cabinet),
    floor: ({ min }) => Math.abs(min.y - room.floor),
    // The cord goes up through the edge of the window.
    ceiling: ({ max }) => Math.max(0, room.height - max.y),
  }
  const loose: string[] = []
  let count = 0
  for (const [role, fixing] of Object.entries(description.fixings)) {
    const body = objects[role as keyof typeof description.fixings]
    if (!body) continue
    const box = new Box3().setFromObject(body.group)
    if (box.isEmpty()) continue
    count++
    const gap = measure[fixing](box)
    if (gap > GAP_MM[fixing]) loose.push(`${role} is ${gap.toFixed(1)} mm away from the ${fixing}`)
  }
  engine.dispose()
  return { count, loose }
}

for (const { id, wing, description } of rooms) {
  void test(`everything in the room "${description.id}" is fixed to something`, () => {
    const { count, loose } = looseThings(description)
    assert.ok(count > 8, 'The test sees the things.')
    assert.deepEqual(loose, [])
  })

  void test(`the description of the room "${description.id}" fits the others`, () => {
    assert.equal(description.wing, wing, 'The list of rooms names the same wing.')
    assert.equal(description.id, id, 'The list of rooms names the same room.')
    assert.equal(SHUTTERS[id], description.shutter, 'The page shows another shutter than the room has.')
    assert.equal(rooms.filter(({ description: { id } }) => id === description.id).length, 1)
    for (const extension of Object.values(description.extensions)) assert.ok(!extension || extension.widthMm <= description.layout(SHAPE, tokens).width / 3, 'An extension is at most a third of its room (P-139).')
  })
}

void test('only the room of the books is open', () => {
  assert.deepEqual(ROOMS.filter(({ isOpen }) => isOpen).map(({ id }) => id), ['books'])
})
