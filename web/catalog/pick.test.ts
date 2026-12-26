import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { inCrate, neighbors, oneWith, pickTogether, stackOf, titled, type ShownItem } from './pick.ts'

/** A can that stands on the upper board at this place. */
const can = (title: string, left: number, more: Partial<ShownItem> = {}): ShownItem => ({
  id: `id of ${title}`, title, kind: 'FILM', binding: 'CLOTH', board: 'bookcase 0', position: 'standing', left, right: left + 30, bottom: 100, top: 284, thickness: 30,
  hasRating: false, hasRibbon: false, seasons: 0, isFolded: false, ...more,
})
const lying = (title: string, bottom: number, more: Partial<ShownItem> = {}) => can(title, 200, { position: 'lying', right: 384, bottom, top: bottom + 30, ...more })
const titlesOf = (items: readonly ShownItem[]) => items.map(({ title }) => title)

void test('a title finds exactly one item', () => {
  const items = [can('A', 0), can('B', 30), can('B', 60)]
  assert.deepEqual(titlesOf(titled('A')(items)), ['A'])
  assert.throws(() => titled('C')(items), /The reader sees no item "C"/)
  assert.throws(() => titled('B')(items), /The reader sees 2 items "B"/)
})

void test('a property finds the first item, and its words are in the error', () => {
  const items = [can('A', 0), can('B', 30, { seasons: 10 }), can('C', 60, { seasons: 10 })]
  assert.deepEqual(titlesOf(oneWith('case with ten seasons', ({ seasons }) => seasons === 10)(items)), ['B'])
  assert.throws(() => oneWith('case with two seasons', ({ seasons }) => seasons === 2)(items), /sees no case with two seasons/)
})

void test('neighbors touch, stand on one board, and fulfill the condition together', () => {
  const pair = neighbors(2, 'two cans', () => true)
  assert.deepEqual(titlesOf(pair([can('A', 0), can('B', 30)])), ['A', 'B'])
  assert.deepEqual(titlesOf(pair([can('A', 0), can('B', 90), can('C', 120)])), ['B', 'C'])
  for (const other of [can('B', 90), can('B', 30, { board: 'bookcase 1' }), can('B', 30, { position: 'lying' })]) assert.throws(() => pair([can('A', 0), other]), /sees no 2 neighbors on a board: two cans/)
  assert.throws(() => pair([can('A', 0, { board: 'crate' }), can('B', 30, { board: 'crate' })]), /sees no 2 neighbors/)
  assert.throws(() => neighbors(2, 'with a rating', (row) => row.every(({ hasRating }) => hasRating))([can('A', 0), can('B', 30, { hasRating: true })]), /with a rating/)
})

void test('a stack has one kind, enough items, and no air in it', () => {
  const stack = stackOf('FILM', 3)
  assert.deepEqual(titlesOf(stack([lying('C', 160), lying('A', 100), can('D', 0), lying('B', 130)])), ['A', 'B', 'C'])
  assert.throws(() => stack([lying('A', 100), lying('B', 130)]), /sees no stack of 3 lying items of the kind FILM/)
  assert.throws(() => stack([lying('A', 100), lying('B', 130), lying('C', 160, { kind: 'BOOK' })]), /sees no stack/)
  assert.throws(() => stack([lying('A', 100), lying('B', 130), lying('C', 100, { board: 'bookcase 1' })]), /sees no stack/)
  assert.throws(() => stack([lying('A', 100), lying('B', 130), lying('C', 172)]), /"C" \(bookcase 0\) doesn't lie on "B" \(bookcase 0\): 12\.0 mm are between them/)
})

void test('the crate has exactly the number of items', () => {
  const items = [can('A', 0), can('B', 500, { board: 'crate' }), can('C', 530, { board: 'crate' })]
  assert.deepEqual(titlesOf(inCrate(2)(items)), ['B', 'C'])
  assert.throws(() => inCrate(3)(items), /The crate has 2 items and not 3: "B" \(crate\), "C" \(crate\)/)
})

void test('the items of one picture are on one board, or in the crate', () => {
  const items = [can('A', 0), can('B', 500, { board: 'crate' })]
  assert.throws(() => pickTogether(titled('A', 'B'), items), /some of them hang in the air: "A" \(bookcase 0\), "B" \(crate\)/)
  assert.deepEqual(titlesOf(pickTogether(titled('B'), items)), ['B'])
})

void test('no entry names an item by its ID', () => {
  const lists = new URL('list/', import.meta.url)
  const named = readdirSync(lists).flatMap((file) => [...readFileSync(new URL(file, lists), 'utf8').matchAll(/item-\d+/g)].map(([id]) => `${file}: ${id}`))
  assert.deepEqual(named, [], 'The demo data can give this ID to another item. Say in words what the picture needs, see web/catalog/pick.ts.')
})
