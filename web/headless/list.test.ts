import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isbnOf } from '../scale/stress.ts'
import { createHeadlessRoom } from './HeadlessRoom.ts'

const BOOKS = 80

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
