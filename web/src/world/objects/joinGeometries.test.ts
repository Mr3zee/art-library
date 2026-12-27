import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry } from 'three'
import { joinGeometries } from './joinGeometries.ts'
import { buildPin } from './ringForm.ts'
import type { SolidPart } from './SolidBuilder.ts'

void test('a joined geometry keeps the pieces of its parts, and a part without pieces is one piece', () => {
  const [pin, block] = [buildPin('spareLabel'), new BoxGeometry(1, 1, 1)]
  const own = pin.userData['parts'] as SolidPart[]
  const count = pin.getAttribute('position').count
  const pieces = joinGeometries([block, pin, block]).userData['parts'] as SolidPart[]
  assert.deepEqual(pieces, [
    { start: 0, end: 24 },
    ...own.map((piece) => ({ ...piece, start: piece.start + 24, end: piece.end + 24 })),
    { start: 24 + count, end: 48 + count },
  ])
  assert.ok(own.length === 2 && own.every(({ owner }) => owner === 'spareLabel'))
})
