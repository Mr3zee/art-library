import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Rack } from '../src/world/books/racks.ts'
import type { HeadlessRoom } from './HeadlessRoom.ts'
import { playRounds } from './play.ts'

const [LEDGE_MM, REACH_MM] = [276, 381]

/** The boards of the cart stand far in front of the bookcase. The things of the wishlist must find their ways around each other there too. */
function deepen({ engine, model }: HeadlessRoom) {
  const { field, room: { cart } } = engine
  const arrange = field.arrange.bind(field)
  field.arrange = (arrangement, density) => {
    const flat = arrangement.racks.cart
    const deep: Rack = {
      rows: flat.rows,
      opening: flat.opening,
      reach: { left: cart.left, right: Infinity, front: REACH_MM },
      ledgeAt: (board, position) => ({ y: flat.ledgeAt(board, position).y, z: LEDGE_MM }),
      boardAt: (place, position) => flat.boardAt(place, position),
      nearAt: (position) => flat.nearAt(position),
      viewAt: (position) => flat.viewAt(position),
    }
    arrange({ ...arrangement, racks: { ...arrangement.racks, cart: deep } }, density)
  }
  engine.arrange(model.getSnapshot())
  // A scroll puts each book on its board again.
  for (const position of [1, 0]) field.scroll('cart', position, 0)
}

// In each of these rounds, a book has another place than the one where it was on its way to: the server refused the first one.
for (const { books, seed, rounds, haste } of [{ books: 0, seed: 9, rounds: 2, haste: 0 }, { books: 0, seed: 3, rounds: 4 }, { books: 2000, seed: 7, rounds: 5 }]) {
  void test(`nothing passes through a book when one piece of furniture has deep boards: library ${String(books)}, seed ${String(seed)}`, async () => {
    let depths: number[] = []
    const change = (room: HeadlessRoom) => {
      deepen(room)
      depths = room.engine.field.visible.filter(({ place }) => place.area === 'cart').map(({ pose }) => pose.z)
    }
    assert.deepEqual((await playRounds({ books, seed, rounds, change, ...(haste !== undefined && { haste }) })).problems, [])
    assert.ok(depths.length > 0 && depths.every((depth) => depth > LEDGE_MM - 20), depths.join())
  })
}
