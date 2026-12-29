import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isbnOf } from '../scale/stress.ts'
import { createHeadlessRoom } from './HeadlessRoom.ts'

const isbns = (count: number) => Array.from({ length: count }, (_, index) => isbnOf(index))

/** The seconds until the trolley is gone after a list. */
const LISTS = [['Shelf 3', 20, 90], ['Shelf 20', 60, 200], ['cart', 60, 120]] as const

for (const [goal, count, most] of LISTS) void test(`the trolley brings a list of ${String(count)} books for "${goal}", and nothing passes through another thing`, async () => {
  const room = await createHeadlessRoom(300)
  await room.rest()
  const { field } = room.engine
  const { shelves, cart } = room.model.getSnapshot()
  const row = goal === 'cart' ? cart : shelves.find(({ name }) => name === goal)
  assert.ok(row)
  const before = field.places.length
  const check = room.watch()
  room.addList(isbns(count), row.id)
  let seconds = 0
  for (; seconds < most && !(room.porter && field.places.length === before + count && room.porter.isAway && !room.porter.hasWork); seconds++) await room.run(1)
  console.log(goal, count, seconds)
  assert.ok(seconds < most, `After ${String(most)} seconds, the trolley is still here, with ${String(field.places.length - before)} books in place.`)
  assert.notEqual(await room.rest(), Infinity)
  assert.deepEqual(check.stop().collisions.map(({ first, second, depth, phases }) => `${first} | ${second}: ${depth.toFixed(1)} mm, ${phases}`), [])
  await room.close()
})
