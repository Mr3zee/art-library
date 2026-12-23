import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Matrix4 } from 'three'
import { box, depthBetween } from './solids.ts'

const place = (x: number, y = 0, z = 0, turn = 0) => new Matrix4().makeRotationZ(turn).setPosition(x, y, z).elements

void test('two boxes that touch have the depth 0', () => {
  const first = box(place(0), [0, 0, 0], [20, 200, 130])
  assert.ok(Math.abs(depthBetween(first, box(place(20), [0, 0, 0], [20, 200, 130]))) < 1e-9)
  assert.ok(Math.abs(depthBetween(first, box(place(17), [0, 0, 0], [20, 200, 130])) - 3) < 1e-9)
  assert.ok(depthBetween(first, box(place(40), [0, 0, 0], [20, 200, 130])) < 0)
})

void test('a thin sheet in the middle of a book is deep in it', () => {
  const book = box(place(0), [0, 0, 0], [20, 200, 130])
  const sheet = box(place(-50, 100, 65), [0, 0, 0], [100, 100, 0.2])
  assert.ok(depthBetween(book, sheet) > 49)
})

void test('a book that leans on another one only touches it', () => {
  const turn = 0.1
  const upright = box(place(0), [0, 0, 0], [20, 200, 130])
  const foot = 20 + 200 * Math.tan(turn)
  const leaning = box(place(foot, 0, 0, turn), [0, 0, 0], [20, 230, 130])
  assert.ok(Math.abs(depthBetween(upright, leaning)) < 0.01)
})

void test('the scale of a matrix counts', () => {
  const large = box(new Matrix4().makeScale(2, 2, 2).elements, [0, 0, 0], [10, 10, 10])
  assert.deepEqual(large.max, [20, 20, 20])
})
