import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HeadlessRoom } from './HeadlessRoom.ts'

const { createHeadlessRoom } = await import('./HeadlessRoom.ts')

const FRAME = 1 / 60
type Trays = Map<string, number>

const traysOf = ({ model }: HeadlessRoom): Trays => new Map(model.getSnapshot().cart.books.map(({ book, board }) => [book.itemId, board]))
const on = (trays: Trays, tray: number) => [...trays].filter(([, board]) => board === tray).map(([itemId]) => itemId)
/** The things that the room shows on a tray. */
const shownOn = ({ engine }: HeadlessRoom, ids: readonly string[], tray: number) => ids.filter((itemId) => {
  const place = engine.field.placeOf(itemId)
  return place?.area === 'cart' && place.board === tray
})

/** Puts the first unread book of a shelf at the start of a tray, and calls `look` for each picture until nothing moves. */
async function put(room: HeadlessRoom, tray: number, look: () => void): Promise<string> {
  const { model, engine } = room
  const { shelves, cart } = model.getSnapshot()
  const itemId = shelves[0]?.books.map(({ book }) => book.itemId).find((each) => {
    model.pickUp(each)
    model.carryOver(cart.id, tray, 0)
    if (!model.getSnapshot().isRefused) return true
    model.putBack()
    return false
  })
  assert.ok(itemId !== undefined, 'the reader has read all books of the shelf')
  await room.run(1)
  model.drop()
  for (let time = 0; time < 20 && (time < 1 || engine.motor.isMoving || engine.hasWaitingChange); time += FRAME) {
    await room.run(FRAME)
    look()
  }
  return itemId
}

void test('a new tray comes to the wheel behind the front ones, and only the last books of the full tray cross', async () => {
  const room = await createHeadlessRoom(400)
  const { travels } = room.engine
  const turn = () => travels.cart.position / room.engine.room.row
  await room.rest()
  const seen = new Set<string>()
  // The first books cross to the next tray, until this one is full too.
  for (let count = 0; count < 8 && seen.size === 0; count++) {
    const before = traysOf(room)
    const ids = [...before.keys()]
    const shown = () => new Map([0, 1, 2].map((tray) => [tray, shownOn(room, ids, tray).join()]))
    let last = shown()
    const itemId = await put(room, 0, () => {
      const now = shown()
      // A whole load gets another tray only while the wheel stands still with the first tray below.
      if (on(before, 1).join() === now.get(2) && last.get(2) !== now.get(2)) {
        assert.deepEqual([now.get(0), now.get(1), turn()], [on(before, 0).join(), '', -1])
        seen.add('new tray')
      }
      // The empty tray comes to the front, and then a book crosses to it.
      if (last.get(1) === '' && now.get(1) !== '') {
        assert.deepEqual([turn(), travels.cart.isMoving], [0, false])
        seen.add('crossing')
      }
      last = now
    })
    const after = traysOf(room)
    assert.equal(after.get(itemId), 0)
    const crossed = on(before, 0).filter((each) => after.get(each) !== 0)
    assert.deepEqual(crossed, on(before, 0).slice(on(before, 0).length - crossed.length))
    const isNew = seen.has('new tray')
    const own = isNew ? [] : on(before, 1)
    assert.deepEqual(on(after, 1), [...crossed, ...own])
    for (const tray of [2, 3]) assert.deepEqual(on(after, isNew ? tray + 1 : tray), on(before, tray))
    assert.deepEqual([shownOn(room, [itemId, ...ids], 0), shownOn(room, ids, 1)], [on(after, 0), on(after, 1)])
    assert.notEqual(await room.rest(), Infinity)
  }
  assert.deepEqual([...seen], ['new tray', 'crossing'])
  await room.close()
})
