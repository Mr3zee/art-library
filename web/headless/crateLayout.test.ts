import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFilmRoom, createHeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'

const { getCrateShape } = await import('art-library-client')
const { tokens } = await import('../src/design/design.ts')
const { CRATE, CRATE_BOTTOM_MM, LEAN } = await import('../src/world/objects/crateForm.ts')

/** The lower right corners of the counter and of the arm of the lever, from its axis. */
const LEVER_PARTS = [{ x: 43, y: -65 }, { x: 62, y: -45 }] as const
/** A smaller difference is nothing that an eye finds beside a book. */
const NEARLY_MM = 1

/** The free space of the crate object, as the room draws it. All places count from the left wall. */
function measure({ room, objects }: Awaited<ReturnType<typeof createHeadlessRoom>>['engine']) {
  const width = tokens['size.crate-width'] - 2 * CRATE.board
  const foot = room.floor + CRATE_BOTTOM_MM
  return {
    width,
    // The head of the first book touches the edge of the right wall.
    lean: (tokens['size.crate-height'] - CRATE_BOTTOM_MM) * Math.tan(-LEAN),
    // A book passes beside the lever on its way over the edge, and its head leans away from it.
    parts: LEVER_PARTS.map(({ x, y }) => ({
      over: room.lever.y + y - objects.crate.rim - 4,
      left: room.lever.x + x - (room.lever.y + y - foot) * Math.tan(-LEAN) - room.crate.x + width / 2,
    })),
  }
}

void test('the client knows the space of the crate object: it promises nothing that isn’t there, and it refuses nothing that fits', async () => {
  const room = await createHeadlessRoom(0)
  const { width, lean, parts } = measure(room.engine)
  const shape = getCrateShape()
  const isJustEnough = (name: string, given: number, needed: number) => {
    assert.ok(given >= needed - 1e-9 && given < needed + NEARLY_MM, `${name}: the client has ${String(given)} mm, and the object needs ${String(needed)} mm.`)
  }
  assert.equal(shape.innerMm, width)
  isJustEnough('lean', shape.leanMm, lean)
  isJustEnough('left side', shape.sideMm, 0.5)
  isJustEnough('post', shape.postMm, CRATE.post + 0.5)
  assert.equal(shape.betweenPostsMm, CRATE.depth - 2 * (CRATE.board + CRATE.post) - 2)
  const { shape: bookcase } = room.model.getSnapshot()
  const tallestMm = bookcase.spaceMm - 6
  const [low, high] = parts
  assert.ok(low && high)
  isJustEnough('height under the lever', low.over + 1, shape.tallBookMm)
  isJustEnough('place beside the lever', shape.tallBookStartMm, low.left)
  assert.ok(tallestMm <= high.over, 'A book can meet the arm of the lever too, so `CrateShape` needs a second limit.')
  await room.close()
})

void test('each book of a full crate stands where the client has it, and touches nothing', async () => {
  for (const books of [0, 2000]) {
    const room = await createHeadlessRoom(books, 1000)
    const check = room.watch()
    await room.rest()
    const { books: crated, isFull } = room.crateModel.getSnapshot()
    assert.ok(isFull && crated.length > 4, String(crated.length))
    const left = room.engine.room.crate.x - getCrateShape().innerMm / 2
    for (const { book, offsetMm } of crated) {
      const pose = room.engine.field.crated(book.itemId)?.pose
      assert.ok(pose, book.title)
      assert.ok(Math.abs(pose.x - left - offsetMm) < 0.2, `${book.title}: ${String(pose.x - left)} and not ${String(offsetMm)}`)
    }
    assert.deepEqual(check.stop().collisions, [])
    // Not even one book of the shelves fits.
    const { shelves } = room.model.getSnapshot()
    assert.ok(shelves.every((row) => row.books.every(({ book }) => !room.crateModel.fits(book.itemId))))
    await room.close()
  }
})

void test('the hand gets the same answer over the crate as the change of the library', async () => {
  const room = await createHeadlessRoom(0)
  await room.rest()
  const { shelves } = room.model.getSnapshot()
  let refused = 0
  for (const { book } of shelves.flatMap((row) => row.books)) {
    const before = room.crateModel.getSnapshot().books
    const last = before.at(-1)
    const free = (last ? last.offsetMm : getCrateShape().innerMm - getCrateShape().leanMm) - book.thicknessMm
    const fits = room.crateModel.fits(book.itemId)
    // The words of the eye: the free space at the left end is as wide as the book, or not.
    if (book.heightMm < getCrateShape().tallBookMm && book.widthMm <= getCrateShape().betweenPostsMm) assert.equal(fits, free - 0.3 * Number(last !== undefined) >= getCrateShape().sideMm - 1e-6, book.title)
    room.crateModel.put(book.itemId)
    const { books, notice } = room.crateModel.getSnapshot()
    assert.equal(books.length, before.length + Number(fits))
    assert.equal(notice?.kind === 'NO_SPACE', !fits)
    refused += Number(!fits)
    await room.run(0.3)
  }
  assert.ok(refused > 10)
  const check = room.watch()
  await room.rest()
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('the hand lifts the low corner of a leaning thing over the rim of the crate before it goes to the front', async () => {
  const room = await createFilmRoom(300, 8)
  await room.rest()
  const { field } = room.engine
  const thing = field.visible.filter(({ mode }) => mode === 'crate').sort((one, other) => other.size[0] - one.size[0])[0] ?? assert.fail('The crate is empty.')
  assert.ok(thing.pose.lean < -0.02 && thing.size[0] > 35)
  const { front, pose: { z } } = thing
  const player = createPlayer(room, 300, true)
  await player.move(room.screen((front.left + front.right) / 2, front.top - 12, z))
  await player.press()
  await player.move(room.screen((front.left + front.right) / 2, front.top + 40, z))
  for (let count = 0; count < 120 && thing.pose.z < z + 1; count++) await room.run(1 / 60)
  assert.equal(field.visible.find(({ place }) => place.book.itemId === thing.place.book.itemId)?.mode, 'hand')
  assert.ok(thing.pose.z >= z + 1, 'The hand never goes to the front.')
  const corner = thing.pose.y + thing.size[0] * Math.sin(thing.pose.lean)
  assert.ok(corner > field.crateTop - 0.1, `The corner is ${(field.crateTop - corner).toFixed(1)} mm lower than the way over the rim.`)
  await player.escape()
  await player.release()
  await room.close()
})

/** A contact with the wheel can be so short that only samples as dense as this see it. */
const DENSE_SECONDS = 1 / 960

for (const [name, createRoom] of [['a book', createHeadlessRoom], ['a can or a case', createFilmRoom]] as const) {
  void test(`${name} goes into the crate and out of it past the wheel, with air`, async () => {
    const room = await createRoom(0)
    const { engine, crateModel, model } = room
    room.takeSlip()
    await room.rest()
    const { crate, cart, wheel, floor } = engine.room
    // The right side of a leaning thing touches the edge of the crate's wall, and it goes up along this line.
    const wall = { x: crate.x + tokens['size.crate-width'] / 2 - CRATE.board, y: floor + tokens['size.crate-height'] }
    const axle = { left: cart.left - 4, top: wheel.axle.y + 9 }
    const air = axle.left - wall.x - (axle.top - wall.y) * Math.tan(-LEAN)
    assert.ok(air > 1.5, `The tallest thing has ${air.toFixed(1)} mm to the axle.`)
    const things = model.getSnapshot().shelves.flatMap(({ books }) => books.map(({ book }) => book)).filter(({ itemId }) => crateModel.fits(itemId))
    const most = (sizeOf: (thing: (typeof things)[number]) => number) => things.reduce((one, other) => (sizeOf(other) > sizeOf(one) ? other : one))
    for (const { itemId, title } of new Set([most(({ heightMm }) => heightMm), most(({ thicknessMm }) => thicknessMm)])) {
      crateModel.put(itemId)
      await room.run(0.1)
      assert.notEqual(await room.rest(), Infinity)
      const check = room.watch()
      for (const act of [() => { model.pickUp(itemId) }, () => { model.putBack() }, () => { crateModel.takeBack(itemId) }]) {
        act()
        await room.run(1, DENSE_SECONDS)
        assert.notEqual(await room.rest(), Infinity)
      }
      assert.deepEqual(check.stop().collisions, [], title)
    }
    await room.close()
  })
}
