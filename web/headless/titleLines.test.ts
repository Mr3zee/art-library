import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import type { BookcaseView, BookView } from 'art-library-client'
import table from '../src/world/books/bookLetters.json' with { type: 'json' }
import { createFilmRoom, createHeadlessRoom, type HeadlessRoom } from './HeadlessRoom.ts'

const { titleOf } = await import('../src/world/films/paintBand.ts')
const { sizeFromFont } = await import('../src/world/films/bandLetters.ts')
const { toCapitals } = await import('../src/texts/Formats.ts')
const { tokens } = await import('../src/design/design.ts')
const { placeLines } = await import('../src/world/books/paintSpine.ts')
const { layOutSpine } = await import('../src/world/books/spineLayout.ts')
const { setSizes } = await import('../src/world/letters.ts')

/** The fonts of the app have all letters of this text. The system gives the other ones, so their lines can differ. */
const isOwn = (text: string) => sizeFromFont('Oswald Variable', toCapitals(text)) !== null

/** Compares the lines of all titles of the demo with a stored list, which has them as a Mac shows them. */
function compare(name: string, room: HeadlessRoom, linesOf: (book: BookView) => string[]) {
  const list = new URL(name, import.meta.url)
  const { shelves, cart } = Reflect.get(room.engine, 'whole') as BookcaseView
  const own = [...shelves.flatMap((shelf) => shelf.books), ...cart.books].map(({ book }) => book).filter((book) => !book.case && isOwn([book.title, ...book.authors].join(' ')))
  assert.ok(own.length > 20, String(own.length))
  const lines: unknown = Object.fromEntries(own.map((book) => [`${book.title} (${String(book.thicknessMm)} mm)`, linesOf(book)]).sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)))
  if (process.env['WRITE_LINES']) writeFileSync(list, `${JSON.stringify(lines, null, 1)}\n`)
  assert.deepEqual(lines, JSON.parse(readFileSync(list, 'utf8')), 'If the new lines are right, make the list again with WRITE_LINES=1.')
}

void test('the titles of the demo have the same lines on the cans of every system', async () => {
  const room = await createFilmRoom(0)
  compare('bandLines.json', room, (film) => titleOf(film).lines)
  await room.close()
})

void test('the titles of the demo have the same lines on the books of every system', async () => {
  setSizes(table)
  const room = await createHeadlessRoom(0)
  compare('bookLines.json', room, (book) => placeLines(book, layOutSpine(book, tokens)).map(({ text }) => text))
  await room.close()
})
