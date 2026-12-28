import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

const { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial } = await import('three')
const { SOLID } = await import('../src/world/solidMarks.ts')
const { TurningLeaf } = await import('../src/world/friends/TurningLeaf.ts')
const { leafPapersOf } = await import('../src/world/friends/bookFaces.ts')
const { planBook } = await import('../src/world/friends/bookPlan.ts')
const { ADDRESS_BOOK } = await import('../src/world/objects/bookForms.ts')

/** The thickness of a label. */
const PAPER_MM = 0.35

/** Puts a sheet of paper into the room, with its middle at a place. */
function addSheet({ engine }: HeadlessRoom, name: string, width: number, height: number, [x, y, z]: readonly [number, number, number]) {
  const mesh = new Mesh(new BoxGeometry(width, height, PAPER_MM), new MeshBasicMaterial())
  mesh.userData[SOLID] = true
  const group = new Group().add(mesh)
  group.position.set(x, y, z)
  engine.root.add(group)
  engine.extras.set(name, { group, kind: 'mover', dispose: () => undefined })
  return { group, remove: () => {
    engine.extras.delete(name)
    group.removeFromParent()
  } }
}

const touchesOf = (check: ReturnType<HeadlessRoom['watch']>, name: string) => check.stop().collisions.filter(({ first, second }) => first === name || second === name)

void test('a round wheel is round: a book goes past it to the reader from each tray', async () => {
  const room = await createHeadlessRoom(2000)
  const { engine } = room
  // At a tray that isn't a whole turn, the corners of a box around the wheel stand in the way of the books.
  engine.travels.cart.goTo(1)
  await room.rest()
  const books = engine.field.places.filter(({ area, board }) => area === 'cart' && board === 1)
  assert.ok(books.length > 3)
  const check = room.watch()
  for (const { book } of books) {
    engine.open(book)
    await room.run(0.9)
    engine.close()
    assert.notEqual(await room.rest(), Infinity)
  }
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('the ring of old labels never comes down through a waiting label unseen', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  room.removeLastShelf()
  await room.rest()
  const ring = engine.objects.oldLabels
  const { x, y, z } = ring.place
  // In one sample, the ring can go from the front of the label to its back. So the label is at 20 depths. At most of them, this happens.
  let count = 0
  for (let step = 0; step < 20; step++) {
    const label = addSheet(room, 'label', 93, 14.4, [x, y, z + 1 + step * 3])
    const check = room.watch()
    const there = Reflect.get(ring, 'there') as { jump: (value: number) => void; aim: (value: number) => void }
    there.jump(0)
    there.aim(1)
    engine.motor.start(Reflect.get(ring, 'step') as (seconds: number) => boolean)
    assert.notEqual(await room.rest(), Infinity)
    const [touch] = touchesOf(check, 'label')
    assert.ok(touch, `The label is ${String(1 + step * 3)} mm in front of its place.`)
    if (touch.isThrough) count++
    label.remove()
  }
  assert.ok(count > 10, `The ring went through the label in one sample at ${String(count)} depths.`)
  await room.close()
})

for (const [words, depth, isIn] of [['in one plane', 0, true], ['on each other', PAPER_MM, false]] as const) {
  void test(`two sheets of paper that move ${words} ${isIn ? 'go through each other' : 'only touch'}`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    const place = [500, 300, 700] as const
    const [still, slides] = [addSheet(room, 'still', 100, 60, place), addSheet(room, 'slides', 100, 60, [place[0] - 150, place[1], place[2] + depth])]
    const check = room.watch()
    for (let count = 0; count < 60; count++) {
      slides.group.position.x += 2
      room.engine.tick(1 / 60)
    }
    assert.equal(touchesOf(check, 'still').length, isIn ? 1 : 0)
    for (const { remove } of [still, slides]) remove()
    await room.close()
  })
}

void test('the check sees a leaf of the address book that turns into a letter', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  const book = engine.objects.addressBook ?? assert.fail()
  book.setPlan(planBook(innerWidth, innerHeight))
  const turn = async (letterZ: number) => {
    book.setPages({ left: null, right: null }, new TurningLeaf(ADDRESS_BOOK, leafPapersOf({ left: null, right: null, front: null, back: null }), engine.materials.bookPaper), 0.5)
    book.open()
    await room.rest()
    const { x, y } = room.engine.rig.view
    const letter = addSheet(room, 'letter', 160, 200, [x, y, letterZ])
    const check = room.watch()
    book.turnLeaf(true, 0.5, () => undefined)
    let top = -Infinity
    for (let time = 0; time < 3; time += 1 / 60) {
      await room.run(1 / 60)
      const leaf = (Reflect.get(book, 'bound') as { leaf: { mesh: InstanceType<typeof Mesh> } | null }).leaf?.mesh
      if (!leaf) continue
      top = Math.max(top, new Box3().setFromObject(leaf, true).max.z)
    }
    letter.remove()
    return { top, touches: touchesOf(check, 'letter') }
  }
  const { top } = await turn(2000)
  const [near, far] = [await turn(top - 40), await turn(top + 2)]
  assert.deepEqual(near.touches.map(({ first, second }) => [first, second]), [['addressBook', 'letter']])
  assert.deepEqual(far.touches, [])
  await room.close()
})
