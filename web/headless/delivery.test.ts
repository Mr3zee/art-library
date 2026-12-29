import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BufferGeometry, Mesh as MeshOf, Object3D } from 'three'
import { isbnOf } from '../scale/stress.ts'
import type { HeadlessRoom } from './HeadlessRoom.ts'

const { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial } = await import('three')
const { SOLID } = await import('../src/world/solidMarks.ts')
const { BACK_SHADE, outOfView, TROLLEY } = await import('../src/world/objects/trolleyPlan.ts')
const { PART } = await import('../src/world/objects/trolleyForm.ts')
const { createHeadlessRoom } = await import('./HeadlessRoom.ts')

/** The times of a frame, in seconds. The motor splits the long ones of a slow computer into steps. */
const FRAMES = [1 / 60, 0.05, 0.1, 0.2]
const isbns = (count: number) => Array.from({ length: count }, (_, index) => isbnOf(index))

const trolleyOf = ({ engine }: HeadlessRoom) => {
  const { trolley } = engine.objects
  assert.ok(trolley, 'The room has no trolley.')
  return trolley
}

/** Runs the room until `isDone`. */
async function until(room: HeadlessRoom, what: string, isDone: () => boolean, frame?: number, look: () => void = () => undefined) {
  for (let time = 0; time < 120; time += frame ?? 0.05) {
    if (isDone()) return
    await room.run(frame ?? 0.05, frame)
    look()
  }
  assert.fail(`After two minutes: ${what}`)
}

/** A room that never rests draws frames forever. */
async function comesToRest(room: HeadlessRoom) {
  assert.notEqual(await room.rest(), Infinity, 'The room does not come to rest.')
}

/** A list of the reader, with its card on the bookcase. */
async function ordered(count: number, books = 60) {
  const room = await createHeadlessRoom(books)
  await comesToRest(room)
  room.deliveryModel.order(isbns(count).join('\n'))
  await until(room, 'no card', () => room.engine.objects.delivery?.isThere === true)
  return room
}

/** The trolley stands with its first load. */
async function called(count: number, books?: number) {
  const room = await ordered(count, books)
  room.deliveryModel.open()
  await until(room, 'no trolley', () => room.engine.objects.trolley?.isHere === true)
  await comesToRest(room)
  return room
}

/** Two shelves of the left bay: the one behind the trolley, and the one above it. */
function shelvesOf(room: HeadlessRoom) {
  const { shelves } = room.model.getSnapshot()
  const { bays, opening } = room.engine.room
  const spots = shelves.flatMap((shelf) => {
    const spot = room.engine.labelSpot(shelf.id)?.box.min
    return spot && spot.x < (bays[0]?.right ?? 0) ? [{ shelf, y: spot.y }] : []
  }).filter(({ y }) => y > opening.bottom - 60).sort((a, b) => a.y - b.y)
  const [covered, free] = [spots[0]?.shelf, spots[1]?.shelf]
  assert.ok(free && covered)
  return { free, covered }
}

const solid = (check: ReturnType<HeadlessRoom['watch']>) => {
  const { collisions, samples } = check.stop()
  assert.ok(samples > 20, 'The check saw nothing.')
  assert.deepEqual(collisions.map(({ first, second, depth, phases }) => `${first} | ${second}: ${depth.toFixed(1)} mm, ${phases}`), [])
}

const isOnShelf = (room: HeadlessRoom, itemId: string) => room.engine.field.places.some(({ book, area }) => book.itemId === itemId && area === 'bookcase')

void test('the card of a list comes, falls onto the empty trolley, and leaves with it', async () => {
  const room = await createHeadlessRoom(60)
  await comesToRest(room)
  const check = room.watch()
  room.addList(isbns(3), shelvesOf(room).free.id)
  const seen = new Set<string>()
  // The card comes into the room with the first list.
  const { objects } = room.engine
  await until(room, 'the card is still here', () => seen.has('down') && objects.delivery?.isAtRest === true, undefined, () => { if (objects.delivery) seen.add(String(Reflect.get(objects.delivery, 'stay'))) })
  for (const stay of ['coming', 'there', 'falling', 'down']) assert.ok(seen.has(stay), `The card was never "${stay}".`)
  assert.ok(trolleyOf(room).isAway)
  solid(check)
  await room.close()
})

void test('the hand takes a book from the deck to a free shelf and to the one behind the trolley', async () => {
  const room = await called(6)
  const { free, covered } = shelvesOf(room)
  const check = room.watch()
  for (const goal of [free, covered]) {
    const [itemId] = room.engine.field.waiting
    assert.ok(itemId)
    room.model.pickUp(itemId)
    // The string opens first.
    await until(room, 'the book is still on the deck', () => !room.engine.field.waiting.includes(itemId))
    await comesToRest(room)
    room.model.carryOver(goal.id, 0, 0)
    await comesToRest(room)
    room.model.drop()
    await until(room, `the book has no place on "${goal.name}"`, () => isOnShelf(room, itemId) && !room.engine.hasWaitingChange && trolleyOf(room).isHere)
    await comesToRest(room)
  }
  assert.equal(room.engine.field.waiting.length, 4)
  solid(check)
  await room.close()
})

void test('the load of the trolley is not in the row of the shelf behind it', async () => {
  const room = await called(14)
  const { covered } = shelvesOf(room)
  const { field } = room.engine
  const [first] = field.waiting
  assert.ok(first)
  room.deliveryModel.take(first, covered.id, 0)
  await until(room, 'the book has no place', () => isOnShelf(room, first) && trolleyOf(room).isHere)
  await comesToRest(room)
  assert.ok(field.waiting.length > 0)
  const board = field.placeOf(first)
  assert.ok(board)
  const rowOf = Reflect.get(field, 'rowOf') as (place: typeof board) => { book: { owner: { mode: string } | null } }[]
  const modes = rowOf.call(field, board).map(({ book }) => book.owner?.mode)
  assert.ok(modes.length > 0)
  assert.deepEqual(modes.filter((mode) => mode !== 'shelf'), [])
  await room.close()
})

void test('a book of the shelf behind the trolley comes to the reader, and then the trolley stands there again', async () => {
  const room = await called(7)
  const { covered } = shelvesOf(room)
  const moved = room.engine.field.waiting.slice(0, 5)
  for (const [index, itemId] of moved.entries()) {
    room.deliveryModel.take(itemId, covered.id, index)
    await until(room, 'the book has no place', () => isOnShelf(room, itemId) && trolleyOf(room).isHere)
    await comesToRest(room)
  }
  const { place } = trolleyOf(room)
  const xOf = (itemId: string) => room.engine.field.placeOf(itemId)?.x ?? 0
  const behind = moved.filter((itemId) => xOf(itemId) > place.x)
  const [beside] = moved.filter((itemId) => xOf(itemId) + 60 < place.x)
  assert.ok(behind[0], 'No book is behind the trolley.')
  const check = room.watch()
  for (const itemId of [behind[0], ...(beside ? [beside] : [])]) {
    room.openBook(itemId)
    await until(room, 'the book is not open', () => room.engine.pulled.awayId === itemId)
    assert.equal(trolleyOf(room).isAway, itemId === behind[0])
    await comesToRest(room)
    room.closeBook()
    await until(room, 'the trolley does not come back', () => room.engine.pulled.awayId === null && trolleyOf(room).isHere)
    await comesToRest(room)
  }
  assert.equal(room.engine.field.waiting.length, 2)
  solid(check)
  await room.close()
})

for (const kind of ['a label', 'an old label'] as const) void test(`the delivery card and the trolley wait for ${kind} in the hand`, async () => {
  const room = await createHeadlessRoom(60)
  room.removeLastShelf()
  await comesToRest(room)
  const { free } = shelvesOf(room)
  const { labels, oldLabels } = room.engine.objects
  const { bookcase, opening } = room.engine.room
  const check = room.watch()
  // Low in front of the left bay, where the card and the trolley pass.
  const [x, y] = [bookcase.left + 200, opening.bottom + 40]
  const hold = () => {
    if (kind === 'a label') labels.drag(free.id, x, y - labels.group.matrixWorld.elements[13])
    else oldLabels.drag({ x, y })
  }
  const release = () => { (kind === 'a label' ? labels : oldLabels).release() }
  hold()
  room.deliveryModel.order(isbns(7).join('\n'))
  await room.run(6)
  assert.notEqual(room.engine.objects.delivery?.isOnWay, true)
  assert.notEqual(room.engine.objects.delivery?.isThere, true)
  release()
  await until(room, 'no card', () => room.engine.objects.delivery?.isThere === true)
  hold()
  room.deliveryModel.open()
  await room.run(6)
  assert.notEqual(room.engine.objects.trolley?.isAway, false)
  release()
  await until(room, 'no trolley', () => room.engine.objects.trolley?.isHere === true)
  await comesToRest(room)
  solid(check)
  await room.close()
})

void test('the trolley gives way to the label behind it, and comes back after it', async () => {
  const room = await called(7)
  const { engine } = room
  const { labels } = engine.objects
  const { covered, free } = shelvesOf(room)
  let count = 0
  engine.bringLabelNear(free.id, () => { count++ })
  assert.equal(count, 1, 'The label above the trolley does not wait.')
  engine.bringLabelNear(covered.id, () => { count++; labels.hide([covered.id]) })
  assert.equal(count, 1, 'The label came through the trolley.')
  await until(room, 'the label does not come', () => count === 2)
  assert.ok(trolleyOf(room).isAway)
  // The reader writes for a while.
  await comesToRest(room)
  await room.run(3)
  assert.ok(trolleyOf(room).isAway, 'The trolley is in the way of the label.')
  labels.hide([])
  await until(room, 'the trolley does not come back', () => trolleyOf(room).isHere)
  await comesToRest(room)
  await room.close()
})

void test('the labels behind the trolley move only while it is out of the way', async () => {
  const room = await called(7)
  const { covered, free } = shelvesOf(room)
  const check = room.watch()
  let wasAway = false
  room.moveShelf(covered.id, room.model.getSnapshot().shelves.findIndex(({ id }) => id === free.id))
  for (let time = 0; time < 20; time += 0.05) {
    await room.run(0.05)
    wasAway ||= trolleyOf(room).isAway
  }
  await until(room, 'the trolley does not come back', () => trolleyOf(room).isHere)
  await comesToRest(room)
  assert.ok(wasAway)
  solid(check)
  await room.close()
})

void test('a thing in the hand passes in front of all parts of the trolley', async () => {
  const room = await called(7)
  const parts = new Box3()
  trolleyOf(room).group.traverse((part) => { if (part instanceof Mesh && part.userData[SOLID]) parts.expandByObject(part, true) })
  assert.ok(parts.max.z > TROLLEY.front, 'The check saw no part in front of the deck.')
  assert.ok(parts.max.z <= TROLLEY.reach - 2, `A part comes to ${parts.max.z.toFixed(1)} mm.`)
  const { place } = trolleyOf(room)
  assert.ok(room.engine.field.clearAt(place.x, place.x + TROLLEY.width, place.floor) >= TROLLEY.reach)
  await room.close()
})

void test('the check for contacts has the things that come after the room', async () => {
  const room = await createHeadlessRoom(60)
  await comesToRest(room)
  const touches = () => check.stop().collisions.filter(({ first, second }) => [first, second].includes('trolley'))
  let check = room.watch()
  assert.deepEqual(touches(), [])
  room.deliveryModel.order(isbns(3).join('\n'))
  await until(room, 'no card', () => room.engine.objects.delivery?.isThere === true)
  room.deliveryModel.open()
  await until(room, 'no trolley', () => trolleyOf(room).isHere)
  await comesToRest(room)
  // The room never does this: a board is in the high back.
  check = room.watch()
  const { place } = trolleyOf(room)
  const sheet = new Mesh(new BoxGeometry(60, 20, 4), new MeshBasicMaterial())
  sheet.userData[SOLID] = true
  const group = new Group().add(sheet)
  group.position.set(place.x + 300, place.top + 200, TROLLEY.sheet.z)
  room.engine.root.add(group)
  room.engine.extras.set('board', { group, kind: 'mover', dispose: () => undefined })
  // The room is at rest, so the test makes the frames.
  for (let frame = 0; frame < 3; frame++) room.engine.tick(1 / 60)
  assert.equal(touches().length, 1)
  room.engine.extras.delete('board')
  group.removeFromParent()
  await room.close()
})

void test('the head of a book under the pointer goes back into its row before the trolley is in front of it', async () => {
  const room = await ordered(7, 2000)
  const { engine } = room
  const left = engine.room.bays[0]?.right ?? 0
  const books = engine.field.places.filter(({ area, board, x }) => area === 'bookcase' && board === 1 && x < left).map(({ book }) => book.itemId)
  assert.ok(books.length > 3, 'The shelf behind the trolley has too few books for the test.')
  const check = room.watch()
  for (const itemId of [books[0], books.at(-1)]) {
    assert.ok(itemId)
    engine.field.hover(itemId)
    await room.run(1)
    room.deliveryModel.open()
    await until(room, 'no trolley', () => engine.objects.trolley?.isHere === true)
    await comesToRest(room)
    room.deliveryModel.later()
    await until(room, 'the trolley is still here', () => trolleyOf(room).isAway)
    await comesToRest(room)
  }
  solid(check)
  await room.close()
})

void test('the pointer takes no book through the high back of the trolley', async () => {
  const room = await called(7)
  const { covered } = shelvesOf(room)
  // The first books of the load go, so the pointer sees the back in their space.
  const moved = room.engine.field.waiting.slice(0, 5)
  for (const [index, itemId] of moved.entries()) {
    room.deliveryModel.take(itemId, covered.id, index)
    await until(room, 'the book has no place', () => isOnShelf(room, itemId) && trolleyOf(room).isHere)
    await comesToRest(room)
  }
  const { engine } = room
  /** The items at points all over the back, where no other book is in front of it. */
  const found = () => {
    const { place } = trolleyOf(room)
    const { sheet } = TROLLEY
    return Array.from({ length: 400 }, (_, index) => {
      const at = engine.project(place.x + sheet.left + 4 + ((index % 20) / 19) * (sheet.right - sheet.left - 8), place.top + 4 + (Math.floor(index / 20) / 19) * (sheet.high - 8), sheet.z + sheet.thick)
      const target = engine.pick(at.x / window.innerWidth, at.y / window.innerHeight)
      return target?.kind === 'book' ? target.place.book.itemId : null
    }).filter((each) => each !== null)
  }
  const load = new Set(engine.field.waiting)
  assert.ok(found().some((each) => load.has(each)), 'The pointer finds no book of the load.')
  assert.deepEqual(found().filter((each) => !load.has(each)), [])
  room.deliveryModel.later()
  await until(room, 'the trolley is still here', () => trolleyOf(room).isAway)
  await comesToRest(room)
  assert.ok(found().some((each) => moved.includes(each)), 'The test looks past the covered book.')
  await room.close()
})

void test('"Later" sends the trolley away with its books, and "Bring them back" gives the reader the complete list again', async () => {
  const room = await called(20)
  const load = room.engine.field.waiting.length
  assert.ok(load < 20, 'The list needs two trips.')
  room.deliveryModel.later()
  await until(room, 'the trolley is still here', () => trolleyOf(room).isAway && room.engine.objects.delivery?.isAtRest === true)
  assert.equal(room.model.getSnapshot().shelves.flatMap(({ books }) => books).some(({ book }) => room.engine.field.waiting.includes(book.itemId)), false)
  room.deliveryModel.open()
  await until(room, 'the trolley does not come', () => trolleyOf(room).isHere)
  room.deliveryModel.takeAllToWishlist()
  await until(room, 'books are on the trolley', () => room.porter?.isEmpty === true)
  room.deliveryModel.bringBack()
  await until(room, 'the books do not come back', () => trolleyOf(room).isHere && room.engine.field.waiting.length === load)
  assert.equal(room.deliveryModel.getSnapshot().slip?.canBringBack, 0)
  await room.close()
})

for (const [name, books, shelfOf] of [
  ['the shelf behind the trolley', 60, (room: HeadlessRoom) => shelvesOf(room).covered.id],
  ['a shelf of another bay', 300, (room: HeadlessRoom) => room.model.getSnapshot().shelves[5]?.id ?? ''],
  // The bookcase has another plan without the books, so a door behind the trolley turns too.
  ['a shelf that moves a door', 300, (room: HeadlessRoom) => room.model.getSnapshot().shelves[6]?.id ?? ''],
] as const) for (const count of [6, 10, 14]) {
  void test(`${String(count)} books come back from ${name}, and the trolley has its first load again`, async () => {
    const room = await called(count, books)
    const load = room.engine.field.waiting
    room.deliveryModel.takeAllToShelf(shelfOf(room))
    await until(room, 'books are on the trolley', () => room.porter?.isEmpty === true)
    await comesToRest(room)
    const check = room.watch()
    room.deliveryModel.bringBack()
    await until(room, 'the books do not come back', () => trolleyOf(room).isHere && room.engine.field.waiting.length >= load.length)
    await comesToRest(room)
    solid(check)
    assert.deepEqual([...room.engine.field.waiting].sort(), [...load].sort())
    await room.close()
  })
}

void test('nothing of a delivery is in the room before the graphics card has it', async () => {
  const room = await createHeadlessRoom(60)
  await comesToRest(room)
  const seen = new Set<string>()
  const look = () => {
    const { delivery, trolley } = room.engine.objects
    if (delivery?.group.visible) {
      seen.add('card')
      assert.ok(trolley?.prepareCard(), 'The card came too early.')
    }
    if (trolley?.group.visible) {
      seen.add('trolley')
      assert.ok(trolley.prepare(), 'The trolley came too early.')
    }
  }
  room.deliveryModel.order(isbns(14).join('\n'))
  await until(room, 'no card', () => room.engine.objects.delivery?.isThere === true, 1 / 60, look)
  room.deliveryModel.open()
  await until(room, 'no trolley', () => room.engine.objects.trolley?.isHere === true, 1 / 60, look)
  assert.deepEqual([...seen], ['card', 'trolley'])
  await room.close()
})

/** The shades of the trolley that a reader sees. */
function shadesOf({ engine }: HeadlessRoom): number {
  let count = 0
  const { trolley } = engine.objects
  ;(trolley?.group as Object3D | undefined)?.traverseVisible((object) => {
    if (trolley?.group.visible && object instanceof Mesh && (object as MeshOf).material === engine.materials.shade) count++
  })
  return count
}

void test('the painted shades of the trolley come and go with it', async () => {
  const room = await ordered(2)
  assert.equal(shadesOf(room), 0)
  room.deliveryModel.open()
  await until(room, 'no trolley', () => room.engine.objects.trolley?.isHere === true)
  assert.equal(shadesOf(room), 1)
  room.deliveryModel.later()
  await until(room, 'the trolley is still here', () => trolleyOf(room).isAway)
  assert.equal(shadesOf(room), 0)
  await room.close()
})

for (const frame of FRAMES) void test(`with frames of ${String(Math.round(frame * 1000))} ms, a load changes only out of the view, and a picture shows each load at rest`, async () => {
  const room = await ordered(20)
  const { cart } = room.model.getSnapshot()
  const picture = () => {
    const { trolley } = room.engine.objects
    return { load: [...room.engine.field.waiting], isHidden: !trolley || trolley.isAway || trolley.shift <= outOfView(trolley.place, trolley.views()) + 0.01, isHere: trolley?.isHere === true }
  }
  let before = picture()
  let [loads, shown] = [0, 0]
  const look = () => {
    const now = picture()
    if (now.load.some((itemId) => !before.load.includes(itemId))) {
      loads++
      assert.ok(now.isHidden, 'New books appear on a trolley in the view.')
    }
    if (now.isHere && !before.isHere) {
      shown++
      assert.deepEqual(now.load, before.load, 'A book left before a picture showed the trolley at its place.')
    }
    before = now
  }
  room.deliveryModel.open()
  await until(room, 'no trolley', () => room.engine.objects.trolley?.isHere === true, frame, look)
  room.deliveryModel.takeAllToWishlist()
  await until(room, 'books are on the trolley', () => room.porter?.isEmpty === true, frame, look)
  assert.equal(loads, 2)
  assert.ok(shown >= 2)
  assert.equal(room.engine.field.places.filter(({ area }) => area === 'cart').length, cart.books.length + 20)
  await room.close()
})

/** The points of the string around a bundle, from the left end of the deck, from its top, and from its front. */
function stringOf(room: HeadlessRoom, bundle: number) {
  const parts = Reflect.get(trolleyOf(room), 'parts') as { geometry: BufferGeometry; parts: { range: { start: number; end: number } }[] }
  const position = parts.geometry.getAttribute('position')
  const { start, end } = parts.parts[PART.strings + bundle]?.range ?? { start: 0, end: 0 }
  return Array.from({ length: end - start }, (_, index) => ({ x: position.getX(start + index), y: position.getY(start + index) - TROLLEY.high, z: position.getZ(start + index) - TROLLEY.front }))
}

void test('an open string hangs over the front of the deck, beside the word and the label', async () => {
  for (const count of [2, 14]) {
    const room = await called(count)
    const { bows } = trolleyOf(room)
    bows.forEach((side) => { trolleyOf(room).untie(side) })
    await comesToRest(room)
    for (const bundle of bows.keys()) {
      const points = stringOf(room, bundle)
      assert.ok(points.every(({ x, y, z }) => [x, y, z].every(Number.isFinite)))
      // Nothing of it is in the deck, in the air, or in the way of a thing in the hand.
      // The edge of the deck is cut by 1.4 mm.
      const isInDeck = (y: number, z: number) => Math.max(y, z, (y + z + 1.4) / Math.SQRT2) < -0.3
      assert.deepEqual(points.filter(({ y, z }) => isInDeck(y, z) || y > 3 || z > TROLLEY.reach - TROLLEY.front), [])
      const hanging = points.filter(({ y, z }) => y < -3 && z > 0)
      assert.ok(Math.min(0, ...hanging.map(({ y }) => y)) < -15, `The string of bundle ${String(bundle)} doesn't hang.`)
      const { label, stencil } = TROLLEY
      for (const { left, width } of [{ left: label.left - 2.2, width: label.width + 4.4 }, stencil]) assert.deepEqual(hanging.filter(({ x }) => x > left && x < left + width), [])
    }
    await room.close()
  }
})

void test('the label of the trolley says what is on the deck, also after "All to the wheel" and "Bring them back"', async () => {
  const room = await called(4)
  const trolley = trolleyOf(room)
  assert.equal(trolley.label, '4 books, all here')
  room.deliveryModel.takeAllToWishlist()
  await until(room, 'the deck is not empty', () => room.engine.field.waiting.length === 0 && trolley.label !== '4 books, all here')
  await comesToRest(room)
  assert.ok(trolley.isHere)
  assert.equal(trolley.label, 'All in place')
  room.deliveryModel.bringBack()
  await until(room, 'the books are not back', () => room.engine.field.waiting.length === 4)
  await comesToRest(room)
  assert.equal(trolley.label, '4 books, all here')
  await room.close()
})

void test('the trolley leaves the view with its shade on the bookcase, in each window', () => {
  for (const view of [{ x: 600, width: 1500, distance: 1900 }, { x: 200, width: 390, distance: 1800 }, { x: 900, width: 2600, distance: 2100 }]) {
    const end = 100 + TROLLEY.width + BACK_SHADE.around + outOfView({ x: 100 }, [view])
    const edge = view.x - (view.width / 2) * (1 - BACK_SHADE.z / view.distance)
    assert.ok(end <= edge + 1e-6, `${(end - edge).toFixed(1)} mm of the shade are in the view, and it vanishes there.`)
  }
})
