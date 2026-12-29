import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HasNewLetter } from '../src/world/hasNewLetter.ts'
import type { HeadlessRoom } from './HeadlessRoom.ts'

const { createFilmRoom, createHeadlessRoom } = await import('./HeadlessRoom.ts')
const { allLetters, oneOf } = await import('../src/world/hasNewLetter.ts')

/** Tells the room about new letters. @returns the number of the texts and of the things that it drew again, and the most things in one frame */
async function bring({ engine, run }: HeadlessRoom, hasNew: HasNewLetter) {
  const [texts, prints] = [engine.atlas.painted, engine.builds]
  let most = 0
  engine.lettersChanged(hasNew)
  do {
    const before = engine.builds
    await run(0.05, 0.05)
    most = Math.max(most, engine.builds - before)
  } while (engine.motor.isMoving || engine.atlas.hasWork)
  return { texts: engine.atlas.painted - texts, prints: engine.builds - prints, most }
}

for (const [name, create] of Object.entries({ books: createHeadlessRoom, films: createFilmRoom })) {
  void test(`${name}: new letters that no text in the room has draw nothing again`, async () => {
    const room = await create(400)
    await room.rest()
    assert.deepEqual(await bring(room, oneOf('ქარი')), { texts: 0, prints: 0, most: 0 })
  })

  void test(`${name}: new letters draw only the texts again that have one of them`, async () => {
    const room = await create(400)
    await room.rest()
    const title = room.engine.atlas.books[0]?.title ?? ''
    const count = room.engine.atlas.books.filter((book) => book.title === title).length
    assert.ok(count > 0)
    assert.deepEqual(await bring(room, (...texts) => texts.includes(title)), { texts: count, prints: 0, most: 0 })
  })

  void test(`${name}: the first letters of all fonts draw each text again, and a frame has one thing at most`, async () => {
    const room = await create(400)
    await room.rest()
    const { length } = room.engine.atlas.books
    const { texts, prints, most } = await bring(room, allLetters)
    assert.ok(texts >= length, `${String(texts)} of ${String(length)} texts`)
    assert.ok(prints > 5, `${String(prints)} things`)
    assert.equal(most, 1)
  })
}

void test('the name of a shelf with a new letter draws only the labels again', async () => {
  const room = await createHeadlessRoom(400)
  await room.rest()
  const { labels } = room.engine.objects
  const [name] = labels.texts.filter(Boolean)
  assert.ok(name)
  assert.deepEqual(await bring(room, (...texts) => texts.some((text) => text === name)), { texts: 0, prints: 1, most: 1 })
})
