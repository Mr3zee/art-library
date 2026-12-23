import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutOut, outlineOf } from './cutOut.ts'

const at = { x: 200, y: 100, angle: 0, scaleX: 1, scaleY: 1 }
const size = { width: 400, height: 200 }
const square = (left: number, top: number, side: number) => outlineOf([{ x: left, y: top }, { x: left + side, y: top + side }, { x: left + side, y: top }, { x: left, y: top + side }, { x: left + side / 2, y: top + side / 2 }])
const area = (points: { x: number; y: number }[]) => points.reduce((sum, { x, y }, index) => { const next = points[(index + 1) % points.length] ?? { x, y }; return sum + (x * next.y - next.x * y) / 2 }, 0)

void test('the outline has only the outer points, and always the same direction', () => {
  assert.equal(square(10, 10, 50).length, 4)
  assert.equal(area(square(10, 10, 50)), 2500)
})

void test('a book in front of the paper makes a hole at its place on the paper', () => {
  assert.equal(cutOut(size, at, [square(50, 40, 30)]).split('M').length, 3)
  assert.match(cutOut(size, at, [square(50, 40, 30)]), /M50\.0 40\.0L80\.0 40\.0L80\.0 70\.0L50\.0 70\.0Z/)
  // The paper is turned by a quarter, so its text has the hole somewhere else.
  assert.match(cutOut(size, { ...at, angle: Math.PI / 2 }, [square(200, 100, 10)]), /200\.0 100\.0/)
})

void test('a book beside the paper leaves the text as it is', () => {
  assert.equal(cutOut(size, at, []), '')
  assert.equal(cutOut(size, at, [square(500, 40, 30)]), '')
})
