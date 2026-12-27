import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { paperOf } from './words.ts'

const sheet = (leaves: (x: number, y: number) => number) => [0, 10, 20, 30].flatMap((x) => [0, 10, 20, 30].map((y) => new Vector3(x, y, leaves(x, y))))

void test('the words lie on their paper, and not on the tool in front of it', () => {
  const plane = paperOf(sheet((x, y) => (y === 10 ? 40 : x * 0.5)))
  assert.ok(plane)
  for (const [x, y] of [[0, 0], [30, 30], [10, 20]] as const) assert.ok(Math.abs(plane.distanceToPoint(new Vector3(x, y, x * 0.5))) < 1e-6)
})

void test('without a flat paper, there is no place for the words', () => {
  assert.equal(paperOf([]), null)
  assert.equal(paperOf([new Vector3(0, 0, 0), new Vector3(1, 1, 1), new Vector3(2, 2, 2)]), null)
})
