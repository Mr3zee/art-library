import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPlayer } from './play.ts'
import { createHeadlessRoom } from './HeadlessRoom.ts'

/** More than the longest way of a thing to the hand, in seconds. */
const MOST_SECONDS = 8

// A room that draws frames for a hand that is still costs a reader the battery.
void test('the room rests while the hand holds a thing still', async () => {
  const room = await createHeadlessRoom(0, 4)
  await room.rest()
  room.removeLastShelf()
  await room.rest()
  const player = createPlayer(room, 0)
  const { cart, wheel } = room.engine.room
  assert.ok(wheel)
  const overWheel = room.screen((cart.left + cart.right) / 2, wheel.axle.y, 0)
  const label = `label ${room.model.getSnapshot().shelves[0]?.id ?? ''}`
  const things = {
    'an old label': () => player.object('old-labels'),
    'a label': () => player.object(label),
    'the duster': () => player.object('duster'),
    'a book of a shelf': () => player.book(0.1),
    'a book of the crate': () => player.crated(0.1),
  }
  for (const [name, find] of Object.entries(things)) {
    const start = await find()
    assert.ok(start, name)
    await player.move(start)
    await player.press()
    for (const [place, to] of [['near its place', { x: start.x - 40, y: start.y - 30 }], ['at the wheel', overWheel], ['at its place', start]] as const) {
      await player.move({ x: (start.x + to.x) / 2, y: (start.y + to.y) / 2 })
      await player.move(to)
      assert.notEqual(await room.rest(MOST_SECONDS), Infinity, `${name} in the hand ${place}`)
    }
    await player.release()
    await player.escape()
    assert.notEqual(await room.rest(), Infinity, name)
  }
  await room.close()
})

/** The most that the hand moves a book to the front or to the back in one frame. The largest measured way is 36 mm. */
const MOST_FRAME_MM = 60

void test('a book in the hand goes back from the wheel in a motion, and not in one frame', async () => {
  const room = await createHeadlessRoom(0)
  await room.rest()
  const player = createPlayer(room, 0)
  const { cart, wheel } = room.engine.room
  assert.ok(wheel)
  const start = await player.book(0.1)
  assert.ok(start)
  const depth = () => room.engine.field.visible.find(({ mode }) => mode === 'hand')?.pose.z ?? 0
  await player.move(start)
  await player.press()
  await player.move({ x: start.x + 20, y: start.y - 10 })
  await room.run(1)
  const inLane = depth()
  await player.move(room.screen((cart.left + cart.right) / 2, wheel.axle.y, 0))
  await room.run(1)
  assert.ok(depth() > inLane + 100, 'The hand is in front of the wheel.')
  let [before, most] = [depth(), 0]
  room.send('pointermove', start.x, start.y, { buttons: 1 })
  for (let frame = 0; frame < 120; frame++) {
    await room.run(1 / 60)
    most = Math.max(most, Math.abs(depth() - before))
    before = depth()
  }
  assert.ok(Math.abs(depth() - inLane) < 2, 'The hand is in its first lane again.')
  assert.ok(most < MOST_FRAME_MM, `The book moved ${most.toFixed(0)} mm in one frame.`)
  await room.close()
})
