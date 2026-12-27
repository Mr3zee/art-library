import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, Matrix4 } from 'three'
import { piecesOf } from '../solids.ts'
import { joinGeometries } from './joinGeometries.ts'
import { buildPin } from './ringForm.ts'
import { SolidBuilder, type SolidPart } from './SolidBuilder.ts'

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

void test('the collision check gets the same volumes from a joined geometry as from its parts, and nothing between them', () => {
  const pair = new SolidBuilder()
  for (const x of [0, 40]) pair.add(new BoxGeometry(2, 2, 2), new Matrix4().makeTranslation(x, 0, 0))
  const parts = [pair.build(), new BoxGeometry(4, 4, 4).translate(0, 90, 0), buildPin('spareLabel')]
  const whole = joinGeometries(parts)
  assert.deepEqual(piecesOf(whole), parts.flatMap(piecesOf))
  // A joined geometry can be a part of another one.
  assert.deepEqual(piecesOf(joinGeometries([whole, whole])), [...piecesOf(whole), ...piecesOf(whole)])
})

void test('a join keeps the order of the points', () => {
  const parts = [new BoxGeometry(1, 2, 3), new BoxGeometry(4, 5, 6)]
  const points = parts.flatMap((part) => [...part.getAttribute('position').array])
  assert.deepEqual([...joinGeometries(parts).getAttribute('position').array], points)
})
