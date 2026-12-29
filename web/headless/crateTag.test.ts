import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'
import { createPlayer } from './play.ts'

const { behindBooks } = await import('../src/world/papers/stripRect.ts')

// In the middle of its turn, an edge of the crate's tag stands higher than the crate. So the tag starts only when no book is on its way over the edge.

/** The start of the second motion after the first one, in seconds. Without the rule, the two meet at one of these times or more. */
const [EARLY, LATE] = [[0, 0.05, 0.1, 0.15], [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1]] as const

/** The crated book behind the middle of the tag. */
function bookBehindTag({ engine: { field, objects: { crate } } }: HeadlessRoom) {
  const { left, right } = crate.tagRegion
  const crated = field.visible.filter(({ mode, isKept }) => mode === 'crate' && isKept)
  const distances = crated.map(({ pose, place: { book } }) => Math.abs(pose.x + book.thicknessMm / 2 - (left + right) / 2))
  const index = distances.indexOf(Math.min(...distances))
  const itemId = crated[index]?.place.book.itemId
  assert.ok(itemId, 'A book is behind the tag.')
  return { itemId, share: (index + 0.5) / crated.length }
}

async function watchTurns(delays: readonly number[], act: (room: HeadlessRoom, delay: number, turnTag: () => void) => Promise<void>) {
  const room = await createHeadlessRoom(0, 8)
  const { crate } = room.engine.objects
  await room.rest()
  for (const delay of delays) {
    const { itemId } = bookBehindTag(room)
    const check = room.watch()
    // The tag says that a book doesn't fit.
    await act(room, delay, () => { crate.refuse({ case: null }) })
    assert.notEqual(await room.rest(), Infinity)
    crate.refuse(null)
    await room.rest()
    assert.deepEqual(check.stop().collisions, [], `after ${String(delay)} s`)
    if (room.engine.field.placeOf(itemId)) room.crateModel.put(itemId)
    await room.rest()
  }
  await room.close()
}

/** Takes the book behind the tag to the shelves on the left. @returns the player, who still holds it */
async function pullOut(room: HeadlessRoom, steps: number) {
  const player = createPlayer(room, 0)
  const from = await player.crated(bookBehindTag(room).share)
  assert.ok(from)
  await player.move(from)
  await player.press()
  for (let step = 1; step <= steps; step++) await player.move({ x: from.x - (step * 360) / steps, y: from.y - (step * 150) / steps })
  assert.ok(room.model.getSnapshot().heldItemId, 'The hand has the book.')
  return player
}

void test('the tag waits while the hand brings a book out, also after a turn just before it', () =>
  watchTurns(LATE, async (room, delay, turnTag) => {
    turnTag()
    await room.run(delay)
    const player = await pullOut(room, 6)
    await room.run(0.5)
    await player.release()
  }))

void test('the tag waits while a book that the hand let go at once comes out of the crate', () =>
  watchTurns(LATE, async (room, delay, turnTag) => {
    turnTag()
    await room.run(delay)
    await (await pullOut(room, 2)).release()
  }))

void test('the tag waits while a book comes out over the edge of the crate', () =>
  watchTurns(EARLY, async (room, delay, turnTag) => {
    const player = await pullOut(room, 6)
    await room.run(delay)
    turnTag()
    await room.run(0.5)
    await player.release()
  }))

void test('the tag waits while a book goes into the crate', () =>
  watchTurns([0, 0.1, 0.2, 0.3, 0.4, 0.5], async (room, delay, turnTag) => {
    // The hand brings the book back to the place behind the tag.
    const { itemId } = bookBehindTag(room)
    const player = await pullOut(room, 6)
    await player.release()
    await room.rest()
    const { model, crateModel, engine: { objects: { crate } } } = room
    const over = room.screen((crate.tagRegion.left + crate.tagRegion.right) / 2, crate.raisedTag.top + 20, 200)
    model.pickUp(itemId)
    await player.move(over)
    await room.run(1)
    turnTag()
    await room.run(delay)
    crateModel.put(itemId)
    model.putBack()
  }))

void test('the tag of the crate waits until the strip of paper is home', async () => {
  const room = await createHeadlessRoom(0, 4)
  const { engine } = room
  const { crate } = engine.objects
  await room.rest()
  const rect = { left: 700, top: 300, width: 212, height: 140 }
  const strip = engine.papers.add({ element: document.createElement('div'), rect, unit: 1, z: 1200, home: () => behindBooks(engine, null, rect, 1200, 400), parts: [], dispose: () => undefined })
  strip.open()
  await room.rest()
  const words = crate.tagWords
  const way = { isHome: false }
  strip.close(() => {
    way.isHome = true
    engine.papers.remove(strip)
  })
  crate.refuse({ case: null })
  while (!way.isHome) {
    assert.equal(crate.tagWords, words)
    await room.run(1 / 60)
  }
  await room.rest()
  assert.notEqual(crate.tagWords, words)
  await room.close()
})
