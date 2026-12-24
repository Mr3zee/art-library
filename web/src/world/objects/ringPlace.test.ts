import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../../design/validate.ts'
import { createRoom } from '../room.ts'
import { RING_HANG_MM, ringPlace } from './ringPlace.ts'

const { tokens } = parseDesign(JSON.parse(readFileSync(new URL('../../design/warm-study.design.json', import.meta.url), 'utf8')))

void test('the ring hangs between the bell and the crate, and it doesn’t touch the spare label holders', () => {
  for (const visibleBoards of [2, 3]) {
    // The spare holders hang low on the wall, or high above the books in the crate.
    for (const spareAboveFloor of [158, 331]) {
      const { floor, spare, bell } = createRoom({ bays: 2, boardMm: 440, visibleBoards, spaceMm: 268, cartBoardMm: 186 }, tokens)
      const holders = { ...spare, y: floor + spareAboveFloor }
      const { y } = ringPlace({ spare: holders, bell })
      const name = `${String(visibleBoards)} boards, the holders at ${String(spareAboveFloor)} mm`
      assert.ok(y <= bell.y - 42, `${name}: the bell`)
      assert.ok(y - RING_HANG_MM >= holders.y + 23 || y <= holders.y - 14, `${name}: the holders`)
      assert.ok(y - RING_HANG_MM > floor, `${name}: the floor`)
    }
  }
})
