import type { BookView } from 'art-library-client'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ItemKind, Position, PositionOfKind } from '../src/world/books/itemKind.ts'
import { createPose } from '../src/world/books/pose.ts'
import { frontOf, poseAt, rulesOf, spaceOf, type Unit } from '../src/world/books/positions.ts'

const rules = (change: Partial<PositionOfKind>): PositionOfKind => ({ widthOf: ({ thickness }) => thickness, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 0, up: 0 }, ...change })
/** A flat round thing: 184 mm high and deep, and 19 mm thick. */
const kind = {
  name: 'test',
  sizeOf: ({ thicknessMm }: BookView) => ({ thickness: thicknessMm, height: 184, depth: 184 }),
  positionsOf: () => ({ standing: rules({ rise: -3, lift: 7 }), lying: rules({ widthOf: ({ height }) => height }), 'face-out': rules({ widthOf: () => 190, back: 7, rise: 4 }) }),
  stack: { most: 8, air: 6 },
} as unknown as ItemKind
const item = (itemId: string, thicknessMm = 19) => Object.assign(Object.create(null) as BookView, { itemId, thicknessMm })
const unit = (itemId: string, x: number, more: Partial<Unit> = {}): Unit => ({ book: item(itemId), x, ...more })
const stackOf = (count: number): Unit[] => Array.from({ length: count }, (_, index) => unit(`s${String(index)}`, 0, { position: 'lying', stack: { id: 's', below: index * 19 } }))


void test('each position has its own space on a board, and the item is in it', () => {
  const widths = { standing: 19, lying: 184, 'face-out': 190 } satisfies Record<Position, number>
  for (const [position, width] of Object.entries(widths) as [Position, number][]) {
    const place = unit('a', 50, { position })
    const space = spaceOf(kind, place)
    assert.equal(space.width, width)
    const size = kind.sizeOf(place.book)
    const own = rulesOf(kind, position, size)
    const front = frontOf(poseAt(createPose(), position, own, size, { x: 50, y: own.rise, front: -9, lean: 0, tip: 0 }), size)
    assert.ok(front.left >= 50 - 1e-6 && front.right <= 50 + width + 1e-6, `${position}: ${JSON.stringify(front)}`)
    assert.ok(front.top <= space.height + 3, position)
  }
})

void test('an item that lies on others is above them', () => {
  assert.deepEqual(stackOf(3).map((place) => spaceOf(kind, place)), [19, 38, 57].map((height) => ({ width: 184, height })))
})

void test('a kind can have fewer positions', () => {
  const size = kind.sizeOf(item('a'))
  const flat = { ...kind, positionsOf: () => ({ ...kind.positionsOf(size), 'face-out': null }), stack: null } as ItemKind
  assert.throws(() => rulesOf(flat, 'face-out', size), /no position "face-out"/)
})
