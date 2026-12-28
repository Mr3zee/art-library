import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countPages, LEDGER, PAGE, placeStrip, planLedger, STRIP, stripsOn } from './ledgerPlan.ts'

const WINDOWS = [[1150, 650], [820, 600], [390, 844], [320, 568], [1920, 1080], [3440, 1440]] as const

void test('each reader has one strip, in the order of the server, for 1, 20, 200, and 1,000 readers', () => {
  for (const readers of [1, 10, 11, 20, 200, 1000]) {
    const onPages = Array.from({ length: countPages(readers) }, (_, page) => stripsOn(page, readers))
      .flatMap(({ start, end }, page) => Array.from({ length: end - start }, (_, row) => ({ index: start + row, page })))
    assert.deepEqual(onPages.map(({ index }) => index), Array.from({ length: readers }, (_, index) => index), String(readers))
    for (const { index, page } of onPages) assert.equal(placeStrip(index).page, page)
  }
})

void test('a ledger with one reader has two pages, and the second one is empty', () => {
  assert.equal(countPages(1), 2)
  assert.deepEqual(stripsOn(1, 1), { start: 1, end: 1 })
})

void test('two strips never touch, and no strip is over the title, the foot, the fold, or the edge of its page', () => {
  const tops = Array.from({ length: PAGE.strips }, (_, index) => placeStrip(index).top)
  tops.slice(1).forEach((top, index) => { assert.ok(top - (tops[index] ?? 0) > STRIP.height) })
  assert.ok((tops[0] ?? 0) >= PAGE.head)
  assert.ok((tops.at(-1) ?? 0) + STRIP.height <= LEDGER.height - PAGE.foot)
  assert.ok(STRIP.x + STRIP.width < LEDGER.width)
})

void test('the open ledger is in the window with its cover, and a strip has the height for two lines of 13 px', () => {
  for (const [width, height] of WINDOWS) {
    const name = `${String(width)}x${String(height)}`
    const { unit, hasTwoPages, fold, top } = planLedger(width, height)
    const cover = (LEDGER.width + LEDGER.over) * unit
    assert.ok(fold + cover <= width && (!hasTwoPages || fold - cover >= 0), `${name}: the cover is outside of the window at a side.`)
    assert.ok(top - LEDGER.over * unit >= 0 && top + (LEDGER.height + LEDGER.over) * unit <= height, `${name}: the cover is outside of the window above or below.`)
    assert.ok(STRIP.height * unit >= 26, `${name}: a strip has only ${String(STRIP.height * unit)} px.`)
  }
})
