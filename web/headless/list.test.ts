import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isbnOf } from '../scale/stress.ts'
import { createHeadlessRoom } from './HeadlessRoom.ts'

const BOOKS = 80
const COUNT = 200
/** The seconds until the room rests after a list for this shelf. They are a tenth above the measured time: 129 s and 165 s. */
const LISTS = [['Shelf 3', 142], ['Shelf 20', 182]] as const

// These books need more boards than the window shows, so the shelves move while earlier books are on their way.
void test('the shelves follow a long list, so each of its books comes out of the drawer', async () => {
  const room = await createHeadlessRoom(2000)
  await room.rest()
  const { field } = room.engine
  const show = field.onEmerge
  const seen: boolean[] = []
  field.onEmerge = (place, isMany) => {
    const isShown = show(place, isMany)
    seen.push(isShown)
    return isShown
  }
  const shelf = room.model.getSnapshot().shelves.find(({ name }) => name === 'Shelf 3')
  assert.ok(shelf)
  const check = room.watch()
  await room.addList(Array.from({ length: BOOKS }, (_, index) => isbnOf(index)), shelf.id)
  for (let time = 0; time < 120 && seen.length < BOOKS; time++) await room.run(1)
  assert.notEqual(await room.rest(), Infinity)
  assert.deepEqual(seen, Array.from({ length: BOOKS }, () => true))
  assert.deepEqual(check.stop().collisions, [])
  await room.close()
})

for (const [shelf, most] of LISTS) void test(`a list of ${String(COUNT)} new books for ${shelf} comes to rest in ${String(most)} seconds, and no book passes through another thing`, async () => {
  const room = await createHeadlessRoom(2000)
  await room.rest()
  const { field } = room.engine
  const before = field.places.length
  const goal = room.model.getSnapshot().shelves.find(({ name }) => name === shelf)
  assert.ok(goal)
  const check = room.watch()
  await room.addList(Array.from({ length: COUNT }, (_, index) => isbnOf(index)), goal.id)
  const start = 5
  await room.run(start)
  assert.ok(field.hasQueue, 'The list starts.')
  const seconds = await room.rest(most - start)
  assert.notEqual(seconds, Infinity, `After ${String(most)} seconds, books are still in the drawer or on their way.`)
  assert.equal(field.places.length, before + COUNT)
  assert.deepEqual(check.stop().collisions.map(({ first, second, depth, phases }) => `${first} | ${second}: ${depth.toFixed(1)} mm, ${phases}`), [])
  await room.close()
})
