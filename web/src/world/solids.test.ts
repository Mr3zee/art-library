import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, CylinderGeometry, Matrix4, PlaneGeometry } from 'three'
import type { SolidPart } from './objects/SolidBuilder.ts'
import { BENT, type BentSheet } from './solidMarks.ts'
import { box, depthBetween, pairParts, passage, piecesOf, thicknessOf, type Piece } from './solids.ts'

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

void test('a face has no thickness, also after the rounding, and a sheet of paper has one', () => {
  assert.equal(thicknessOf(box(place(1228), [0, 0, 0], [1e-14, 10, 200])), 0)
  assert.ok(Math.abs(thicknessOf(box(place(1228), [0, 0, 0], [0.05, 10, 200])) - 0.05) < 1e-9)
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

const solidOf = (matrix: ArrayLike<number>, { low, high, sides }: Piece) => box(matrix, low, high, sides)

void test('a disc ends at its rim, also in the corner of its box and with another scale in each direction', () => {
  const [disc] = piecesOf(new CylinderGeometry(300, 300, 10, 64))
  assert.ok(disc)
  const pin = (x: number, z: number) => box(place(x, 0, z), [-5, -20, -5], [5, 20, 5])
  // The corner of the box is at 283 mm to each side, and the rim on the way there at 212 mm.
  assert.ok(depthBetween(solidOf(place(0), disc), pin(250, 250)) < 0)
  assert.ok(depthBetween(solidOf(place(0), disc), pin(200, 200)) > 5)
  const flat = solidOf(new Matrix4().makeScale(1, 1, 0.5).elements, disc)
  assert.ok(depthBetween(flat, pin(250, 125)) < 0)
  assert.ok(depthBetween(flat, pin(200, 100)) > 5)
})

void test('a part that fills its box has no more sides', () => {
  assert.deepEqual(piecesOf(new BoxGeometry(10, 20, 30)).map(({ sides }) => sides.length), [0])
})

void test('a bent sheet has a flat box for each strip', () => {
  const [columns, rows] = [9, 2]
  const sheet = new PlaneGeometry(100, 50, columns - 1, rows - 1)
  const position = sheet.getAttribute('position')
  for (let index = 0; index < position.count; index++) position.setZ(index, 40 * (1 - (position.getX(index) / 50) ** 2))
  sheet.userData[BENT] = [{ start: 0, columns, rows }] satisfies BentSheet[]
  const strips = piecesOf(sheet)
  assert.equal(strips.length, columns - 1)
  const below = box(place(0), [-20, -20, 0], [20, 20, 20])
  assert.ok(strips.every((strip) => depthBetween(solidOf(place(0), strip), below) < 0))
})

void test('a sheet that is on the other side of another one went through it', () => {
  const sheet = (z: number, x = 0) => box(place(x, 0, z), [0, 0, -0.1], [100, 100, 0.1])
  const still = sheet(0)
  assert.ok(passage(sheet(20), sheet(-20), still, still))
  assert.equal(passage(sheet(20), sheet(5), still, still), null, 'It stops in front of the other one.')
  assert.equal(passage(sheet(20, 200), sheet(-20, 200), still, still), null, 'It goes past the edge of the other one.')
})

void test('a paper goes in and out between the broad sides of its case, and it touches the case when it goes through a side', () => {
  const form = new BoxGeometry(14, 52, 62)
  const paperAt = (x: number) => box(place(x), [-0.1, -20, -25], [0.1, 20, 60])
  const depths = (x: number) => piecesOf(form).map((piece) => depthBetween(solidOf(place(0), piece), paperAt(x)))
  assert.ok(depths(0).some((depth) => depth > 0), 'A full case has no space for a paper.')
  form.userData['parts'] = [{ start: 0, end: form.getAttribute('position').count, wall: 2 }] satisfies SolidPart[]
  assert.equal(piecesOf(form).length, 2)
  assert.ok(depths(0).every((depth) => depth < 0))
  for (const x of [-6, 6]) assert.ok(depths(x).some((depth) => depth > 0), `The paper is in a side at ${String(x)}.`)
})

void test('a part follows only the same thing when two other things swap their parts', () => {
  const parts = (...counts: number[]) => counts.flatMap((count, thing) => Array.from({ length: count }, (_, at) => ({ name: `case ${String(thing)}`, owner: `case ${String(thing)}`, instance: '', at })))
  const pairs = pairParts(parts(3, 2, 2, 4), parts(4, 2, 2, 3))
  assert.deepEqual(pairs.map(([before, now]) => [before.name, before.at, now.name, now.at]), [
    ['case 1', 0, 'case 1', 0], ['case 1', 1, 'case 1', 1], ['case 2', 0, 'case 2', 0], ['case 2', 1, 'case 2', 1],
  ])
})

void test('each of many equal things keeps its way when one of them goes away and another one comes', () => {
  const labels = (...shelves: string[]) => shelves.flatMap((instance) => [0, 1].map((at) => ({ name: 'labels', owner: 'labels', instance, at })))
  const pairs = pairParts(labels('a', 'b', 'c'), labels('b', 'c', 'd'))
  assert.deepEqual(pairs.map(([before, now]) => [before.instance, before.at, now.instance, now.at]), [['b', 0, 'b', 0], ['b', 1, 'b', 1], ['c', 0, 'c', 0], ['c', 1, 'c', 1]])
})
