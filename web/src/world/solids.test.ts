import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, CylinderGeometry, Matrix4, PlaneGeometry } from 'three'
import type { SolidPart } from './objects/SolidBuilder.ts'
import { drawnOut } from './papers/drawnOut.ts'
import { BENT, type BentSheet } from './solidMarks.ts'
import { bendBetween, between, box, depthBetween, pairParts, passage, piecesOf, thicknessOf, type Piece } from './solids.ts'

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

void test('the strip of the crate turns over the edge of a case without a touch, and the check finds it when the case is higher', () => {
  // The places of the strip and a case in the room of the films.
  const [height, over] = [130, 309.7]
  const strip = (value: number) => {
    const { y, z, tilt } = drawnOut({ height, from: { x: 0, y: 54.8, z: -116.6 }, to: { x: 0, y: 396, z: 1189 }, over, under: { y: over + 90, z: -2 }, free: 357, eye: { x: 0, z: 3000 } }, value)
    return box(new Matrix4().makeRotationX(tilt).setPosition(0, y, z).elements, [-80, -height / 2, 0], [80, height / 2, 0.2])
  }
  /** The deepest contact that the check sees between two samples. The strip turns by up to 12 degrees there. */
  const deepest = (top: number) => {
    const thing = box(place(0), [-55, 0, -116], [55, top, 70])
    let deep = -Infinity
    for (let value = 0.6; value > 0.06; value -= 0.005) {
      const [from, to] = [strip(value), strip(value - 0.009)]
      for (let look = 1; look < 20; look++) deep = Math.max(deep, depthBetween(thing, between(from, to, look / 20)) - bendBetween(from, to))
    }
    return deep
  }
  assert.ok(deepest(over - 3) <= 0.1, `the case has 3 mm of air: ${String(deepest(over - 3))}`)
  assert.ok(deepest(over + 3) > 2, `the case is 3 mm too high: ${String(deepest(over + 3))}`)
})

/** A sheet that turns by so many degrees around a line, which is so far below its middle. */
const turnedSheet = (degrees: number, below: number) => box(new Matrix4().makeRotationX((degrees * Math.PI) / 180).multiply(new Matrix4().makeTranslation(0, below, 0)).elements, [-80, -65, 0], [80, 65, 0.2])

void test('the check allows a turning thing the arc of its middle, and nothing more', () => {
  assert.ok(bendBetween(turnedSheet(-15, 0), turnedSheet(15, 0)) < 0.01, 'The middle stays at its place.')
  // Half of the way between two places on an arc, and its height there.
  const arc = 65 * (1 - Math.cos((6 * Math.PI) / 180))
  assert.ok(Math.abs(bendBetween(turnedSheet(-6, 65), turnedSheet(6, 65)) - arc) < 0.01)
})

void test('between two samples, the edge of a turning sheet stands out of the upright boxes of both ends', () => {
  const [from, to] = [turnedSheet(-20, 0), turnedSheet(20, 0)]
  const middle = between(from, to, 0.5)
  assert.ok(Math.max(from.max[1], to.max[1]) < 62)
  assert.ok(Math.abs(middle.max[1] - 65) < 0.1)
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

void test('a paper leaves its case through an open side, and it touches the case when it is too large or goes another way', () => {
  const form = new BoxGeometry(14, 52, 62)
  const part: SolidPart = { start: 0, end: form.getAttribute('position').count }
  const isTouching = ([x, y, z]: readonly [number, number, number], { height = 40, long = 50, turn = 0 } = {}) => {
    const matrix = new Matrix4().makeRotationY(turn)
    const paper = box(matrix.clone().multiply(new Matrix4().makeTranslation(x, y, z)).elements, [-0.1, -height / 2, -long / 2], [0.1, height / 2, long / 2])
    return piecesOf(form).some((piece) => depthBetween(solidOf((piece.place ?? new Matrix4()).elements, piece), paper) > 0)
  }
  form.userData['parts'] = [part]
  assert.ok(isTouching([0, 0, 0]), 'A full case has no space for a paper.')
  form.userData['parts'] = [{ ...part, wall: 2 }] satisfies SolidPart[]
  assert.equal(piecesOf(form).length, 6)
  assert.equal(isTouching([0, 0, 0]), false)
  for (const way of [[6, 0, 0], [-6, 0, 0], [0, 20, 0], [0, -20, 0], [0, 0, 20], [0, 0, -20]] as const) assert.ok(isTouching(way), `The paper is in a side at ${way.join()}.`)

  const moving = { place: new Matrix4(), isHidden: false }
  const { place } = moving
  form.userData['parts'] = [{ ...part, wall: 2, open: ['+y', '-z'], moving }] satisfies SolidPart[]
  // The case turns with all its points, and the paper turns with it.
  for (const turn of [0, 0.7, -Math.PI / 2]) {
    form.applyMatrix4(place.clone().invert().premultiply(place.makeRotationY(turn)))
    for (const way of [[0, 0, 0], [0, 20, 0], [0, 0, -20]] as const) assert.equal(isTouching(way, { turn }), false, `The paper is free at ${way.join()}, with the turn ${String(turn)}.`)
    for (const way of [[6, 0, 0], [-6, 0, 0], [0, -20, 0], [0, 0, 20]] as const) assert.ok(isTouching(way, { turn }), `The paper is in a side at ${way.join()}, with the turn ${String(turn)}.`)
    assert.ok(isTouching([0, 0, -20], { turn, height: 51 }), 'The paper is too high for the way out at the back.')
    assert.ok(isTouching([0, 20, 0], { turn, long: 61 }), 'The paper is too long for the way out at the top.')
  }
  moving.isHidden = true
  assert.equal(piecesOf(form).length, 0)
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
