import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Stroke } from '../books/rubbing.ts'
import { RubberRows } from './rubberRows.ts'

const UNIT = 5
const ROW_MS = 460
const FRAME = 1000 / 60
/** Four lines, and the third one is short. The rubber ends it at the right of its last word, and the fourth one begins at the far right. */
const LINES: readonly Stroke[] = [[400, false], [400, true], [120, false], [400, true]].map(([width, isBack], index) => ({ left: 300, top: 200 + index * 26, width: Number(width), height: 26, isBack: isBack === true }))

/** The rubber in each frame until its work is done. */
function framesOf(strokes: readonly Stroke[]) {
  const rows = new RubberRows(strokes, UNIT, ROW_MS)
  const frames = []
  for (let time = 0; frames.length < 1000; time += FRAME) {
    const now = rows.at(time) ?? assert.fail('The text has no rows.')
    frames.push({ ...now.pose, row: now.row, rubbed: now.row + now.along })
    if (now.isDone) return frames
  }
  return assert.fail('The rubber never ends its work.')
}

void test('the rubber goes from the end of a line to the start of the next one in an arc, never in one frame', () => {
  const frames = framesOf(LINES)
  for (const row of [1, 2, 3]) assert.ok(frames.filter((frame) => frame.row === row && frame.height > 0.5).length >= 3, `the way to line ${String(row + 1)}`)
  for (const [index, { x, y }] of frames.slice(1).entries()) {
    const before = frames[index] ?? { x, y }
    const way = Math.hypot(x - before.x, y - before.y)
    // On a line, the hand shakes the rubber so fast too.
    assert.ok(way < 40, `${way.toFixed(0)} px in frame ${String(index)}`)
  }
})

void test('the rubber is on the paper while it takes ink, and the ink only gets less', () => {
  const frames = framesOf(LINES)
  assert.ok(frames.every(({ height, rubbed, row }) => height === 0 || rubbed === row))
  assert.equal(frames.at(-1)?.rubbed, 4)
})

void test('a rubber that lies beside the first line is there at once, and one from far away needs the whole time', () => {
  const rows = new RubberRows(LINES, UNIT, ROW_MS)
  const [near, far] = [rows.wayFrom({ x: 310, y: 210 }, 15), rows.wayFrom({ x: 1100, y: 700 }, 15)]
  assert.ok(near.ms < 120 && near.lift < 4)
  assert.ok(far.ms > 300 && far.lift === 15)
})
