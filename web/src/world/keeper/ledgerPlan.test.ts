import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countPages, COVER, LEDGER, listOf, PAGE, placeStrip, planLedger, STRIP, stripsOn } from './ledgerPlan.ts'

const WINDOWS = [[1150, 650], [820, 600], [390, 844], [320, 568], [1920, 1080], [3440, 1440]] as const

void test('each reader has one strip, in the order of the list, for 1, 20, 200, and 1,000 readers, and each slip has one after them', () => {
  for (const readers of [1, 10, 11, 20, 200, 1000]) for (const slips of [0, 1, 10, 11]) {
    const list = listOf(readers, slips)
    const onPages = Array.from({ length: countPages(list) }, (_, page) => stripsOn(page, list))
      .flatMap(({ start, end }, page) => Array.from({ length: end - start }, (_, row) => ({ index: start + row, page, row })))
    assert.deepEqual(onPages.map(({ index }) => index), Array.from({ length: readers + slips }, (_, index) => index), `${String(readers)} and ${String(slips)}`)
    for (const { index, page, row } of onPages) assert.deepEqual([placeStrip(index, list).page, placeStrip(index, list).row], [page, row])
  }
})

void test('the slips start on a page of their own, also when the page of the last reader has space', () => {
  for (const [readers, page] of [[1, 1], [9, 1], [10, 1], [11, 2], [60, 6]] as const) {
    const list = listOf(readers, 3)
    assert.deepEqual(placeStrip(readers, list), { page, row: 0, top: PAGE.head })
    assert.equal(stripsOn(page - 1, list).end, readers)
  }
})

void test('the slips stay on their page when the last reader before them is gone', () => {
  const list = listOf(10, 3, listOf(11, 3).slipPage)
  assert.equal(placeStrip(10, list).page, 2)
  assert.deepEqual(stripsOn(1, list), { start: 10, end: 10 })
})

void test('the line about slips that don\u2019t load has a page after the readers', () => {
  assert.equal(countPages(listOf(20)), 2)
  assert.equal(countPages(listOf(20), true), 3)
})

void test('a ledger with one reader has two pages, and the second one is empty', () => {
  assert.equal(countPages(listOf(1)), 2)
  assert.deepEqual(stripsOn(1, listOf(1)), { start: 1, end: 1 })
})

void test('two strips never touch, and no strip is over the title, the foot, the fold, or the edge of its page', () => {
  const tops = Array.from({ length: PAGE.strips }, (_, index) => placeStrip(index, listOf(PAGE.strips)).top)
  tops.slice(1).forEach((top, index) => { assert.ok(top - (tops[index] ?? 0) > STRIP.height) })
  assert.ok((tops[0] ?? 0) >= PAGE.head)
  assert.ok((tops.at(-1) ?? 0) + STRIP.height <= LEDGER.height - PAGE.foot)
  assert.ok(STRIP.x + STRIP.width < LEDGER.width)
})

void test('the open ledger is in the window with its cover, and a strip has the height for two lines of 13 px', () => {
  for (const [width, height] of WINDOWS) {
    const name = `${String(width)}x${String(height)}`
    const { unit, hasTwoPages, fold, top } = planLedger(width, height)
    const cover = COVER * unit
    assert.ok(fold + cover <= width && (!hasTwoPages || fold - cover >= 0), `${name}: the cover is outside of the window at a side.`)
    assert.ok(top - LEDGER.over * unit >= 0 && top + (LEDGER.height + LEDGER.over) * unit <= height, `${name}: the cover is outside of the window above or below.`)
    assert.ok(STRIP.height * unit >= 26, `${name}: a strip has only ${String(STRIP.height * unit)} px.`)
  }
})
