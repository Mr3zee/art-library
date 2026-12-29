import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Material, Object3D } from 'three'
import type { Engine } from '../src/world/Engine.ts'
import { createFilmRoom, createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

const { Mesh } = await import('three')
const { CollisionCheck } = await import('../src/world/collisions.ts')
const { SOLID } = await import('../src/world/solidMarks.ts')
const { RoomsSide } = await import('../src/world/figures/RoomsSide.ts')
const { KeeperSide } = await import('../src/world/keeper/KeeperSide.ts')
const { SlidingDoor } = await import('../src/world/visit/SlidingDoor.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')
const { NameCard } = await import('../src/world/visit/NameCard.ts')

/**
 * The materials of the meshes that have no object of their own, and that nothing can touch: the lower part of the wall, the shades, the line of the focus,
 * and the veil. The wood of the film room has no name.
 */
const FLAT = ['wainscot', 'wood', 'shade', 'footShade', 'focus', 'veil', 'MeshStandardMaterial']
/** The check reads the parts of the furniture by these names. */
const FIXED = ['wall', 'floor', 'bookcase', 'cart', 'bookcase boards', 'projector']

function materialName(engine: Engine, material: Material | Material[]): string {
  return Object.entries(engine.materials).find(([, each]) => each === material)?.[0] ?? [material].flat()[0]?.type ?? ''
}

/** The things of the scene that the check can't see: a new way to put a thing into the room needs a line in `CollisionCheck.sources`. */
function unseenIn(engine: Engine): string[] {
  const check = new CollisionCheck(engine, false)
  const seen = new Set<Object3D>([...check['sources']()].map(({ mesh }) => mesh))
  const soft = check['soft']
  check.stop()
  const { field, pulled, papers, stamp, wordStamp, rubber, objects, extras } = engine
  // The check has the books and the open item from their own lists.
  const books = new Set<Object3D>([field.group, pulled.group])
  const owned = new Set<Object3D>([
    stamp.group, wordStamp.group, rubber.group,
    ...Object.values(objects).flatMap((body) => (body ? [(body as { group: Object3D }).group] : [])), ...[...extras.values()].map(({ group }) => group), ...papers.all.map(({ group }) => group),
  ])
  const unseen: string[] = []
  engine.root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    const { material } = object as { material: Material | Material[] }
    let [isVisible, isOwned, isBook] = [true, false, false]
    for (let at: Object3D | null = object; at && at !== engine.root; at = at.parent) {
      isVisible &&= at.visible
      isOwned ||= owned.has(at)
      isBook ||= books.has(at)
    }
    if (isBook) return
    const what = `${object.name || object.parent?.name || 'a mesh'} (${materialName(engine, material)})`
    // A thing without a shadow and without the mark `SOLID` can be missing too, so each mesh needs an owner, also a hidden one.
    if (!isOwned && !FIXED.includes(object.name) && !FLAT.includes(materialName(engine, material))) unseen.push(`${what}: nothing that the check reads has it`)
    if (isVisible && (object.castShadow || object.userData[SOLID] === true) && !soft.has(material as Material) && !seen.has(object)) unseen.push(`${what}: it is solid`)
  })
  return unseen
}

/** Lets the room draw until this work is done. */
async function during<Value>(room: HeadlessRoom, work: Promise<Value>, look: () => void = () => undefined): Promise<Value> {
  const state = { isDone: false }
  const end = work.finally(() => { state.isDone = true })
  for (let frames = 0; !state.isDone && frames < 3000; frames++) {
    await room.run(1 / 60)
    look()
  }
  assert.ok(state.isDone, 'The room is still on its way.')
  return end
}

for (const [name, create, id] of [['books', createHeadlessRoom, 'films'], ['films', createFilmRoom, 'books']] as const) {
  void test(`the collision check sees each solid thing in the library and at the desk: ${name}`, async () => {
    const room = await create(200, 3)
    const { engine } = room
    room.removeLastShelf()
    await room.rest()
    assert.deepEqual(unseenIn(engine), [])
    const [place] = engine.field.places
    assert.ok(place)
    engine.open(place.book)
    await room.run(4)
    assert.deepEqual(unseenIn(engine), [], 'an open item')
    await room.close()
  })

  void test(`the collision check sees each solid thing of the figures, of the keeper's side, and of a visit: ${name}`, async () => {
    const room = await create(200, 3)
    const { engine } = room
    const figures = new RoomsSide(engine)
    engine.addExtra('rooms', figures)
    figures.join({ onHere: () => undefined, onAsk: () => undefined, onLeft: () => undefined, onOrder: () => undefined })
    assert.deepEqual(unseenIn(engine), [])
    const keeper = new KeeperSide(engine)
    engine.addExtra('keeper', keeper)
    keeper.join(() => undefined)
    engine.look('desk', false)
    await room.run(4)
    assert.deepEqual(unseenIn(engine), [], 'the desk')
    engine.look('library', false)
    await room.run(4)
    engine.addExtra('door', new SlidingDoor(engine))
    engine.addExtra('name card', new NameCard(engine, 'Ada', 'ada.example.org', false))
    for (const { group } of engine.extras.values()) group.visible = true
    await room.run(0.1)
    assert.deepEqual(unseenIn(engine), [], 'a visit')
    await room.close()
  })

  void test(`the collision check sees each solid thing while the reader leaves the ${name} for another room, and after it`, async () => {
    const room = await create(200)
    const { engine } = room
    const next = await ROOMS.find((each) => each.id === id)?.load()
    assert.ok(next)
    engine.setRow([engine.description.id, id])
    room.takeSlip()
    await room.rest()
    let looks = 0
    const wasOut = await during(room, engine.goTo(next.room, 'right'), () => {
      if (++looks % 10 === 0) assert.deepEqual(unseenIn(engine), [], 'on the way')
    })
    assert.ok(wasOut)
    assert.equal(engine.description.id, id)
    assert.deepEqual(unseenIn(engine), [], 'the next room')
    await room.close()
  })
}
