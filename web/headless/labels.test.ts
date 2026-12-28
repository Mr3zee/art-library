import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPlayer } from './play.ts'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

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

/** The hand carries a thing of the wall or of the shelves to the middle of the wheel, holds it there, brings it back to `end`, and lets it go. */
async function carryToWheel(room: HeadlessRoom, name: string, wait: number) {
  const player = createPlayer(room, 0)
  const thing = await player.object(name)
  assert.ok(thing, name)
  const { cart, wheel } = room.engine.room
  assert.ok(wheel)
  const goal = room.screen((cart.left + cart.right) / 2, wheel.axle.y, 0)
  await player.move(thing)
  await player.press()
  for (const [from, to] of [[thing, goal], [goal, thing]] as const) {
    for (let step = 1; step <= 8; step++) {
      await player.move({ x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 })
      if (wait > 0) await player.wait(wait)
    }
    // A label on the ring leaves its case first.
    await player.wait(2)
  }
  await player.release()
  assert.notEqual(await room.rest(), Infinity)
}

for (const wait of [0, 0.02]) {
  void test(`a label from the hand goes in front of the wheel and back to its shelf, ${wait === 0 ? 'fast' : 'slowly'}`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    const check = room.watch()
    await carryToWheel(room, `label ${room.model.getSnapshot().shelves[0]?.id ?? ''}`, wait)
    assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
    await room.close()
  })
  void test(`an old label from the ring goes in front of the wheel and back, ${wait === 0 ? 'fast' : 'slowly'}`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    room.removeLastShelf()
    await room.rest()
    const check = room.watch()
    await carryToWheel(room, 'old-labels', wait)
    assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [])
    await room.close()
  })
}

void test('an old label swings up level near the ring and goes back, and neither its case nor its card touches the wheel', async () => {
  const room = await createHeadlessRoom(0)
  const { engine } = room
  await room.rest()
  const ring = engine.objects.oldLabels
  for (const count of [1, 5, 10]) {
    const labels = Array.from({ length: count }, (_, index) => ({ id: String(index), name: `Label ${String(index)}` }))
    ring.setLabels(labels, engine.objects.spareLabel, false, null)
    await room.rest()
    // The first label is the newest one, and the last one hangs on the shortest twine.
    for (const id of new Set(['0', String(count - 1)])) {
      const check = room.watch()
      engine.lookAtRing(ring.middleOf(id))
      ring.setLabels(labels, engine.objects.spareLabel, true, null)
      ring.choose(id)
      ring.touch()
      assert.notEqual(await room.rest(), Infinity)
      engine.lookAtRing(null)
      ring.choose(null)
      ring.setLabels(labels, engine.objects.spareLabel, false, null)
      assert.notEqual(await room.rest(), Infinity)
      assert.deepEqual(check.stop().collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`), [], `${String(count)} labels, the label ${id}`)
    }
  }
  await room.close()
})
