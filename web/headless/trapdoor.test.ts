import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BookOnTrap } from '../src/world/books/ItemField.ts'
import type { FloorPart } from '../src/world/objects/floorBoard.ts'
import './fakeBrowser.ts'

const { cellsOf } = await import('../src/world/objects/floorBoard.ts')
const { GAP_MM, trapBoards, Trapdoor, trapHoles, TRAP_BOARDS } = await import('../src/world/objects/trapdoor.ts')

const FRAME = 1 / 60
const room = { crate: { x: 100 } }
const boards = trapBoards(room)
const area = ({ left, right, back, front }: FloorPart) => (right - left) * (front - back)
const onAll = (depth: number, isFalling = false): BookOnTrap[] => [{ left: 40, right: 60, depth, isFalling: false }, { left: 100, right: 130, depth, isFalling }]
const settle = (trap: InstanceType<typeof Trapdoor>, books: readonly BookOnTrap[], isGap: boolean) => {
  let frames = 0
  while (trap.step(FRAME, books, isGap)) assert.ok(frames++ < 600, 'The boards never stop.')
  return frames
}

void test('each board is inside of a hole of the floor, also when it hangs behind its hinge', () => {
  assert.equal(boards.length, TRAP_BOARDS)
  for (const { left, right, back, front } of boards) {
    assert.ok(trapHoles(room).some((hole) => left >= hole.left && right <= hole.right && back - 5 >= hole.back && front <= hole.front))
  }
})

void test('a board of the floor keeps its area without the holes', () => {
  const plank = { left: 0, right: 200, back: -150, front: 90 }
  const holes = trapHoles(room)
  const parts = cellsOf(plank, holes)
  const [wide, deep] = holes
  assert.ok(wide && deep)
  const both = area({ left: deep.left, right: deep.right, back: wide.back, front: wide.front })
  assert.ok(Math.abs(parts.reduce((sum, part) => sum + area(part), 0) - (area(plank) - area(wide) - area(deep) + both)) < 1e-6)
  assert.deepEqual(cellsOf({ left: 300, right: 400, back: 0, front: 90 }, holes), [{ left: 300, right: 400, back: 0, front: 90, ends: { left: true, right: true, back: true, front: true }, corners: [] }])
})

void test('a part of a cut board has a round edge only where the wood ends', () => {
  const board = { left: 0, right: 200, back: -150, front: 90 }
  const holes = trapHoles(room)
  const parts = cellsOf(board, holes)
  const touches = (one: number, two: number) => Math.abs(one - two) < 1e-6
  for (const part of parts) {
    const beside = parts.some((other) => touches(other.right, part.left) && touches(other.back, part.back))
    assert.equal(part.ends.left, !beside)
    if (touches(part.back, board.back)) assert.ok(part.ends.back)
  }
})

void test('the empty boards come up slowly at first, hit their frame, and come back a little one time or more', () => {
  const trap = new Trapdoor(boards)
  settle(trap, onAll(GAP_MM), true)
  const depths: number[] = []
  while (trap.step(FRAME, [], false)) depths.push(trap.boards[0]?.depth ?? 0)
  const [first = 0, second = 0] = depths
  assert.ok(GAP_MM - first < first - second, 'The first step is as long as the next one.')
  const hit = depths.findIndex((depth, index) => index > 0 && depth > (depths[index - 1] ?? 0))
  assert.ok(hit > 0, 'The boards stop dead.')
  const highest = Math.max(...depths.slice(hit))
  assert.ok(highest > 0.5 && highest < 4, String(highest))
  assert.ok(trap.isShut)
})

void test('the first pull lowers all boards by the way of the books, and none opens', () => {
  const trap = new Trapdoor(boards)
  settle(trap, onAll(GAP_MM), true)
  assert.ok(trap.boards.every(({ depth, angle }) => depth === GAP_MM && angle === 0))
  settle(trap, onAll(0), false)
  assert.ok(trap.isShut)
})

void test('only the boards under the falling book open, and they come back after it', () => {
  const trap = new Trapdoor(boards)
  settle(trap, onAll(0), false)
  assert.ok(!trap.isOpen(100, 130))
  for (let frame = 0; frame < 60; frame++) trap.step(FRAME, onAll(0, true), false)
  assert.ok(trap.isOpen(100, 130))
  assert.ok(!trap.isOpen(40, 60))
  settle(trap, onAll(0).slice(0, 1), false)
  assert.ok(trap.isShut)
})
