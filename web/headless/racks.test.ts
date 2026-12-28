import type { BookView } from 'art-library-client'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fakeBrowser.ts'
import type { Ground, Place } from '../src/world/books/Actor.ts'
import type { ItemKind } from '../src/world/books/itemKind.ts'
import type { Rack } from '../src/world/books/racks.ts'
import type { Ledge } from '../src/world/objects/wheelPlan.ts'

// The fake browser must be there before the code of the room loads.
const { Actor, firstLane, LANE_MM } = await import('../src/world/books/Actor.ts')
const { Boards } = await import('../src/world/books/Boards.ts')
const { ShelfRack, WheelRack } = await import('../src/world/books/racks.ts')
const { BOOK_WHEEL, WheelWay } = await import('../src/world/objects/wheelPlan.ts')
const { FRONT_MM } = await import('../src/world/books/shuffle.ts')

const ROW = 289
const FRAME = 1 / 60
const SIZE = { thickness: 30, height: 240, depth: 170 }
const standing = { widthOf: () => SIZE.thickness, rise: 0, back: 0, lift: 0, hover: { isTipping: true, out: 9, up: 0 } }
/** Only what an actor asks. */
const KIND = { name: 'book', sizeOf: () => SIZE, weightOf: () => 0.5, restOf: () => 4, positionsOf: () => ({ standing }), parts: [] } as unknown as ItemKind

const placeAt = (area: Place['area'], x: number, board = 0): Place => ({ book: Object.assign(Object.create(null) as BookView, { itemId: `${area} ${String(x)}` }), x, board, area, row: area, placed: { leanDegrees: 0 } })

/** A piece of furniture beside the bookcase whose boards stand far in front, each one deeper than the one above it. */
const DEEP = { left: 1160, right: 1500, front: 380 }
const deepRack: Rack = Object.assign(new ShelfRack(ROW, { top: 700, bottom: 700 - 2 * ROW }, DEEP), {
  ledgeAt: (board: number, position: number): Ledge => ({ y: 444 - board * 364 + position, z: 276 - board * 10 + position / 10 }),
})
const flatRack = new ShelfRack(ROW, { top: 700, bottom: 700 - 2 * ROW })

function boardsOf(places: Place[]) {
  const boards = new Boards(ROW, { bookcase: [{ left: 60, right: 1000 }], cart: [{ left: 1200, right: 1386 }] }, () => 30)
  const of = (area: Place['area']) => {
    const rows: Place[][] = [[], [], []]
    for (const place of places) if (place.area === area) rows[place.board]?.push(place)
    return rows
  }
  boards.set({ bookcase: of('bookcase'), cart: of('cart') }, { bookcase: flatRack, cart: deepRack })
  return boards
}

const actorAt = (place: Place, ground: Ground = boardsOf([place])) => new Actor(KIND, place, ground, 268)
const isOpen = () => true

void test('boards behind an opening have the height of their row and no depth', () => {
  assert.deepEqual(flatRack.ledgeAt(0, 0), { y: 700 - ROW + 21, z: 0 })
  assert.deepEqual(flatRack.ledgeAt(3, 2 * ROW), flatRack.ledgeAt(1, 0))
  for (const board of [0, 1, 5]) assert.equal(flatRack.boardAt(flatRack.ledgeAt(board, 130), 130), board)
  assert.deepEqual([flatRack.nearAt(0), flatRack.nearAt(ROW), flatRack.nearAt(1.5 * ROW)], [[0, 1, 2], [0, 1, 2, 3], [0, 1, 2, 3, 4]])
  assert.deepEqual([flatRack.viewAt(0), flatRack.viewAt(ROW), flatRack.viewAt(1.5 * ROW)], [[0, 1], [1, 2], [1, 2, 3]])
})

void test('the wheel has two boards at rest and three while it turns, and each one goes in front of the last one', () => {
  const way = new WheelWay(BOOK_WHEEL)
  const wheel = new WheelRack(ROW, BOOK_WHEEL, way, { left: 1167, right: 1503 })
  assert.deepEqual([wheel.nearAt(0), wheel.nearAt(0.5 * ROW), wheel.nearAt(ROW)], [[0, 1], [0, 1, 2], [1, 2]])
  assert.deepEqual([wheel.nextTo(0), wheel.nextTo(4)], [[2], [3, 6]])
  for (const position of [0, 0.3 * ROW, 0.8 * ROW, ROW]) for (const board of wheel.nearAt(position)) assert.equal(wheel.boardAt(wheel.ledgeAt(board, position), position), board)
  assert.equal(wheel.ledgeAt(0, 0).z, wheel.ledgeAt(1, 0).z)
  // A board that isn't on the wheel is behind the front trays.
  assert.ok(wheel.ledgeAt(40, 0).z < 100)
  const turn = way.aim(100, 0)
  const [first, last] = [wheel.nearAt((turn - 0.5) * ROW), wheel.nearAt(turn * ROW)]
  assert.deepEqual([first, last], [[99, 100, 101], [100, 101]])
  assert.equal(new Set(Array.from({ length: turn * 20 }, (_, step) => wheel.nearAt((step / 20) * ROW).length)).size, 2)
})

void test('an item needs a lane further in front only beside deep furniture', () => {
  const boards = boardsOf([])
  assert.equal(boards.clearAt(100, 1159), FRONT_MM)
  assert.equal(boards.clearAt(1100, 1161), FRONT_MM + DEEP.front)
  assert.equal(firstLane(boards.clearAt(100, 200)), 1)
  const lane = firstLane(boards.clearAt(1200, 1230))
  assert.equal(lane, 2)
  assert.ok(FRONT_MM + lane * LANE_MM >= FRONT_MM + DEEP.front)
})

void test('only an item that is lower than a counter stays in front of it, and stops a little before its side', () => {
  const boards = boardsOf([])
  boards.counter = { left: 500, right: 950, top: 212, front: 229 }
  assert.equal(boards.clearAt(600, 640, 100), 229)
  assert.equal(boards.clearAt(600, 640, 212), FRONT_MM)
  assert.equal(boards.clearAt(600, 640), FRONT_MM)
  // An item in the hand leans while it stops.
  assert.equal(boards.clearAt(450, 490, 100), 229)
  assert.equal(boards.clearAt(440, 480, 100), FRONT_MM)
  // The hand stops there too, and only while its thing is lower than the top and its back is behind the front.
  assert.ok(boards.besideAt(450, 490, 100, 100) > 0)
  assert.deepEqual([boards.besideAt(440, 480, 100, 100), boards.besideAt(450, 490, 100, 212), boards.besideAt(450, 490, 229, 100)], [0, 0, 0])
})

void test('a held thing is beside deep furniture only while its back is behind the front of it', () => {
  const boards = boardsOf([])
  const front = FRONT_MM + DEEP.front
  assert.equal(boards.besideAt(100, 1159, 100), 0)
  // The way out gets this number smaller, and the way in gets it larger.
  assert.deepEqual([boards.besideAt(1100, 1161, 100), boards.besideAt(1100, 1165, 100)], [1161 - DEEP.left, 1165 - DEEP.left])
  assert.equal(boards.besideAt(1100, 1165, front), 0)
})

void test('a scroll tells the way of each board in both directions', () => {
  const boards = boardsOf([])
  boards.scroll('cart', 100, 0)
  assert.deepEqual(boards.shiftOf({ area: 'cart', board: 1 }), { y: 100, z: 10 })
  assert.deepEqual(boards.shiftOf({ area: 'bookcase', board: 1 }), { y: 0, z: 0 })
})

void test('an item stands on its board at the depth of the board, and goes with it', () => {
  const place = placeAt('cart', 1250)
  const boards = boardsOf([place])
  const actor = actorAt(place, boards)
  assert.deepEqual([actor.pose.y, actor.pose.z], [444, 272])
  boards.scroll('cart', 50, 0)
  actor.settleHeight()
  assert.deepEqual([actor.pose.y, actor.pose.z], [494, 277])
})

void test('the hand takes an item straight out of a deep board before it goes to the side', () => {
  const actor = actorAt(placeAt('cart', 1250))
  actor.setLane(2)
  actor.take()
  actor.carryTo(700, 300)
  for (let time = 0; time < 3; time += FRAME) {
    const { x, y, yaw } = actor.pose
    const wasClear = actor.isClear
    actor.step(FRAME, isOpen)
    if (!wasClear) assert.deepEqual([actor.pose.x, actor.pose.y, actor.pose.yaw], [x, y, yaw])
  }
  assert.ok(Math.abs(actor.pose.x - 700) < 1)
})

void test('the hand waits beside deep furniture until its item is in front of it', () => {
  const actor = actorAt(placeAt('bookcase', 800))
  actor.take()
  actor.carryTo(1250, 400)
  const run = () => {
    for (let time = 0; time < 3; time += FRAME) {
      actor.step(FRAME, isOpen)
      assert.ok(actor.front.right <= DEEP.left || actor.pose.z - SIZE.depth >= DEEP.front, `At ${String(actor.pose.x)}, the item is ${String(actor.pose.z - SIZE.depth)} in front.`)
    }
  }
  run()
  assert.ok(actor.front.right <= DEEP.left)
  actor.setLane(2)
  run()
  assert.ok(Math.abs(actor.pose.x - 1250) < 1)
})

void test('an item from the hand goes in front of its gap on a deep board and then straight in', () => {
  const actor = actorAt(placeAt('bookcase', 800))
  actor.setLane(2)
  actor.take()
  for (let time = 0; time < 2; time += FRAME) actor.step(FRAME, isOpen)
  actor.place = placeAt('cart', 1300, 1)
  actor.drop()
  let state = 'moving'
  for (let time = 0; time < 4 && state !== 'landed'; time += FRAME) {
    state = actor.step(FRAME, isOpen)
    if (actor.pose.z - SIZE.depth < DEEP.front) assert.equal(Math.round(actor.pose.x), 1300)
  }
  assert.equal(state, 'landed')
  assert.deepEqual([actor.pose.x, actor.pose.y, actor.pose.z], [1300, 80, 262])
})

void test('a board that moves takes the item on its way in with it', () => {
  const place = placeAt('cart', 1300)
  const actor = actorAt(place)
  actor.setLane(2)
  actor.arrive(0, true)
  actor.step(FRAME, isOpen)
  const { y, z } = actor.pose
  actor.travelWith({ y: 12, z: -5 })
  assert.deepEqual([actor.pose.y, actor.pose.z], [y + 12, z - 5])
})
