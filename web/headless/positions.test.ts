import type { BookView } from 'art-library-client'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ItemKind, Position, PositionOfKind } from '../src/world/books/itemKind.ts'
import { createPose } from '../src/world/books/pose.ts'
import { frontOf, poseAt, refusalOf, rulesOf, spaceOf, type Unit } from '../src/world/books/positions.ts'

const rules = (change: Partial<PositionOfKind>): PositionOfKind => ({ widthOf: ({ thickness }) => thickness, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 0, up: 0 }, ...change })
/** A flat round thing: 184 mm high and deep, and 19 mm thick. */
const kind = {
  name: 'test',
  sizeOf: ({ thicknessMm }: BookView) => ({ thickness: thicknessMm, height: 184, depth: 184 }),
  positions: { standing: rules({ rise: -3, lift: 7 }), lying: rules({ widthOf: ({ height }) => height }), 'face-out': rules({ widthOf: () => 190, back: 7, rise: 4 }) },
  stack: { most: 8, air: 6 },
} as unknown as ItemKind
const item = (itemId: string, thicknessMm = 19) => Object.assign(Object.create(null) as BookView, { itemId, thicknessMm })
const unit = (itemId: string, x: number, more: Partial<Unit> = {}): Unit => ({ book: item(itemId), x, ...more })
const stackOf = (count: number): Unit[] => Array.from({ length: count }, (_, index) => unit(`s${String(index)}`, 0, { position: 'lying', stack: { id: 's', below: index * 19 } }))

/** The height between two boards, and one part of a board. */
const SPACE = 205
const SIDES = { left: 0, right: 400 }

void test('each position has its own space on a board, and the item is in it', () => {
  const widths = { standing: 19, lying: 184, 'face-out': 190 } satisfies Record<Position, number>
  for (const [position, width] of Object.entries(widths) as [Position, number][]) {
    const place = unit('a', 50, { position })
    const space = spaceOf(kind, place)
    assert.equal(space.width, width)
    const own = rulesOf(kind, position)
    const size = kind.sizeOf(place.book)
    const front = frontOf(poseAt(createPose(), position, own, size, { x: 50, y: own.rise, front: -9, lean: 0, tip: 0 }), size)
    assert.ok(front.left >= 50 - 1e-6 && front.right <= 50 + width + 1e-6, `${position}: ${JSON.stringify(front)}`)
    assert.ok(front.top <= space.height + 3, position)
  }
})

void test('an item that lies on others is above them', () => {
  assert.deepEqual(stackOf(3).map((place) => spaceOf(kind, place)), [19, 38, 57].map((height) => ({ width: 184, height })))
})

void test('a board refuses an item without space, and tells the missing millimeters', () => {
  const row = [unit('a', 0, { position: 'face-out' }), unit('b', 190), unit('c', 209)]
  const ask = (position: Position, book = item('new')) => refusalOf(kind, row, SIDES, SPACE, { book, position })
  assert.equal(ask('standing'), null)
  assert.deepEqual(ask('lying'), { because: 'width', missingMm: 12 })
  assert.deepEqual(ask('face-out'), { because: 'width', missingMm: 18 })
  // An item that turns on its own board gives its old space back.
  assert.deepEqual(ask('face-out', item('b')), null)
  assert.equal(refusalOf(kind, row, SIDES, 180, { book: item('new'), position: 'standing' })?.because, 'height')
})

void test('a stack takes the space of one item, and it has a limit', () => {
  const ask = (count: number, space = SPACE) => refusalOf(kind, stackOf(count), { left: 0, right: 184 }, space, { book: item('new'), position: 'lying', stackId: 's' })
  assert.equal(ask(7), null)
  assert.deepEqual(ask(8), { because: 'count', missingMm: 0 })
  // 5 items of 19 mm, and the 6 mm of air that the upper ones need while the new one comes in.
  assert.deepEqual(ask(4, 100), { because: 'height', missingMm: 1 })
  assert.equal(ask(4, 101), null)
})

void test('a kind can have fewer positions', () => {
  const flat = { ...kind, positions: { ...kind.positions, 'face-out': null }, stack: null } as ItemKind
  for (const position of ['face-out', 'lying'] as const) assert.deepEqual(refusalOf(flat, [], SIDES, SPACE, { book: item('new'), position }), { because: 'position', missingMm: 0 })
  assert.throws(() => rulesOf(flat, 'face-out'), /no position "face-out"/)
})
