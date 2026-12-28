import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'

// The foot of a book follows the hand, and its back swings down while it falls. The two books here are among the deepest ones.
void test('a book that swings in the hand stays over the floor with its lowest corner', async () => {
  const room = await createHeadlessRoom(0)
  await room.rest()
  const { field } = room.engine
  const player = createPlayer(room, 0)
  for (const itemId of ['item-72', 'item-75']) {
    for (const steps of [6, 14, 20]) {
      const book = field.visible.find(({ mode, place }) => mode === 'shelf' && place.book.itemId === itemId)
      assert.ok(book)
      const { left, right, bottom, top } = book.front
      const from = room.screen((left + right) / 2, (bottom + top) / 2, field.ledgeOf(book.place).z)
      const check = room.watch()
      await player.move(from)
      await player.press()
      await player.move({ x: from.x + 10, y: from.y + 5 })
      await room.run(0.5)
      assert.equal(room.model.getSnapshot().heldItemId, itemId)
      // The hand goes down to the floor and to the right.
      for (let step = 1; step <= steps; step++) await player.move({ x: from.x + (400 * step) / steps, y: from.y + ((640 - from.y) * step) / steps })
      await room.run(0.5)
      await player.escape()
      await player.release()
      assert.notEqual(await room.rest(), Infinity)
      assert.deepEqual(check.stop().collisions, [], `${itemId} in ${String(steps)} steps`)
    }
  }
  await room.close()
})
