import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LEDGER, listOf, planLedger } from './ledgerPlan.ts'
import { INVITES, letterOf, NO_LETTER, tabsOf, tabSides } from './ledgerTabs.ts'

const { unit } = planLedger(1440, 860)
const LETTERS = Array.from({ length: 26 }, (_, index) => String.fromCharCode(97 + index))
/** Two readers for each letter, after three names without a letter. */
const NAMES = ['-dash', '4th_floor', '_low', ...LETTERS.flatMap((letter) => [`${letter}a`, `${letter}b`])]

void test('only a letter with a reader has a tab, and it is on the page of its first strip', () => {
  const names = ['ada', 'agnes', 'bruno', ...Array.from({ length: 8 }, (_, index) => `carl${String(index)}`), 'emil']
  const tabs = tabsOf(names, listOf(names.length), unit)
  assert.deepEqual(tabs.map(({ name, index, page }) => [name, index, page]), [['A', 0, 0], ['B', 2, 0], ['C', 3, 0], ['E', 11, 1]])
})

void test('the names that start with a digit or a sign have one tab', () => {
  assert.deepEqual(['-dash', '4th_floor', '_low', 'ada'].map(letterOf), [NO_LETTER, NO_LETTER, NO_LETTER, 'A'])
  assert.deepEqual(tabsOf(NAMES, listOf(NAMES.length), unit).slice(0, 2).map(({ name, index }) => [name, index]), [[NO_LETTER, 0], ['A', 3]])
})

void test('the tab of the invites is the lowest one, and it is on the first page of the slips', () => {
  const tab = tabsOf(['ada', 'bruno'], listOf(2, 3), unit).at(-1)
  assert.deepEqual([tab?.name, tab?.index, tab?.page], [INVITES, 2, 1])
  assert.ok(tabsOf(['ada'], listOf(1), unit).every(({ name }) => name !== INVITES), 'A ledger without an open invite has the tab.')
})

void test('no two tabs touch, no tab is over the end of the page, and no letter is lost in a low window', () => {
  for (const [width, height] of [[1440, 860], [667, 375], [844, 390], [320, 568]] as const) {
    const name = `${String(width)}x${String(height)}`
    const plan = planLedger(width, height)
    const tabs = tabsOf(NAMES, listOf(NAMES.length, 3), plan.unit)
    tabs.forEach(({ top, height: high }, at) => {
      assert.ok(top + high <= (tabs[at + 1]?.top ?? LEDGER.height), `${name}: the tab ${String(at)} is over the next one.`)
      assert.ok(high * plan.unit > 13, `${name}: the tab ${String(at)} has only ${String(high * plan.unit)} px.`)
    })
    assert.equal(tabs[0]?.index, 0)
    assert.equal(tabs.at(-1)?.name, INVITES)
  }
})

void test('with two pages, a tab is on the side of its leaf, and it goes over with it', () => {
  const [still, turning] = [tabSides(1, 1, true), tabSides(0, 1, true)]
  assert.deepEqual([0, 1, 2, 3, 4].map((page) => still('left', page)), [true, true, true, false, false])
  assert.deepEqual([0, 1, 2, 3, 4].map((page) => still('right', page)), [false, false, false, true, true])
  assert.deepEqual([0, 1, 2, 3].map((page) => turning('front', page)), [false, true, true, false])
})

void test('with one page, all tabs are at its visible edge, also those of the turned pages, and also while a leaf turns', () => {
  for (const [low, high] of [[0, 0], [3, 3], [1, 2]] as const) {
    const hasTab = tabSides(low, high, false)
    for (const page of [0, 1, 2, 3, 4]) assert.deepEqual((['left', 'right', 'front', 'back'] as const).filter((side) => hasTab(side, page)), ['right'])
  }
})
