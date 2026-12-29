import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import type { BookcaseView } from 'art-library-client'
import { createFilmRoom } from './HeadlessRoom.ts'

const { titleOf } = await import('../src/world/films/paintBand.ts')
const { sizeFromFont } = await import('../src/world/films/bandLetters.ts')
const { toCapitals } = await import('../src/texts/Formats.ts')

/** The titles of the demo with their lines on the cans, as a Mac shows them. */
const LIST = new URL('bandLines.json', import.meta.url)

void test('the titles of the demo have the same lines on every system', async () => {
  const room = await createFilmRoom(0)
  const { shelves, cart } = Reflect.get(room.engine, 'whole') as BookcaseView
  const films = [...shelves.flatMap((shelf) => shelf.books), ...cart.books].map(({ book }) => book).filter((book) => !book.case)
  // The system gives the other letters, so their lines can differ.
  const own = films.filter(({ title }) => sizeFromFont('Oswald Variable', toCapitals(title)))
  assert.ok(own.length > 20, String(own.length))
  const lines: unknown = Object.fromEntries(own.map((film) => [`${film.title} (${String(film.thicknessMm)} mm)`, titleOf(film).lines]).sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)))
  if (process.env['WRITE_LINES']) writeFileSync(LIST, `${JSON.stringify(lines, null, 1)}\n`)
  assert.deepEqual(lines, JSON.parse(readFileSync(LIST, 'utf8')), 'If the new lines are right, make the list again with WRITE_LINES=1.')
  await room.close()
})
