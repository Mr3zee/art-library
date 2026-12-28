import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HeadlessRoom } from './HeadlessRoom.ts'

const { createHeadlessRoom } = await import('./HeadlessRoom.ts')
type Model = HeadlessRoom['model']

/** The tray that gets too many books, and the far one where the reader puts a book. */
const [FULL, FAR] = [1, 12]

const traysOf = (model: Model) => new Map(model.getSnapshot().cart.books.map(({ book, board }) => [book.itemId, board]))

/** Takes a book of the shelves that can go to the start of a tray, and holds it there. */
function hold(model: Model, tray: number, but?: string): string {
  const { shelves, cart } = model.getSnapshot()
  for (const { book: { itemId } } of shelves.flatMap(({ books }) => books)) {
    if (itemId === but) continue
    model.pickUp(itemId)
    model.carryOver(cart.id, tray, 0)
    if (!model.getSnapshot().isRefused) return itemId
    model.putBack()
  }
  return assert.fail('No book can go to the wheel.')
}

/** Another hand puts books at the start of the full tray until one sends things to the next tray. The room didn't see this last drop yet. @returns these things */
async function overfill(room: HeadlessRoom, other: Model, held?: string): Promise<string[]> {
  for (let count = 0; count < 8; count++) {
    const before = traysOf(other)
    hold(other, FULL, held)
    other.drop()
    const crossed = [...traysOf(other)].filter(([itemId, tray]) => before.get(itemId) === FULL && tray === FULL + 1).map(([itemId]) => itemId)
    if (crossed.length > 0) return crossed
    assert.notEqual(await room.rest(), Infinity)
  }
  return assert.fail('No thing goes to the next tray.')
}

for (const isNewTray of [false, true]) {
  void test(`a book lands on a far tray while the last things of a full tray go to ${isNewTray ? 'a new one' : 'the next one'}, and the room rests with each thing at its place`, async () => {
    const room = await createHeadlessRoom(2000)
    const { model, engine } = room
    await room.rest()
    const other = await room.otherHand()
    if (!isNewTray) {
      await overfill(room, other)
      assert.notEqual(await room.rest(), Infinity)
    }
    const check = room.watch()
    const { boards } = model.getSnapshot().cart
    const held = hold(model, FAR)
    await room.run(3)
    const crossed = await overfill(room, other, held)
    // The two drops are one change for the room.
    model.carryOver(model.getSnapshot().cart.id, FAR, 0)
    model.drop()
    assert.equal(model.getSnapshot().cart.boards, isNewTray ? boards + 1 : boards)
    let wasInFront = false
    for (let time = 0; time < 12; time += 0.1) {
      await room.run(0.1)
      const { cart } = engine.travels
      const place = engine.field.placeOf(held)
      wasInFront ||= !cart.isMoving && place?.area === 'cart' && place.board >= cart.shelf && place.board <= cart.shelf + 1
    }
    assert.notEqual(await room.rest(30), Infinity, 'The wheel turns between the two places for good.')
    assert.ok(wasInFront, 'The reader sees the tray of the book.')
    const trays = traysOf(model)
    assert.equal(trays.get(held), FAR)
    for (const itemId of [held, ...crossed]) assert.deepEqual([engine.field.placeOf(itemId)?.area, engine.field.placeOf(itemId)?.board], ['cart', trays.get(itemId)])
    assert.deepEqual(check.stop().collisions, [])
    other.close()
    await room.close()
  })
}
