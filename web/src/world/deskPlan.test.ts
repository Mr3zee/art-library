import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../design/validate.ts'
import { BELL_SPACE_MM, DESK, planDesk } from './deskPlan.ts'
import { frameRoom } from './framing.ts'
import { createRoom } from './room.ts'
import { BOOK_WHEEL } from './objects/wheelPlan.ts'

const design = new URL('../design/warm-study.design.json', import.meta.url)
const { tokens } = parseDesign(JSON.parse(readFileSync(design, 'utf8')))
const room = createRoom({ bays: 2, boardMm: 440, visibleBoards: 2, spaceMm: 268, canSpaceMm: 205, cartBoardMm: 186 }, tokens, BOOK_WHEEL)
const LENS = Math.tan((tokens['scene.lens'] * Math.PI) / 360)
const WINDOWS = [[1150, 650], [1000, 600], [820, 600], [2560, 1100], [834, 1112], [390, 844], [844, 390]] as const

/** The place of a point of the desk on the window, from the middle of the window, in CSS pixels. */
function look(height: number, distance: number, above: number, shift: number, y: number, z: number) {
  const focal = height / 2 / LENS
  return height / 2 + (shift * height) / 2 + ((above - y) * focal) / (distance - z)
}

void test('a raised card is in the window with a size for reading, and the drawer is below it', () => {
  for (const [width, height] of WINDOWS) {
    const name = `${String(width)}x${String(height)}`
    const plan = planDesk(frameRoom(width, height, room, tokens), tokens)
    const at = (y: number, z: number) => look(height, plan.distance, plan.above.desk, 0, y, z)
    assert.ok(plan.unit * DESK.card.width >= Math.min(336, width - 28) - 0.01 && plan.unit * DESK.card.width <= width, name)
    assert.ok(at(DESK.card.height - DESK.inSlotBehind, 0) > 0, name)
    assert.ok(at(DESK.drawer.bottom, DESK.front) <= height, name)
  }
})

void test('in the library view, the desk is below the window, and the bell stays in the view of the desk', () => {
  for (const [width, height] of WINDOWS) {
    const name = `${String(width)}x${String(height)}`
    const framing = frameRoom(width, height, room, tokens)
    const plan = planDesk(framing, tokens)
    assert.ok(look(height, plan.distance, plan.above.library, 0, 0, DESK.back) > height, name)
    assert.ok(look(height, plan.distance, plan.above.library, 0, DESK.standing.height, DESK.standing.z) > height, `${name}: a thing on the desk is in the view.`)
    // The top of the window is so far above the bookcase after the camera went down.
    const space = framing.y + height / framing.scale / 2 - plan.sitDown - room.bookcase.top
    assert.ok(plan.sitDown > 0 && space >= BELL_SPACE_MM - 0.01, `${name}: ${String(space)}`)
  }
})

void test('everything in the open drawer is in the window, and the desk stays in front of the bookcase', () => {
  for (const [width, height] of WINDOWS) {
    const name = `${String(width)}x${String(height)}`
    const framing = frameRoom(width, height, room, tokens)
    const plan = planDesk(framing, tokens)
    const away = plan.distance + plan.back
    assert.ok((DESK.list.width + 2) * plan.listUnit <= width, name)
    const at = (y: number, z: number) => look(height, away, plan.above.drawer, plan.shift, y, z + DESK.drawer.travel)
    assert.ok(at(DESK.list.bottom + DESK.list.height, DESK.list.z) >= 0, name)
    assert.ok(at(DESK.drawer.bottom, DESK.front) <= height, name)
    const camera = height / framing.scale / 2 / LENS
    assert.ok(camera - away + DESK.back > 400, `${name}: the desk is too near to the bookcase.`)
  }
})
