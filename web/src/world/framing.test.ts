import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../design/validate.ts'
import { frameRoom, nearestStop } from './framing.ts'
import { createRoom } from './room.ts'
import { BOOK_WHEEL } from './objects/wheelPlan.ts'

const design = new URL('../design/warm-study.design.json', import.meta.url)
const { tokens } = parseDesign(JSON.parse(readFileSync(design, 'utf8')))
const room = createRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens, BOOK_WHEEL)

void test('a wide window shows the whole room', () => {
  for (const [width, height] of [[1150, 650], [1060, 600], [1300, 700], [1440, 900], [1920, 1080], [2560, 1100], [3440, 1440], [1000, 420]] as const) {
    const { scale, y, stops } = frameRoom(width, height, room, tokens)
    const name = `${String(width)}x${String(height)}`
    assert.equal(stops.length, 1, name)
    assert.ok(width / scale >= room.width - 0.01 && height / scale >= room.height - 0.01, name)
    assert.ok(y - height / scale / 2 <= 0.01 && y + height / scale / 2 >= room.height - 0.01, name)
  }
})

void test('a narrow window shows one bay with readable spines, and the camera reaches all furniture', () => {
  for (const [width, height] of [[834, 1112], [390, 844], [600, 900], [1000, 600]] as const) {
    const { scale, stops } = frameRoom(width, height, room, tokens)
    const half = width / scale / 2
    assert.ok(stops.length > 1)
    assert.ok(half * 2 >= room.bayWidth && height / scale >= room.height - 0.01)
    for (const { left, right } of [...room.bays, room.cart]) {
      assert.ok(stops.some((stop) => stop - half <= left && stop + half >= right))
    }
  }
})

void test('the camera stops at the nearest place', () => {
  const framing = { width: 1, height: 1, scale: 1, y: 0, stops: [100, 500, 900] }
  assert.deepEqual([0, 290, 310, 2000].map((x) => nearestStop(framing, x)), [100, 100, 500, 900])
})
