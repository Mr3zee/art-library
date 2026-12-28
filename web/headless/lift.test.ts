import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isbnOf } from '../scale/stress.ts'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

const { Mesh } = await import('three')

const FRAME = 1 / 60
/** The front of a thing never goes further than this in one frame of the lift, so nothing jumps. */
const MOST_STEP_MM = 45

const liftOf = ({ engine }: HeadlessRoom) => {
  const { lift } = engine.objects
  assert.ok(lift)
  return lift
}

/** The books on the lift or on their way from it. */
const newBooks = ({ engine }: HeadlessRoom) => [...(Reflect.get(engine.field, 'actors') as Map<string, { isEmerging: boolean; isOnLift: boolean; pose: { x: number; y: number; z: number; size: number }; width: number }>).values()].filter(({ isEmerging }) => isEmerging)

/** Lets the room go on until it rests, and checks each frame of the way. @param isOnWay a new book can be on its way already */
async function follow(room: HeadlessRoom, seconds = 40, isOnWay = false) {
  const { counter, way } = liftOf(room).place
  const last = new Map<object, { x: number; y: number; z: number }>()
  let [lifted, highest, wasOpen, still] = [0, -Infinity, false, 0]
  const loads = new Set<string>()
  for (let time = 0; time < seconds && still < 20; time += FRAME) {
    await room.run(FRAME)
    const lift = liftOf(room)
    wasOpen ||= !lift.run.isShut
    highest = Math.max(highest, lift.level)
    if (lift.run.load !== null) loads.add(lift.run.load)
    for (const book of newBooks(room)) {
      assert.equal(book.pose.size, 1, 'A new book has its full size all the time.')
      const { x, y, z } = book.pose
      const before = last.get(book)
      if (before) {
        const step = Math.hypot(x - before.x, y - before.y, z - before.z)
        assert.ok(step < MOST_STEP_MM, `A new book jumps by ${step.toFixed(0)} mm.`)
      } else {
        lifted++
        assert.ok(isOnWay || y <= counter.top - way + 1, `A new book is there at the height ${y.toFixed(0)} and not below the shut flaps.`)
      }
      if (book.isOnLift && z < counter.front) assert.ok(y >= lift.level - 0.01, 'The book is lower than its platform.')
      last.set(book, { x, y, z })
    }
    still = room.engine.motor.isMoving || room.engine.hasWaitingChange ? 0 : still + 1
  }
  assert.ok(still >= 20, `The room doesn't come to rest: ${JSON.stringify(newBooks(room).map((book) => Reflect.get(book, 'phase') as string))}`)
  return { lifted, loads, highest, wasOpen }
}

const shelfOf = (room: HeadlessRoom, name: string) => {
  const shelf = room.model.getSnapshot().shelves.find((each) => each.name === name)
  assert.ok(shelf)
  return shelf.id
}

void test('a single new book comes up with the lift, for a shelf and for the wheel', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const check = room.watch()
  for (const [index, row] of [shelfOf(room, 'Shelf 3'), null].entries()) {
    assert.ok(await room.addBook(isbnOf(index), row))
    const { lifted, loads, highest, wasOpen } = await follow(room)
    assert.equal(lifted, 1)
    assert.equal(loads.size, 1)
    assert.ok(wasOpen)
    assert.equal(highest, liftOf(room).place.counter.top)
    assert.ok(liftOf(room).run.isShut, 'The flaps are shut again.')
    assert.equal(liftOf(room).run.load, null)
  }
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('several single new books come up one after the other', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const check = room.watch()
  const shelf = shelfOf(room, 'Shelf 3')
  for (let index = 0; index < 3; index++) {
    assert.ok(await room.addBook(isbnOf(index + 10), index === 1 ? null : shelf))
    // The server answers, and the next card can come while the last book is still on its way.
    await room.run(0.6)
  }
  await follow(room, 80)
  assert.ok(liftOf(room).run.isShut)
  assert.equal(liftOf(room).run.load, null)
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('the books of a list still come out of the drawer, and the lift stays shut', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const check = room.watch()
  await room.addList([isbnOf(20), isbnOf(21)], shelfOf(room, 'Shelf 3'))
  let isShut = true
  for (let time = 0; time < 20; time += 0.1) {
    await room.run(0.1)
    isShut &&= liftOf(room).run.isShut
  }
  assert.ok(isShut)
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

/** The book of the lowest row in the view that stands behind the left flap when this flap is up. */
function bookBehindFlap(room: HeadlessRoom) {
  const { region, place: { hole } } = liftOf(room)
  const actors = [...(Reflect.get(room.engine.field, 'actors') as Map<string, { mode: string; pose: { x: number; y: number }; place: { area: string; book: { itemId: string } } }>).values()]
  const [book] = actors.filter(({ mode, place, pose }) => mode === 'shelf' && place.area === 'bookcase' && pose.y > region.bottom && pose.y < region.top).sort((one, other) => Math.abs(one.pose.x - hole.left) - Math.abs(other.pose.x - hole.left))
  assert.ok(book && Math.abs(book.pose.x - hole.left) < 30, 'A book stands behind the flap.')
  return book.place.book.itemId
}

void test('a book behind a flap comes out and goes back while the lift works, and touches nothing', async () => {
  // The hand takes the book before the crank starts, while the flaps open, and while the platform is up.
  for (const [index, wait] of [0, 0.8, 1.6].entries()) {
    const room = await createHeadlessRoom(300)
    await room.rest()
    const check = room.watch()
    assert.ok(await room.addBook(isbnOf(index + 30), null))
    await room.run(wait)
    room.model.pickUp(bookBehindFlap(room))
    await room.run(1.5)
    room.model.putBack()
    await follow(room, 40, true)
    assert.ok(liftOf(room).run.isShut)
    assert.deepEqual(check.stop().collisions, [], `The hand took the book after ${String(wait)} s.`)
    await room.close()
  }
})

void test('six single books for the shelf behind the lift all arrive', async () => {
  // Each of them waits in front of the flaps until they are shut. Without a free lane, the next book can't leave the platform.
  const room = await createHeadlessRoom(300)
  await room.rest()
  const check = room.watch()
  for (let index = 0; index < 6; index++) {
    assert.ok(await room.addBook(isbnOf(index + 60), shelfOf(room, 'The long shelf')))
    await room.run(0.5)
  }
  await follow(room, 80, true)
  assert.ok(liftOf(room).run.isShut)
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('a new book stays on the platform until the boards show its place', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const check = room.watch()
  const { travels } = room.engine
  assert.ok(await room.addBook(isbnOf(50), shelfOf(room, 'Shelf 20')))
  let [waited, left] = [0, false]
  for (let time = 0; time < 12 && !left; time += FRAME) {
    await room.run(FRAME)
    const [book] = newBooks(room)
    if (!book) continue
    if (liftOf(room).isUp && travels.bookcase.isMoving) waited++
    left = book.pose.z > liftOf(room).space.back + 1
    if (left) assert.ok(!travels.bookcase.isMoving, 'The book left the platform while the boards moved.')
  }
  assert.ok(left && waited > 0, 'The boards still moved when the platform was up.')
  await follow(room, 40, true)
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('the boards can still start when the new book is already up on the platform', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const check = room.watch()
  const { travels } = room.engine
  assert.ok(await room.addBook(isbnOf(51), shelfOf(room, 'Shelf 20')))
  // The boards are at the wrong place for so long, as after a change that they waited for.
  for (let time = 0; time < 12 && !liftOf(room).isUp; time += FRAME) {
    travels.bookcase.jumpTo(0)
    await room.run(FRAME)
  }
  assert.ok(liftOf(room).isUp)
  assert.ok((await room.rest()) < Infinity, 'The boards and the new book wait for each other.')
  assert.ok(liftOf(room).run.isShut)
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('a single book and a list for other boards don\'t wait for each other', async () => {
  // At the first two moments, the book on the platform and a book from the drawer wait for two boards at the same time. In the last case, a shelf label
  // goes down past the counter.
  for (const [wait, list, single] of [[3.8, null, null], [8, null, null], [1, 'Shelf 3', 'Shelf 20']] as const) {
    const room = await createHeadlessRoom(300)
    await room.rest()
    const check = room.watch()
    await room.addList(Array.from({ length: 40 }, (_, index) => isbnOf(index)), list ? shelfOf(room, list) : 'cart')
    await room.run(wait)
    assert.ok(await room.addBook(isbnOf(200), single && shelfOf(room, single)))
    assert.ok((await room.rest(70)) < Infinity, `The room never comes to rest with a book after ${String(wait)} s.`)
    assert.deepEqual(check.stop().collisions, [])
    await room.close()
  }
})

void test('a reader who leaves while a book is on the lift finds the flaps shut and the book at its place', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const check = room.watch()
  assert.ok(await room.addBook(isbnOf(40), null))
  for (let time = 0; time < 10 && !liftOf(room).isRising; time += FRAME) await room.run(FRAME)
  assert.ok(liftOf(room).isRising)
  await room.changeReader(false)
  assert.ok((await room.rest()) < Infinity)
  assert.ok(liftOf(room).run.isShut)
  assert.equal(liftOf(room).run.load, null)
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('the opening of the lift is in front of the knobs of the doors, which can be right above the counter', async () => {
  const room = await createHeadlessRoom(0)
  const { doors } = room.engine.objects
  const fronts: number[] = []
  doors.group.traverse((object) => {
    if (!(object instanceof Mesh)) return
    const { geometry } = object as InstanceType<typeof Mesh>
    geometry.computeBoundingBox()
    fronts.push(geometry.boundingBox?.max.z ?? 0)
  })
  assert.equal(fronts.length, 4, 'The test sees the wood and the brass of both kinds of doors.')
  assert.ok(Math.max(...fronts) < liftOf(room).place.hole.back - 1)
  await room.close()
})

// The pointer rests on a book beside the lift, so its head leans out, and the boards bring the book past the open flaps.
void test('no head leans out over the open lift while the boards travel, and it comes out again after that', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const { field } = room.engine
  const { region } = liftOf(room)
  const over = field.visible.find(({ mode, place, front }) => mode === 'shelf' && place.area === 'bookcase' && front.left > region.left && front.right < region.right)
  assert.ok(over, 'A standing book is over the lift.')
  const { itemId } = over.place.book
  field.hover(itemId)
  await room.run(0.5)
  const tipOf = () => field.visible.find(({ place }) => place.book.itemId === itemId)?.pose.tip ?? 0
  assert.ok(tipOf() > 0.05, 'The head is out.')
  const check = room.watch()
  assert.ok(await room.addBook(isbnOf(90), null))
  let isIn = false
  for (let time = 0; time < 15; time += 0.1) {
    await room.run(0.1)
    if (liftOf(room).isUp) isIn ||= tipOf() < 0.01
  }
  assert.ok(isIn, 'The head is back in the row while the lift is up.')
  assert.notEqual(await room.rest(), Infinity)
  assert.ok(tipOf() > 0.05, 'The head comes out again.')
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})
