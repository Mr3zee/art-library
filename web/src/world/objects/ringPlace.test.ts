import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../../design/validate.ts'
import { behind, createRoom } from '../room.ts'
import { WALL_Z } from './parts.ts'
import { RING_HANG_MM, ringPlace } from './ringPlace.ts'
import { RING } from './ringPlan.ts'
import { buildHook } from './tagRing.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../../design/warm-study.design.json', import.meta.url), 'utf8')))

void test('the ring hangs below the spare label holders and above the crate', () => {
  for (const visibleBoards of [2, 3]) {
    const { floor, spare } = createRoom({ bays: 2, boardMm: 440, visibleBoards, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens)
    const { y } = ringPlace({ spare })
    // The plate of the hook is 5 mm higher than the ring, and the lower holder ends 14 mm below its place.
    assert.ok(y + 5 < spare.y - 14, `${String(visibleBoards)} boards: the holders`)
    assert.ok(y - RING_HANG_MM > floor + tokens['size.crate-height'], `${String(visibleBoards)} boards: the crate`)
  }
})

void test('the plate of the hook is on the wall above the rail of the boards', () => {
  for (const visibleBoards of [2, 3]) {
    const room = createRoom({ bays: 2, boardMm: 440, visibleBoards, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens)
    const { x, y } = ringPlace(room)
    const hook = buildHook()
    hook.computeBoundingBox()
    const bottom = behind(room, x, y, WALL_Z + RING.out).y + (hook.boundingBox?.min.y ?? NaN)
    // The boards of the wall have 300 mm, and the rail goes 14.6 mm above them.
    const rail = room.floor + 314.6
    assert.ok(bottom > rail + 0.5, `${String(visibleBoards)} boards: the plate ends at ${String(bottom)} mm, the rail at ${String(rail)} mm`)
  }
})

void test('the tallest book of a full crate doesn’t cover the ring', () => {
  const room = createRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens)
  const { x, y } = ringPlace(room)
  // The books of the crate stand 61 mm in front of the shelves, 9 mm above the floor, and the tallest one has 262 mm.
  const top = room.floor + 9 + 262
  // Where `behind` puts a thing for a place in the picture, the place in the picture for a thing is this one.
  const share = (behind(room, x, top, 61).y - room.height / 2) / (top - room.height / 2)
  assert.ok(y - RING_HANG_MM >= room.height / 2 + (top - room.height / 2) / share, `${String(y - RING_HANG_MM)} mm`)
})
