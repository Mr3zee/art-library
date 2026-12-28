import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Box3 as Box, Object3D } from 'three'
import type { Fixing, RoomDescription } from '../src/world/rooms/RoomDescription.ts'
import { createRenderer } from './fakeBrowser.ts'

const { Box3, Mesh, Vector3 } = await import('three')
const { Engine } = await import('../src/world/Engine.ts')
const { tokens } = await import('../src/design/design.ts')
const { EXTENSION_MM, middleOf, SIDES } = await import('../src/world/ways.ts')
const { buildHalfColumn } = await import('../src/world/objects/column.ts')
const { FLOOR_MM, JOIST_MM } = await import('../src/world/objects/trapdoor.ts')
const { SHUTTERS } = await import('../src/world/first/looks.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
/** A thing touches its support when the gap is at most this. The pin of a note holds it in front of the picture rail. */
const GAP_MM: Record<Fixing, number> = { wall: 13, cabinet: 2, cart: 2, boards: 2, floor: 2, opening: 0, ceiling: 2 }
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
  // A wheel stands in the place of the cart.
  const [cabinet, cart] = [boxOf(['bookcase']), objects.wheel ? new Box3().setFromObject(objects.wheel.group) : boxOf(['cart'])]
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
    // The posts of the crate go through the opening of the floor. They reach the beams below its boards, and they don't go past them.
    opening: ({ min }) => Math.max(0, min.y - (room.floor - FLOOR_MM), room.floor - FLOOR_MM - JOIST_MM - min.y),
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
  })
}

void test('the extension of a room is at most a third of it (P-139)', () => {
  for (const { description } of rooms) assert.ok(EXTENSION_MM <= description.layout(SHAPE, tokens).width / 3)
})

/** The boxes of the parts of a mesh in the room. */
function partsOf(mesh: InstanceType<typeof Mesh>): Box[] {
  const { geometry } = mesh
  const position = geometry.getAttribute('position')
  const parts = (geometry.userData['parts'] as { start: number; end: number }[] | undefined) ?? [{ start: 0, end: position.count }]
  return parts.map(({ start, end }) => {
    const box = new Box3()
    for (let index = start; index < end; index++) box.expandByPoint(new Vector3().fromBufferAttribute(position, index))
    return box.applyMatrix4(mesh.matrixWorld)
  })
}

const BESIDE = ['column', 'chair', 'projector', 'waySign']

for (const { id, description } of rooms) {
  void test(`the things beside the room "${id}" touch nothing else, and they stay on their side of the column`, () => {
    const engine = new Engine(createRenderer() as never, description, SHAPE, false)
    engine.setRow(['a', id, 'b'])
    engine.root.updateMatrixWorld(true)
    const { room, materials, objects, standing: { group } } = engine as unknown as { room: typeof engine.room; materials: typeof engine.materials; objects: Record<string, { group: Object3D }>; standing: { group: Object3D } }
    const things: { name: string; boxes: Box[] }[] = []
    for (const child of group.children) if (child instanceof Mesh && child.name && child.name !== 'bookcase' && !BESIDE.includes(child.name)) things.push({ name: child.name, boxes: partsOf(child as never) })
    // In the room, the wood of the cabinet, of the columns, and of the things beside them is one mesh, see `joinPieces`. Here, each one is alone.
    for (const { geometry, name } of description.furniture.cabinet(room, materials, tokens)) if (name) things.push({ name, boxes: partsOf(new Mesh(geometry)) })
    for (const side of SIDES) {
      things.push({ name: 'column', boxes: partsOf(new Mesh(buildHalfColumn(room, side))) })
      for (const { geometry, name } of description.extensions[side].build(middleOf(room, side), room, materials)) if (name) things.push({ name, boxes: partsOf(new Mesh(geometry)) })
    }
    for (const [name, { group }] of Object.entries(objects)) {
      group.traverseVisible((child) => { if (child instanceof Mesh && (child.castShadow || child.userData['isSolid'] === true)) things.push({ name, boxes: partsOf(child as never) }) })
    }
    assert.deepEqual([...new Set(things.map(({ name }) => name))].filter((name) => BESIDE.includes(name)).length, 3)
    const touching = new Set<string>()
    for (const one of things.filter(({ name }) => BESIDE.includes(name))) {
      for (const other of things) {
        if (one.name === other.name) continue
        for (const a of one.boxes) for (const b of other.boxes) {
          const both = a.clone().intersect(b)
          const depth = both.isEmpty() ? 0 : Math.min(...both.getSize(new Vector3()).toArray())
          if (depth > 1) touching.add(`${one.name} and ${other.name}: ${depth.toFixed(1)} mm at ${both.getCenter(new Vector3()).toArray().map(Math.round).join()}`)
        }
      }
    }
    assert.deepEqual([...touching], [])
    const { left, right } = room.ends
    for (const { name, boxes } of things) {
      if (name === 'waySign') continue
      for (const { min, max } of boxes) assert.ok(min.x >= left && max.x <= right, `${name} goes through the middle of a column.`)
    }
    engine.dispose()
  })
}

for (const { id, description } of rooms) {
  void test(`the cabinet of the room "${id}" is in one piece with the wood beside it, and it stays the same with other neighbors`, () => {
    const engine = new Engine(createRenderer() as never, description, SHAPE, false)
    const { group } = (engine as unknown as { standing: { group: Object3D } }).standing
    const drawn = () => group.children.flatMap((child) => {
      if (!(child instanceof Mesh) || child.name !== 'bookcase') return []
      const { geometry } = child as InstanceType<typeof Mesh>
      return [Math.min(geometry.drawRange.count, (geometry.getIndex() ?? geometry.getAttribute('position')).count)]
    })
    const alone = drawn()
    engine.setRow([id, 'b'])
    const beside = drawn()
    assert.equal(beside.length, alone.length)
    assert.ok((beside[0] ?? 0) > (alone[0] ?? 0), 'The column is in the wood of the cabinet.')
    assert.ok(group.children.every(({ name }) => name !== 'column'))
    engine.setRow([id])
    assert.deepEqual(drawn(), alone)
    engine.setRow([id, 'b'])
    assert.deepEqual(drawn(), beside)
    engine.dispose()
  })
}
