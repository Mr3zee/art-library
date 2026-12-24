import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BookSize } from '../src/world/objects/crateLayout.ts'
import './fakeBrowser.ts'

const { tokens } = await import('../src/design/design.ts')
const { createRoom } = await import('../src/world/room.ts')
const { CRATE, fitsInCrate, isCrateFull, isWide, planCrate } = await import('../src/world/objects/crateLayout.ts')
const { crateSpace } = await import('../src/world/objects/CrateObject.ts')

const room = createRoom({ bays: 2, boardMm: 420, visibleBoards: 2, spaceMm: 286, cartBoardMm: 180 }, tokens)
const space = crateSpace(room)
const book = (thicknessMm: number, heightMm = 200, widthMm = 130): BookSize => ({ thicknessMm, heightMm, widthMm })
/** Puts equal books into an empty crate until one doesn't fit. */
const fill = (each: BookSize) => {
  const books: BookSize[] = []
  while (books.length < 100 && fitsInCrate(books, each, space)) books.push(each)
  return books
}

void test('seven books of a usual thickness fit, and the eighth one does not', () => {
  assert.equal(fill(book(22)).length, 7)
})

void test('the thinnest books fill the crate completely, and then it is full', () => {
  const books = fill(book(6))
  assert.ok(books.length >= 24, String(books.length))
  assert.ok(isCrateFull(books, space))
  assert.ok(!isCrateFull(books.slice(1), space))
})

void test('the widest and thickest book fits alone, between the posts', () => {
  const widest = book(80, 280, 300)
  assert.ok(isWide(widest))
  assert.ok(fitsInCrate([], widest, space))
  const [x = 0] = planCrate([widest], space).places
  assert.ok(x + 80 <= tokens['size.crate-width'] / 2 - CRATE.board - CRATE.post)
})

void test('the oldest book is on the right, no two books overlap, and a book that leaves lets the newer ones close up', () => {
  const books = [book(30), book(12), book(25, 240), book(18)]
  const { places } = planCrate(books, space)
  places.forEach((x, index) => {
    if (index > 0) assert.ok(x + (books[index]?.thicknessMm ?? 0) < (places[index - 1] ?? 0))
  })
  const rest = planCrate(books.toSpliced(1, 1), space).places
  assert.equal(rest[0], places[0])
  assert.ok((rest[1] ?? 0) > (places[2] ?? 0))
})

void test('a book that is higher than the lever does not go to the left end', () => {
  const inside = [book(60), book(60)]
  assert.ok(fitsInCrate(inside, book(38, 180), space))
  assert.ok(!fitsInCrate(inside, book(38, 280), space))
})
