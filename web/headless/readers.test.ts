import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'

async function giveAway(room: HeadlessRoom, share: number) {
  const player = createPlayer(room, 0)
  const [from, crate] = [await player.book(share), await player.object('crate')]
  if (!from || !crate) throw new Error('There is no book or no crate.')
  await player.move(from)
  await player.press()
  await player.move({ x: crate.x, y: crate.y - 60 })
  await player.wait(0.4)
  await player.release()
}

void test('the shelves of a reader leave completely before the library comes back, also with a book that the server refused to remove', async () => {
  const room = await createHeadlessRoom(0)
  await room.rest()
  const check = room.watch()
  room.failNextChange()
  await giveAway(room, 0.2)
  await room.changeReader(true)
  assert.notEqual(await room.rest(), Infinity)
  assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
  assert.equal(room.engine.field.visible.every(({ mode }) => mode === 'shelf'), true)
  await room.close()
})
