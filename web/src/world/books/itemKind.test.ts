import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const world = new URL('../', import.meta.url)
/**
 * The files of the kinds: the books, and the cans in `films/`. `materials/` has their shaders, and `papers/` draws the page of an open book. The other ones know a book for the
 * tests only, or for the ribbon and the crate.
 */
const OF_BOOKS = /^(rooms|materials|papers|films)\/|^books\/(books|book[A-Z]\w*|caseGeometry|coverPicture|frontMarks|paintSpine|drawTitle|FoldedNote|PulledBook|spread|spine\w+|silkGeometry|note\w+|rubbing|textFit)\.ts$|^(spineProbe|testHook)\.ts$/
/** An import of the code of a kind, a decision that depends on its name, or a decision that depends on the binding of a book. */
const ASKS = [/^import (?!type).*\/(books|bookGeometry|bookParts|bookStyle|caseGeometry|coverPicture|frontMarks|paintSpine|drawTitle|PulledBook|spineLayout)\.ts'/, /\bkind\.name\b\s*[!=]==/, /\bisBook\b/, /\bbindingOf\b/]

void test('nothing that draws or moves the items asks which kind they are', () => {
  const files = readdirSync(world, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.') && !OF_BOOKS.test(file))
  for (const needed of ['Engine.ts', 'books/ItemField.ts', 'books/ItemInstances.ts', 'books/Actor.ts', 'books/shuffle.ts', 'books/positions.ts']) assert.ok(files.includes(needed), needed)
  const found = files.flatMap((file) =>
    readFileSync(new URL(file, world), 'utf8')
      .split('\n')
      .flatMap((line, index) => (ASKS.some((ask) => ask.test(line)) ? [`${file}:${String(index + 1)} ${line.trim()}`] : [])),
  )
  assert.deepEqual(found, [], 'Put the difference into `ItemKind`, so the next kind can have another value.')
})
