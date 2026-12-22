import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../design/validate.ts'
import { bayLeft, composeRoom } from './layout.ts'

const design = new URL('../design/warm-study.design.json', import.meta.url)
const { tokens } = parseDesign(JSON.parse(readFileSync(design, 'utf8')))

const windows = [
  [1150, 650], [1000, 600], [1300, 700], [1440, 900], [1920, 1080], [2560, 1100], [834, 1112],
  [390, 844], [844, 390], [3440, 1440], [500, 2000], [1600, 300], [320, 320],
] as const

const SHELVES = [330, 420, 280, 900, 0]

void test('all furniture is inside of the view at each size of the window', () => {
  for (const [width, height] of windows) {
    for (const shelves of [1, 5, 35]) {
      const name = `${String(width)}x${String(height)} with ${String(shelves)} shelves`
      const layout = composeRoom(width, height, 256, Array.from({ length: shelves }, () => 330), tokens)
      const { view, bookcase, opening, cart } = layout
      assert.ok(Math.abs(view.width * layout.scale - width) < 0.01 && Math.abs(view.height * layout.scale - height) < 0.01, name)
      assert.ok(bookcase.left > 0 && bookcase.bottom > 0 && bookcase.top < view.height, name)
      assert.ok(cart.left > bookcase.right && cart.right < view.width && cart.bottom > 0, name)
      assert.ok(layout.visibleRows >= 1 && Math.abs(opening.top - opening.bottom - layout.visibleRows * layout.row) < 0.01, name)
      assert.ok(layout.bayWidth >= tokens['size.bay-min'] - 0.1, name)
      const end = bayLeft(layout, layout.bays - 1, tokens) + layout.bayWidth + tokens['size.stile']
      assert.ok(Math.abs(end - bookcase.right) < 0.01, name)
    }
  }
})

void test('a small change of the window never makes a large change of the scale without a new number of boards', () => {
  let last = composeRoom(700, 800, 256, SHELVES, tokens)
  for (let width = 701; width < 2600; width += 7) {
    const next = composeRoom(width, 800, 256, SHELVES, tokens)
    if (next.visibleRows === last.visibleRows) assert.ok(Math.abs(next.scale / last.scale - 1) < 0.05, String(width))
    last = next
  }
})

void test('a small library has fewer closed doors than a large one', () => {
  const small = composeRoom(1920, 1080, 256, [330, 420, 280], tokens)
  const large = composeRoom(1920, 1080, 256, Array.from({ length: 35 }, () => 900), tokens)
  assert.ok(small.visibleRows < large.visibleRows)
})
