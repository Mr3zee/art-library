import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFilmRoom, createHeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'

for (const [name, create] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) void test(`the lift stays shut while the hand holds an old label, and then the new thing comes: ${name}`, async () => {
  const room = await create(300)
  room.removeLastShelf()
  await room.rest()
  const player = createPlayer(room, 300, name === 'films')
  const { room: { cart }, objects: { lift, oldLabels } } = room.engine
  const ring = await player.object('old-labels')
  assert.ok(ring)
  const check = room.watch()
  await player.move(ring)
  await player.press()
  await player.move(room.screen((cart.left + cart.right) / 2, 300, 0))
  await player.wait(3)
  assert.ok(oldLabels.isInWay)
  await player.add(1, 'shelf')
  for (let time = 0; time < 3; time += 0.1) {
    await player.wait(0.1)
    assert.ok(lift.run.isShut, 'The lift opens behind the label.')
  }
  await player.release()
  let hasOpened = false
  for (let time = 0; time < 12; time += 0.1) {
    await player.wait(0.1)
    hasOpened ||= !lift.run.isShut
  }
  assert.ok(hasOpened, 'The new thing does not come.')
  assert.notEqual(await room.rest(), Infinity)
  assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
  await room.close()
})

for (const [name, create] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) void test(`doors, papers, letters and the books of the rows wait while the hand holds an old label: ${name}`, async () => {
  const room = await create(300)
  room.removeLastShelf()
  await room.rest()
  const player = createPlayer(room, 300, name === 'films')
  const { room: { cart }, objects, papers, field } = room.engine
  // Only the room of the books has the address book and the letters.
  const gates = [
    ['the doors', () => objects.doors.canTurn(true)],
    ['the papers', () => papers.isFrontFree()],
    ['the books of the rows', () => field.areLabelsStill()],
    ...(name === 'books' ? [['the letters', () => objects.addressBook?.canLeave()] as const] : []),
  ] as const
  const open = () => gates.filter(([, isOpen]) => isOpen()).map(([what]) => what)
  const all = gates.map(([what]) => what)
  assert.deepEqual(open(), all)
  const ring = await player.object('old-labels')
  assert.ok(ring)
  await player.move(ring)
  await player.press()
  await player.move(room.screen((cart.left + cart.right) / 2, 300, 0))
  await player.wait(3)
  assert.deepEqual(open(), [])
  await player.release()
  await room.rest()
  assert.deepEqual(open(), all)
  await room.close()
})

for (const [name, create] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) void test(`a shelf takes an old label from the hand while a new thing is in the lift: the shelf comes first, then the thing, and the room rests: ${name}`, async () => {
  const room = await create(300)
  room.removeLastShelf()
  await room.rest()
  const player = createPlayer(room, 300, name === 'films')
  const { lift } = room.engine.objects
  const count = room.model.getSnapshot().shelves.length
  const ring = await player.object('old-labels')
  assert.ok(ring)
  const check = room.watch()
  await player.move(ring)
  await player.press()
  const { left, right, top } = lift.region
  await player.move(room.screen((left + right) / 2, top + 20, 0))
  await player.wait(3)
  await player.add(1, 'shelf')
  await player.wait(1)
  assert.ok(lift.run.load !== null, 'Nothing is in the lift.')
  await player.release()
  let hasOpened = false
  for (let time = 0; time < 20; time += 0.05) {
    await player.wait(0.05)
    hasOpened ||= !lift.run.isShut
  }
  assert.notEqual(await room.rest(), Infinity)
  assert.equal(room.model.getSnapshot().shelves.length, count + 1)
  assert.ok(hasOpened, 'The new thing does not come.')
  assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
  await room.close()
})

void test('an old label on its way to the wheel comes out in front of the counter of the lift', async () => {
  const room = await createFilmRoom(300)
  room.removeLastShelf()
  await room.rest()
  const player = createPlayer(room, 300, true)
  const { room: { cart, floor }, objects: { lift } } = room.engine
  const ring = await player.object('old-labels')
  assert.ok(ring)
  const check = room.watch()
  await player.move(ring)
  await player.press()
  await player.move(room.screen(lift.region.left + 100, 550, 0))
  await player.wait(3)
  await player.move(room.screen((cart.left + cart.right) / 2, floor + 50, 0))
  await player.wait(2)
  await player.release()
  assert.notEqual(await room.rest(), Infinity)
  assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
  await room.close()
})

for (const [name, create] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) void test(`an old label goes back past the counter of the lift, and a fast hand doesn't swing it into the floor: ${name}`, async () => {
  const room = await create(300)
  room.removeLastShelf()
  await room.rest()
  const player = createPlayer(room, 300, name === 'films')
  const { room: { bookcase, cart, floor, opening } } = room.engine
  const ring = await player.object('old-labels')
  assert.ok(ring)
  const check = room.watch()
  const contacts = () => check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`)
  await player.move(ring)
  await player.press()
  await player.move(room.screen(cart.left - 60, opening.top, 0))
  await player.wait(3)
  await player.move(room.screen(cart.left - 40, floor, 0))
  await player.wait(1)
  // From here, the counter is between the label and its case.
  await player.move(room.screen(bookcase.left + 60, 400, 0))
  await player.wait(1)
  await player.move(room.screen(bookcase.left + 60, 150, 0))
  await player.wait(1)
  await player.release()
  assert.notEqual(await room.rest(), Infinity)
  assert.deepEqual(contacts(), [])
  await room.close()
})
