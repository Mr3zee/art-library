import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPlayer } from './play.ts'
import { createFilmRoom, createHeadlessRoom } from './HeadlessRoom.ts'

for (const [name, create] of [['books', createHeadlessRoom], ['films', createFilmRoom]] as const) for (const thing of ['label', 'old-labels', 'duster'] as const) {
  void test(`the hand keeps a thing in front of the shade of the lamp: ${name}, ${thing}`, async () => {
    const room = await create(0)
    await room.rest()
    if (thing === 'old-labels') {
      room.removeLastShelf()
      await room.rest()
    }
    const player = createPlayer(room, 0)
    const from = await player.object(thing === 'label' ? `label ${room.model.getSnapshot().shelves[0]?.id ?? ''}` : thing)
    assert.ok(from)
    const { lamp } = room.engine.room
    await player.move(from)
    await player.press()
    // The duster comes with a click, and the hand pulls a label.
    if (thing === 'duster') await player.release()
    else await player.move({ x: from.x - 30, y: from.y - 20 })
    await player.wait(2)
    const check = room.watch()
    for (const across of [-60, -30, 0, 30, 60]) for (const above of [-20, 0, 20, 40]) {
      await player.move(room.screen(lamp.x + across, lamp.rim + above, 0))
      await player.wait(0.4)
    }
    assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
    await room.close()
  })
}
