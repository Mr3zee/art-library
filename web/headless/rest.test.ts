import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isbnOf } from '../scale/stress.ts'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

/** A window of 1150 × 650 shows two boards of the bookcase. */
const LAST_IN_VIEW = 1

/** The first book of a board of the bookcase, or of a tray of the wheel. */
function bookOn({ engine }: HeadlessRoom, board: number, area: 'bookcase' | 'cart' = 'bookcase'): string {
  const place = engine.field.places.find((each) => each.area === area && each.board === board)
  assert.ok(place)
  return place.book.itemId
}

/** Ends the round, and checks that the room rests with each book at its place in the library. */
async function checkRest(room: HeadlessRoom, check: ReturnType<HeadlessRoom['watch']>, ids: readonly string[]) {
  assert.notEqual(await room.rest(), Infinity, 'The room never comes to rest.')
  assert.deepEqual(check.stop().collisions, [])
  for (const id of ids) {
    const place = room.engine.field.placeOf(id)
    assert.ok(place, `${id} is on a board.`)
    assert.equal(place.board, room.engine.wantedBoardOf(id))
    assert.ok(room.engine.field.isOnBoard(id))
  }
}

/** A book of the last visible board that goes to a hidden board when it turns. */
const TURNED = 'item-218'

void test('a dropped book and a turned one each get the shelves in the view, also while a list comes', async () => {
  const room = await createHeadlessRoom(2000)
  await room.rest()
  const { model, engine } = room
  const dropped = bookOn(room, 0)
  assert.equal(engine.field.placeOf(TURNED)?.board, LAST_IN_VIEW)
  // The turned book starts on its way in the change that gives it the hidden board.
  let isSeen: boolean | null = null
  const { field } = engine
  const arrange = field.arrange.bind(field)
  field.arrange = (...change) => {
    arrange(...change)
    if (field.placeOf(TURNED)?.board !== LAST_IN_VIEW) isSeen ??= field.isInView(TURNED)
  }
  const check = room.watch()
  const [shelf] = model.getSnapshot().shelves
  assert.ok(shelf)
  await room.addList([0, 1, 2].map(isbnOf), shelf.id)
  model.pickUp(dropped)
  await room.run(0.05)
  model.putBack()
  await room.run(0.05)
  model.turn(TURNED)
  await room.run(0.02)
  const board = engine.wantedBoardOf(TURNED)
  assert.ok(board !== undefined && board > LAST_IN_VIEW, 'The turned book goes to a hidden board.')
  await checkRest(room, check, [dropped, TURNED])
  assert.equal(isSeen, true, 'The shelves follow the turned book, so the reader sees where it goes.')
  await room.close()
})

void test('a book from the hand lands in the view when another one goes to a hidden board in the same change', async () => {
  const room = await createHeadlessRoom(2000)
  await room.rest()
  const { model } = room
  const dropped = bookOn(room, 0)
  const check = room.watch()
  model.pickUp(dropped)
  await room.run(0.6)
  model.putBack()
  model.turn(TURNED)
  await checkRest(room, check, [dropped, TURNED])
  await room.close()
})

for (const area of ['bookcase', 'cart'] as const) {
  void test(`books for ${area === 'cart' ? 'trays of the wheel' : 'shelves'} that are far from each other leave the crate one after the other`, async () => {
    const room = await createHeadlessRoom(2000)
    await room.rest()
    const { crateModel, engine } = room
    const ids = [0, 9, 4].map((board) => bookOn(room, board, area))
    for (const id of ids) {
      crateModel.put(id)
      assert.notEqual(await room.rest(), Infinity)
    }
    const landed: string[] = []
    const check = room.watch()
    const { onLanded } = engine.field
    engine.field.onLanded = (id) => {
      onLanded(id)
      if (!ids.includes(id)) return
      assert.ok(engine.field.isInView(id), `The reader sees how ${id} lands.`)
      landed.push(id)
    }
    // One answer of the server can bring all of them back, for example when it refused them.
    for (const id of ids) crateModel.takeBack(id)
    await checkRest(room, check, ids)
    assert.deepEqual([...landed].sort(), [...ids].sort())
    await room.close()
  })
}
