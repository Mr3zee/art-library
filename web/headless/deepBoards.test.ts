import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HeadlessRoom } from './HeadlessRoom.ts'
import { playRounds } from './play.ts'

// In each of these rounds, a book has another place than the one where it was on its way to: the server refused the first one. The trays of the
// reading wheel stand far in front of the bookcase, so the book must find its way around the other ones there.
for (const { books, seed, rounds, haste } of [{ books: 0, seed: 9, rounds: 2, haste: 0 }, { books: 0, seed: 3, rounds: 4 }, { books: 2000, seed: 7, rounds: 5 }]) {
  void test(`nothing passes through a book on its way to a deep tray: library ${String(books)}, seed ${String(seed)}`, async () => {
    let depths: number[] = []
    const change = ({ engine: { field, room: { wheel } } }: HeadlessRoom) => {
      assert.ok(wheel)
      depths = field.visible.filter(({ place }) => place.area === 'cart').map(({ pose }) => pose.z - wheel.axle.z)
    }
    assert.deepEqual((await playRounds({ books, seed, rounds, change, ...(haste !== undefined && { haste }) })).problems, [])
    assert.ok(depths.length > 0 && depths.every((depth) => depth > 150), depths.join())
  })
}
