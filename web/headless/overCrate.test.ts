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
