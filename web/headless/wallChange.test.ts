import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Mesh } from 'three'
import { createRenderer } from './fakeBrowser.ts'

const { BufferAttribute, BufferGeometry, Mesh: MeshOf, MeshBasicMaterial } = await import('three')
const { Engine } = await import('../src/world/Engine.ts')
const { packParcels, throwAway } = await import('../src/world/picture/parcels.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')

const SHAPE = { bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }
/** The most bytes that a frame of the room sends, see the budgets of the rooms. */
const FRAME_BYTES = 750_000

for (const { id, load } of ROOMS) {
  const { room: description } = await load()
  void test(`the walls of the room "${id}" with a room on each side go to the graphics card in parts, and each part fits into a frame`, () => {
    const engine = new Engine(createRenderer() as never, description, SHAPE, false)
    const { standing } = engine as unknown as { standing: { group: Mesh; surroundings: readonly Mesh[]; prepareWays: (ways: object) => Generator<readonly Mesh[], void>; forgetWays: () => void; builds: number } }
    const drawn = standing.group.children.length
    const meshes = [...standing.prepareWays({ left: 'a', right: 'b' })].flat()
    assert.ok(meshes.every(({ parent }) => parent?.visible === false), 'The reader sees a part of the new wall.')
    const sizes = packParcels(meshes).map(({ bytes }) => bytes)
    const whole = meshes.reduce((sum, { geometry: { attributes, index } }) => sum + [...Object.values(attributes), ...(index ? [index] : [])].reduce((size, { array }) => size + array.byteLength, 0), 0)
    assert.equal(sizes.reduce((sum, bytes) => sum + bytes, 0), whole, 'A part of the wall is missing.')
    assert.ok(whole > FRAME_BYTES)
    assert.ok(Math.max(...sizes) < FRAME_BYTES, `A parcel has ${String(Math.max(...sizes))} bytes.`)
    // A change that doesn't come leaves nothing in the room.
    standing.forgetWays()
    assert.equal(standing.group.children.length, drawn)
    engine.dispose()
  })
}

void test('each carrier has all kinds of points of its mesh, because three.js makes another shader without one of them', () => {
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(9), 3)).setAttribute('normal', new BufferAttribute(new Float32Array(9), 3)).setAttribute('color', new BufferAttribute(new Float32Array(12), 4)).setIndex([0, 1, 2])
  const kindsOf = ({ attributes }: InstanceType<typeof BufferGeometry>) => Object.entries(attributes).map(([name, { itemSize }]) => `${name} ${String(itemSize)}`).sort()
  const carriers = packParcels([new MeshOf(geometry, new MeshBasicMaterial())]).flatMap((parcel) => parcel.carriers)
  assert.equal(carriers.length, 4)
  for (const carrier of carriers) assert.deepEqual(kindsOf(carrier.geometry), kindsOf(geometry))
})

void test('a parcel leaves the points on the graphics card, because the wall uses them', () => {
  const points = new BufferAttribute(new Float32Array(9), 3)
  const wall = new MeshOf(new BufferGeometry().setAttribute('position', points).setIndex([0, 1, 2]), new MeshBasicMaterial())
  const [parcel, ...others] = packParcels([wall])
  assert.ok(parcel && others.length === 0)
  const released: string[] = []
  for (const { geometry } of parcel.carriers) geometry.addEventListener('dispose', () => { released.push(...Object.keys(geometry.attributes), ...(geometry.index ? ['index'] : [])) })
  throwAway(parcel)
  assert.deepEqual(released, [])
  assert.equal(wall.geometry.getAttribute('position'), points)
  assert.ok(wall.geometry.index)
})
