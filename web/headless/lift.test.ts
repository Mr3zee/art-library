import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BookcaseView } from 'art-library-client'
import { isbnOf } from '../scale/stress.ts'
import { createFilmRoom, createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'

const { Mesh } = await import('three')
const { LANE_MM } = await import('../src/world/books/Actor.ts')
const { FRONT_MM } = await import('../src/world/books/shuffle.ts')

type ChangeRoom = Parameters<typeof createHeadlessRoom>[2]

/** The members of a view are on its prototype, so a copy would lose them. */
const change = <T extends object>(view: T, name: keyof T, value: T[keyof T]): T => Object.create(view, { [name]: { value } }) as T

function withoutThese(view: BookcaseView, itemIds: ReadonlySet<string>): BookcaseView {
  const strip = (row: BookcaseView['cart']) => change(row, 'books', row.books.filter(({ book }) => !itemIds.has(book.itemId)))
  return change(change(view, 'shelves', view.shelves.map(strip)), 'cart', strip(view.cart))
}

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
  const { counter, way, shows } = liftOf(room).place
  // A can stands so deep in the groove of the platform.
  const groove = shows === 'edge' ? 3 : 0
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
      if (book.isOnLift && z < counter.front) assert.ok(y >= lift.level - groove - 0.01, 'The book is lower than its platform.')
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

for (const [name, create, add] of [
  ['book', (change: ChangeRoom) => createHeadlessRoom(0, 0, change), (room: HeadlessRoom) => room.addBook('9780142410370', null)],
  ['film', (change: ChangeRoom) => createFilmRoom(0, 0, change), (room: HeadlessRoom) => room.addFilm('Fog over the Long Pier', 0, null)],
  ['book from another device', (change: ChangeRoom) => createHeadlessRoom(0, 0, change), async (room: HeadlessRoom) => {
    await room.addElsewhere(['9780142410370'], null)
    return true
  }],
] as const) void test(`the first ${name} of an empty library comes up with the lift too`, async () => {
  let old: Set<string> | null = null
  // The library shows only the things that aren't in it at the start.
  const room = await create((first) => ({ ...first, library: (whole) => {
    const view = first.library(whole)
    const hidden = old ??= new Set([...view.shelves, view.cart].flatMap(({ books }) => books.map(({ book }) => book.itemId)))
    return withoutThese(view, hidden)
  } }))
  await room.rest()
  assert.equal(room.engine.field.places.length, 0)
  assert.ok(await add(room))
  const { lifted, loads } = await follow(room)
  assert.equal(lifted, 1)
  assert.equal(loads.size, 1)
  await room.close()
})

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

for (const [name, createRoom, least] of [['the knobs', createHeadlessRoom, 1], ['the flat pulls', createFilmRoom, 0]] as const) void test(`the opening of the lift is in front of ${name} of the doors, which can be right above the counter`, async () => {
  const room = await createRoom(0)
  const { doors } = room.engine.objects
  const fronts: number[] = []
  doors.group.traverse((object) => {
    if (!(object instanceof Mesh)) return
    const { geometry } = object as InstanceType<typeof Mesh>
    geometry.computeBoundingBox()
    fronts.push(geometry.boundingBox?.max.z ?? 0)
  })
  assert.equal(fronts.length, 4, 'The test sees the wood and the brass of both kinds of doors.')
  assert.ok(Math.max(...fronts) < liftOf(room).place.hole.back - least)
  await room.close()
})

/** Films, a series of one season, and the longest case, which is folded on the trolley and has its full width on a shelf. */
const NEW_FILMS = [['Fog over the Long Pier', 0], ['The Tide Clerk', 1], ['Every Winter at the Lock', 20]] as const

for (const count of [0, 300]) void test(`a new can and a new case come up with the lift among ${String(count)} films, for a shelf and for the trolley`, async () => {
  const room = await createFilmRoom(count)
  await room.rest()
  const shelf = room.model.getSnapshot().shelves[0]?.id
  assert.ok(shelf)
  for (const row of [shelf, null]) {
    for (const [title, seasons] of NEW_FILMS) {
      const check = room.watch()
      assert.ok(await room.addFilm(`${title} ${row === null ? 'II' : 'I'}`, seasons, row))
      const { lifted, loads, highest, wasOpen } = await follow(room)
      assert.deepEqual([lifted, loads.size, highest, wasOpen], [1, 1, liftOf(room).place.counter.top, true], title)
      assert.ok(liftOf(room).run.isShut, 'The flaps are shut again.')
      assert.deepEqual(check.stop().collisions, [], title)
    }
  }
  await room.close()
})

void test('both cases of a new long series come up with the lift, one after the other', async () => {
  const room = await createFilmRoom(60)
  await room.rest()
  const shelf = shelfOf(room, room.model.getSnapshot().shelves[0]?.name ?? '')
  const check = room.watch()
  assert.ok(await room.addFilm('Forty Winters', 40, shelf))
  const { lifted, loads } = await follow(room)
  assert.deepEqual([lifted, loads.size], [2, 2])
  assert.deepEqual(room.engine.field.places.filter(({ book }) => book.title === 'Forty Winters').map(({ book, row }) => [book.caseNumber, row]), [[0, shelf], [1, shelf]])
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

for (const [name, createRoom] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) void test(`a thing in the hand goes around the counter of the lift: ${name}`, async () => {
  const room = await createRoom(300)
  await room.rest()
  const { counter } = liftOf(room).place
  const { field } = room.engine
  const check = room.watch()
  const player = createPlayer(room, 300)
  const { x, y } = room.screen((counter.left + counter.right) / 2, counter.top - 90, counter.front)
  const seen = field.visible.filter(({ mode, isAway, front, place }) => mode === 'shelf' && !isAway && place.area === 'bookcase' && front.top - front.bottom > 120)
    .map((item) => ({ item, at: room.screen((item.front.left + item.front.right) / 2, (item.front.bottom + item.front.top) / 2, field.ledgeOf(item.place).z) }))
    .filter(({ at }) => at.x > 20 && at.x < 1100 && at.y > 60 && at.y < 560)
    // The nearest ones come to the counter before they are in their lane.
    .sort((first, second) => Math.hypot(first.at.x - x, first.at.y - y) - Math.hypot(second.at.x - x, second.at.y - y))
  assert.ok(seen.length > 8)
  let held = 0
  for (const { at } of seen.filter((_, index) => index % 3 === 0).slice(0, 8)) {
    await player.move(at)
    await player.press()
    await player.move({ x: at.x + 12, y: at.y + 4 })
    // Fast and low into the counter, out at its side, and in again.
    for (const [to, seconds] of [[x - 200, 0.12], [x, 0.3], [x - 260, 0.3], [x, 0.4]] as const) {
      await player.move({ x: to, y })
      await room.run(seconds)
    }
    if (room.model.getSnapshot().heldItemId) held += 1
    await player.release()
    room.escape()
    await room.rest()
  }
  assert.ok(held > 3, `The reader took only ${String(held)} things.`)
  assert.ok((await room.rest()) < Infinity)
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

void test('one thing or a few from another device come up with the lift, and many come from the front', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const shelf = shelfOf(room, 'Shelf 3')
  let first = 0
  for (const [count, lifted] of [[1, 1], [3, 3], [4, 0]] as const) {
    const check = room.watch()
    const before = room.engine.field.places.length
    await room.addElsewhere(Array.from({ length: count }, () => isbnOf(400 + first++)), shelf)
    const ride = await follow(room)
    assert.equal(room.engine.field.places.length, before + count)
    assert.deepEqual([ride.lifted, ride.loads.size, ride.wasOpen], [lifted, lifted, lifted > 0], `${String(count)} books`)
    assert.ok(liftOf(room).run.isShut)
    assert.deepEqual(check.stop().collisions, [], `${String(count)} books`)
  }
  await room.close()
})

void test('a thing from another device waits for the open book and for the card', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const shelf = shelfOf(room, 'Shelf 3')
  const player = createPlayer(room, 300)
  const point = await player.book(0.4)
  assert.ok(point)
  await player.move(point)
  await player.press()
  await player.release()
  await room.rest()
  assert.ok(room.isReading)
  const check = room.watch()
  await room.addElsewhere([isbnOf(420)], shelf)
  await room.run(8)
  assert.ok(liftOf(room).run.isShut, 'The lift stays shut while a book is open.')
  assert.equal(newBooks(room).length, 0)
  assert.ok(!room.engine.motor.isMoving, 'The room rests while the thing waits.')
  await player.escape()
  assert.equal((await follow(room)).lifted, 1)
  await room.addList([], shelf)
  await room.addElsewhere([isbnOf(421)], null)
  await room.run(8)
  assert.ok(liftOf(room).run.isShut, 'The lift stays shut while a card is out.')
  await player.escape()
  assert.equal((await follow(room)).lifted, 1)
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

// The counter is under the last bay, and a label from the hand comes to its board in front of it.
for (const [name, createRoom] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) {
  void test(`a label and an old label arrive on every board above the counter, in the room of the ${name}`, async () => {
    const room = await createRoom(0)
    await room.rest()
    const player = createPlayer(room, 0)
    const { bays, opening, row, visibleRows } = room.engine.room
    const bay = bays.at(-1)
    assert.ok(bay)
    for (let board = 0; board < visibleRows; board++) for (const isOld of [false, true]) {
      const title = `${isOld ? 'an old label' : 'a label'} on board ${String(board)}`
      if (isOld) {
        room.removeLastShelf()
        assert.notEqual(await room.rest(), Infinity, 'the label goes to the ring')
      }
      const count = room.model.getSnapshot().shelves.length
      const start = await player.object(isOld ? 'old-labels' : `label ${room.model.getSnapshot().shelves[0]?.id ?? ''}`)
      assert.ok(start, title)
      const goal = room.screen((bay.left + bay.right) / 2, opening.top - (board + 0.5) * row, 0)
      await player.move(start)
      await player.press()
      for (let step = 1; step <= 8; step++) await player.move({ x: start.x + ((goal.x - start.x) * step) / 8, y: start.y + ((goal.y - start.y) * step) / 8 })
      // The old label leaves its case first.
      await player.wait(isOld ? 2.6 : 0.6)
      await player.release()
      assert.notEqual(await room.rest(), Infinity, title)
      assert.equal(room.model.getSnapshot().shelves.length, count + Number(isOld), title)
    }
    await room.close()
  })
}

void test('a thing in the first lane passes in front of the counter and its crank, in both rooms', async () => {
  for (const createRoom of [createHeadlessRoom, createFilmRoom]) {
    const room = await createRoom(0)
    const { counterFront } = room.engine.field
    assert.ok(counterFront > FRONT_MM && counterFront <= FRONT_MM + LANE_MM, String(counterFront))
    await room.close()
  }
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
