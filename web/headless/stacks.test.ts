import assert from 'node:assert/strict'
import { test } from 'node:test'
import { positionOf } from '../src/world/books/positions.ts'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

async function layDown(room: HeadlessRoom, id: string) {
  const isLying = () => {
    const place = room.engine.field.placeOf(id)
    return place !== undefined && positionOf(place) === 'lying'
  }
  for (let count = 0; count < 3 && !isLying(); count++) {
    room.model.turn(id)
    await room.rest()
  }
  assert.ok(isLying(), `${id} lies.`)
}

/** The first books of four shelves: the first one lies, one stands, and the third one lies. Each shelf is on another board. */
const SHELVES = [
  ['item-375', 'item-376', 'item-377'],
  ['item-631', 'item-632', 'item-633'],
  ['item-833', 'item-838', 'item-847'],
  ['item-570', 'item-571', 'item-578'],
] as const

// The board closes the gap of the first book, so the third one slides while the first one is still in its row or goes onto it.
void test('a lying book slides beside the other books while the hand brings another one onto it', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const { engine, model } = room
  const { field } = engine
  for (const [first, between, last] of SHELVES) {
    engine.reveal(first)
    await room.rest()
    await layDown(room, first)
    await layDown(room, last)
    engine.reveal(last)
    await room.rest()
    const [own, target] = [field.placeOf(first), field.placeOf(last)]
    assert.ok(own && target && own.board === target.board, 'Both lie on one board.')
    const check = room.watch()
    model.pickUp(first)
    // The hand is over the other book before the room shows that it took the first one.
    const space = field.spaceOf(target)
    const hit = engine.locate((space.left + space.right) / 2, space.bottom + 60)
    assert.ok(hit)
    // The place in the library is the one without the book in the hand.
    const { left, right } = field.spaceOf(own)
    model.carryOver(hit.rowId, hit.board, hit.offsetMm - (right - left))
    await room.run(0.1)
    model.drop()
    assert.notEqual(await room.rest(), Infinity)
    assert.equal(field.placeOf(first)?.stack?.id, field.placeOf(last)?.stack?.id, 'The book lies on the other one.')
    assert.deepEqual(check.stop().collisions, [], `${first} goes past ${between} onto ${last}`)
  }
  await room.close()
})

// The room shows the refusal when the book is on the stack already. Nothing stands between the two, so the book could go straight to the side.
void test('a book that the server refuses comes out of its stack before it goes back to its place beside it', async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const { engine: { field }, engine, model } = room
  for (const [last, first] of SHELVES) {
    engine.reveal(first)
    await room.rest()
    await layDown(room, first)
    await layDown(room, last)
    engine.reveal(last)
    await room.rest()
    const before = field.placeOf(first)
    const target = field.placeOf(last)
    assert.ok(before && target)
    const check = room.watch()
    model.pickUp(first)
    await room.run(0.6)
    const space = field.spaceOf(field.placeOf(last) ?? target)
    const hit = engine.locate((space.left + space.right) / 2, space.bottom + 60)
    assert.ok(hit)
    model.carryOver(hit.rowId, hit.board, hit.offsetMm)
    await room.run(0.4)
    room.failNextChange()
    model.drop()
    assert.notEqual(await room.rest(), Infinity)
    assert.equal(field.placeOf(first)?.stack?.id, before.stack?.id, 'The book is back at its place.')
    assert.deepEqual(check.stop().collisions, [], `${first} leaves ${last}`)
  }
  await room.close()
})
