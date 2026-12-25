import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPlayer } from './play.ts'
import { createHeadlessRoom } from './HeadlessRoom.ts'

for (const wait of [0, 0.02]) {
  void test(`a label from the hand goes in front of the crate and back to its shelf, ${wait === 0 ? 'fast' : 'slowly'}`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    const player = createPlayer(room, 0)
    const shelf = room.model.getSnapshot().shelves[0]
    const [label, crate] = [await player.object(`label ${shelf?.id ?? ''}`), await player.object('crate')]
    assert.ok(label && crate)
    const check = room.watch()
    await player.move(label)
    await player.press()
    for (let step = 1; step <= 8; step++) {
      await player.move({ x: label.x + ((crate.x - label.x) * step) / 8, y: label.y + ((crate.y - label.y) * step) / 8 })
      if (wait > 0) await player.wait(wait)
    }
    await player.wait(0.6)
    await player.release()
    assert.notEqual(await room.rest(), Infinity)
    assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
    await room.close()
  })
}
