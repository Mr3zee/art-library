import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HeadlessRoom } from './HeadlessRoom.ts'

const { createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { isWhole } = await import('../src/world/objects/wheelPlan.ts')

/** The times of a frame on slow computers, in seconds. The motor splits each of them into steps. */
const SLOW_FRAMES = [0.05, 0.1, 0.2]
const MANY = 400

/** Draws slow frames until the room is at rest, and calls `look` for each picture. */
async function draw({ engine, run }: HeadlessRoom, frame: number, look: () => void) {
  let count = 0
  do {
    await run(frame, frame)
    look()
    assert.ok(++count < 2000, 'The room never comes to rest.')
  } while (engine.motor.isMoving || engine.hasWaitingChange)
}

/** Looks at the wheel in each picture: its things change only while a picture shows it at a whole tray. */
function watchWheel({ engine }: HeadlessRoom) {
  let position = 0
  const { field } = engine
  const scroll = field.scroll.bind(field)
  field.scroll = (...all) => {
    if (all[0] === 'cart') [, position] = all
    scroll(...all)
  }
  const picture = () => ({
    turn: position / engine.room.row,
    things: field.visible.filter(({ place, mode }) => place.area === 'cart' && mode === 'shelf').map(({ place }) => `${place.book.itemId} on ${String(place.board)}`).sort().join(),
  })
  let before = picture()
  let changes = 0
  return {
    look: () => {
      const now = picture()
      if (now.things !== before.things) {
        changes++
        assert.ok(isWhole(now.turn) || isWhole(before.turn), `The things change between the turns ${before.turn.toFixed(3)} and ${now.turn.toFixed(3)}.`)
      }
      before = now
    },
    get changes() { return changes },
  }
}

for (const frame of SLOW_FRAMES) {
  const name = `with frames of ${String(frame * 1000)} ms`

  void test(`${name}, a picture shows the wheel at each tray where its things change`, async () => {
    const room = await createHeadlessRoom(MANY)
    const { cart } = room.engine.travels
    await room.rest()
    const wheel = watchWheel(room)
    assert.ok(cart.lastShelf > 2)
    for (const shelf of [1, 0, cart.lastShelf, 0]) {
      cart.goTo(shelf)
      await draw(room, frame, wheel.look)
      assert.equal(cart.shelf, shelf)
    }
    // The crank turns the wheel without a stop.
    cart.drive(1)
    for (let count = 0; count < 20; count++) {
      await room.run(frame, frame)
      wheel.look()
    }
    cart.drive(0)
    await draw(room, frame, wheel.look)
    assert.ok(wheel.changes > 4, `The wheel changed its things ${String(wheel.changes)} times.`)
    await room.close()
  })

  void test(`${name}, a picture shows the wheel at each tray that gets empty when the reader leaves`, async () => {
    const room = await createHeadlessRoom(MANY)
    await room.rest()
    const wheel = watchWheel(room)
    room.engine.setAway(true)
    await draw(room, frame, wheel.look)
    assert.ok(wheel.changes > 0)
    await room.close()
  })
}
