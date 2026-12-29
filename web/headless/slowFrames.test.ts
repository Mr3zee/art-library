import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HeadlessRoom } from './HeadlessRoom.ts'

const { createFilmRoom, createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { allLetters } = await import('../src/world/hasNewLetter.ts')
const { isWhole } = await import('../src/world/objects/wheelPlan.ts')

/** The times of a frame on slow computers, in seconds. The motor splits each of them into steps. */
const SLOW_FRAMES = [0.05, 0.1, 0.2]
const MANY = 400
const ROOMS = { books: createHeadlessRoom, films: createFilmRoom }
/** The times of a press in a frame. */
const PARTS = 12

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

for (const [id, create] of Object.entries(ROOMS)) for (const frame of SLOW_FRAMES) {
  const name = `${id}, with frames of ${String(frame * 1000)} ms`

  void test(`${name}, the texts of the spines go to the graphics card one time in a frame`, async () => {
    const room = await create(MANY)
    const { engine } = room
    await room.rest()
    const { atlas } = engine
    const paint = atlas.paint.bind(atlas)
    const times = new Map<number, number>()
    atlas.paint = (seconds) => {
      times.set(engine.motor.frame, (times.get(engine.motor.frame) ?? 0) + 1)
      return paint(seconds)
    }
    // All texts are missing, as after a far travel.
    engine.lettersChanged(allLetters)
    await draw(room, frame, () => undefined)
    assert.ok(times.size > 1, 'No frame draws a text.')
    assert.equal(Math.max(...times.values()), 1)
    assert.ok(!atlas.hasUrgentWork, 'A text is missing.')
  })

  void test(`${name}, a picture shows the wheel at each tray where its things change`, async () => {
    const room = await create(MANY)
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

  void test(`${name}, a picture shows the stamp on the paper with its print`, async () => {
    const room = await createHeadlessRoom(0)
    await room.rest()
    const { stamp, motor } = room.engine
    let prints = 0
    stamp.listen(() => undefined, () => { prints++ })
    // A press can come at any time of a frame.
    for (let part = 1; part <= PARTS; part++) {
      stamp.press(400, 300, 2)
      // The first frame after a rest is a fast one.
      await room.run(0.001)
      await room.run(0.001, (frame * part) / PARTS)
      while (prints < part) {
        assert.ok(motor.isMoving)
        await room.run(0.001, frame)
      }
      const { height } = Reflect.get(stamp, 'now') as { height: number }
      assert.equal(height, 0, `The stamp is ${height.toFixed(1)} mm over its print.`)
      await room.rest()
    }
    await room.close()
  })

  void test(`${name}, a picture shows the wheel at each tray that gets empty when the reader leaves`, async () => {
    const room = await create(MANY)
    await room.rest()
    const wheel = watchWheel(room)
    room.engine.setAway(true)
    await draw(room, frame, wheel.look)
    assert.ok(wheel.changes > 0)
    await room.close()
  })
}
