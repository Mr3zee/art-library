import assert from 'node:assert/strict'
import test from 'node:test'
import { PAD, padMiddle } from '../papers/padPlace.ts'
import { cutsLine, NOTE_CORNER_MM, notePose, noteSheets, shadeBelow } from './noteShape.ts'

const pages = (width: number, height: number) => ({ width, height, pocket: { left: -width * 0.92, top: height * 0.72, width: width * 0.84, height: height * 0.2 } })

void test('the folded note stands out of the pocket by one line, and it leaves the right side to the ink pad', () => {
  for (const [width, height] of [[95, 150], [136, 210], [200, 300]] as const) {
    const all = pages(width, height)
    const { folded, open } = noteSheets(all)
    assert.ok(Math.abs(all.pocket.top - folded.top - NOTE_CORNER_MM) < 1e-9)
    assert.ok(folded.top + folded.height < all.pocket.top + all.pocket.height)
    assert.ok(folded.left > all.pocket.left)
    assert.ok(folded.left + folded.width < padMiddle(all.pocket, 1) - PAD.width / 2)
    assert.ok(open.left > 10 && open.left + open.width < width && open.top > 0 && open.top + open.height < height)
  }
})

void test('no shadow of the note shows below its pocket', () => {
  const { pocket, ...page } = pages(136, 210)
  const { folded } = noteSheets({ pocket, ...page })
  for (let out = 0; out <= folded.height; out += 0.5) {
    assert.ok(folded.top + folded.height - out + shadeBelow(out) <= pocket.top + pocket.height + 1e-9)
  }
  assert.ok(shadeBelow(folded.height) > 4)
})

void test('the note leaves the pocket before it goes to the side, and it lies flat at both ends', () => {
  assert.deepEqual(notePose(0), { rise: 0, cross: 0, lift: 0, side: 0, upper: 0, lower: 0 })
  assert.deepEqual(notePose(1), { rise: 1, cross: 1, lift: 0, side: 1, upper: 1, lower: 1 })
  for (let value = 0; value <= 1; value += 0.01) {
    const { rise, cross, lift, side, upper } = notePose(value)
    if (rise < 0.98) assert.ok(lift < 0.01)
    if (cross > 0) assert.ok(rise === 1 && (lift > 0.2 || cross === 1))
    if (upper > 0.05) assert.ok(side > 0.9)
  }
})

void test('no edge of the open note goes through a printed line of the title page', () => {
  for (let height = 150; height <= 300; height++) {
    const { open } = noteSheets(pages(height * 0.65, height))
    assert.ok(open.top > 0 && open.top + open.height < height)
    for (const edge of [open.top, open.top + open.height]) assert.equal(cutsLine(edge, height), false, `The edge at ${edge.toFixed(1)} mm cuts a line on a page of ${String(height)} mm.`)
  }
})
