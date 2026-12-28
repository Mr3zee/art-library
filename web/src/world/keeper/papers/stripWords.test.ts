import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isFront } from '../../friends/quad.ts'
import { INVITE_SHEET, placePanels, READER_SHEET } from './stripForm.ts'
import { coverOf, halfOutline, hiddenOf, quadsOf } from './stripWords.ts'

const SCREEN = { width: 1150, height: 650 }
const FIRST = { left: 588, top: 142, width: 429, height: 46 }

void test('on a flat strip, the words of each panel are directly below the ones before', () => {
  for (const [index, [a, b, c]] of quadsOf(placePanels(1, READER_SHEET.panels), FIRST, READER_SHEET.width, SCREEN, 0.23).entries()) {
    assert.ok(Math.abs(a.x - FIRST.left) < 0.01 && Math.abs(b.x - FIRST.left - FIRST.width) < 0.01)
    assert.ok(Math.abs(a.y - FIRST.top - index * (FIRST.width * 19) / 176) < 0.6)
    assert.ok(c.y > a.y)
  }
})

void test('a panel hides the words below it until it is unfolded', () => {
  const covers = (open: number) => Array.from({ length: READER_SHEET.panels }, (_, index) => coverOf(index, placePanels(open, READER_SHEET.panels)))
  assert.deepEqual(covers(1), [0, 0, 0, 0, 0])
  assert.deepEqual(covers(0).map(Math.round), [0, 1, 0, 1, 0])
})

void test('while a strip unfolds, the words of one panel are never over the words of another one', () => {
  for (const size of [READER_SHEET, INVITE_SHEET]) for (let step = 0; step <= 200; step++) {
    const panels = placePanels(step / 200, size.panels)
    const quads = quadsOf(panels, FIRST, size.width, SCREEN, 0.23)
    let end = -Infinity
    for (const [index, quad] of quads.entries()) {
      const [hidden, covered] = [hiddenOf(index, quads), coverOf(index, panels)]
      if (!isFront(quad) || hidden + covered >= 1) continue
      const height = quad[2].y - quad[0].y
      const top = quad[0].y + hidden * height
      assert.ok(top > end - 1, `The words of panel ${String(index)} begin ${(end - top).toFixed(1)} px too high at ${String(step / 200)}.`)
      end = quad[2].y - covered * height
    }
  }
})

void test('the two halves of a torn strip meet in one line', () => {
  for (const size of [READER_SHEET, INVITE_SHEET]) assert.deepEqual(halfOutline(7, 'left', size).slice(1, -1), halfOutline(7, 'right', size).slice(1, -1).reverse())
})
