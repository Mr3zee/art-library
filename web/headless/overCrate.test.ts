import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPlayer } from './play.ts'
import { createFilmRoom, createHeadlessRoom } from './HeadlessRoom.ts'

/** More things than fit into the crate, so it is full, and some of them are tall. */
const MANY = 1000

for (const [name, create] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) void test(`the ring and an old label go over the tall things in a full crate: ${name}`, async () => {
  const room = await create(0, MANY)
  await room.rest()
  const player = createPlayer(room, 0)
  const contactsOf = async (act: () => Promise<void> | void) => {
    const check = room.watch()
    await act()
    assert.notEqual(await room.rest(), Infinity)
    return check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`)
  }
  assert.deepEqual(await contactsOf(() => { room.removeLastShelf() }), [], 'the ring comes with the label')
  const ring = await player.object('old-labels')
  assert.ok(ring)
  assert.deepEqual(await contactsOf(async () => {
    await player.move(ring)
    await player.press()
    await player.move({ x: ring.x - 40, y: ring.y - 30 })
    await player.wait(2)
    await player.move({ x: ring.x + 5, y: ring.y })
    await player.wait(1)
    await player.release()
  }), [], 'the hand takes the label from the ring and lets it go back')
  await room.close()
})

for (const [name, create] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) void test(`an old label that the hand takes down in front of the crate comes out before it goes down: ${name}`, async () => {
  const room = await create(300)
  room.removeLastShelf()
  await room.rest()
  const player = createPlayer(room, 300, name === 'films')
  const [ring, { cart }] = [await player.object('old-labels'), room.engine.room]
  assert.ok(ring)
  const check = room.watch()
  await player.move(ring)
  await player.press()
  await player.move({ x: ring.x + 14, y: ring.y - 12 })
  await player.wait(0.8)
  await player.move(room.screen((cart.left + cart.right) / 2, 90, 0))
  // The label first leaves its case.
  await player.wait(3)
  await player.release()
  await player.escape()
  await room.rest()
  assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
  await room.close()
})
