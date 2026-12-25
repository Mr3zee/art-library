import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countLines, EMPTY_CARD, findByLetter, followCards, initialOf, isAtRight, lastSpread, layOutPages, PAGE_FOOT, PAGE_HEAD, pagesOfSpread, placeTab } from './addressPages.ts'
import { BOOK, planBook } from './bookPlan.ts'

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })
const EMPTY = 50
const compare = (one: string, other: string) => collator.compare(one, other)
const cardsOf = (names: readonly string[], height = 56) => names.map((sortName, index) => ({ id: String(index), sortName, height }))
const lay = (names: readonly string[], height = 547) => layOutPages({ cards: cardsOf(names), hidden: [], blocks: [], empty: EMPTY, isSplit: false }, height, compare)
const many = Array.from({ length: 200 }, (_, index) => `${String.fromCharCode(65 + Math.floor((index * 26) / 200))}name ${String(index)}`)

void test('a book without friends has the empty card beside the pocket, then "What friends see", and the last page', () => {
  const { pages, tabs } = lay([])
  assert.deepEqual(pages.map(({ kind }) => kind), ['cover', 'cards', 'sharing', 'blocked'])
  assert.deepEqual(tabs, [])
})

void test('a card "What friends see" that needs two pages has them one after the other, also without friends', () => {
  const kindsOf = (names: readonly string[]) => layOutPages({ cards: cardsOf(names), hidden: [], blocks: [], empty: EMPTY, isSplit: true }, 451, compare).pages.map(({ kind }) => kind)
  assert.deepEqual(kindsOf([]), ['cover', 'cards', 'sharing', 'rooms', 'blocked'])
  assert.deepEqual(kindsOf(['Kim']), ['cover', 'sharing', 'rooms', 'cards', 'blocked'])
})

void test('the tabs of an open book stay, and each one leads to its first card after a new card came', () => {
  const before = lay(many)
  const after = lay([...many, 'Aa new one', 'Zz new one'].sort(compare))
  const tabs = followCards(before.tabs, after.letters, compare)
  assert.deepEqual(tabs.map(({ letter }) => letter), before.tabs.map(({ letter }) => letter))
  assert.deepEqual(tabs, after.letters)
  // The only card with a letter is gone.
  assert.equal(followCards([{ letter: 'B', page: 9 }], [{ letter: 'A', page: 2 }, { letter: 'C', page: 3 }], compare)[0]?.page, 3)
})

void test('200 friends have 8 cards on a page, in their order, and each letter has a tab', () => {
  const { pages, tabs } = lay(many)
  const cards = pages.flatMap((page) => (page.kind === 'cards' ? [page.cards] : []))
  assert.equal(cards.length, 26)
  assert.deepEqual(cards.flat().map(({ id }) => id), [EMPTY_CARD, ...many.map((_, index) => String(index))])
  assert.equal(tabs.length, 26)
  for (const { letter, page } of tabs) {
    const leaf = pages[page]
    assert.ok(leaf.kind === 'cards' && leaf.cards.some(({ id }) => many[Number(id)]?.charAt(0) === letter))
  }
})

void test('no card leaves its page, also with a long address', () => {
  for (const height of [300, 413, 547]) {
    const { pages } = layOutPages({ cards: many.map((sortName, index) => ({ id: String(index), sortName, height: index % 7 === 0 ? 170 : 56 })), hidden: [], blocks: [], empty: EMPTY, isSplit: false }, height, compare)
    for (const page of pages) {
      if (page.kind !== 'cards') continue
      let bottom = PAGE_HEAD - 1
      for (const card of page.cards) {
        assert.ok(card.top > bottom)
        bottom = card.top + card.height
      }
      assert.ok(bottom <= height - PAGE_FOOT)
    }
  }
})

void test('letters with an accent share a tab, and names without a letter have one', () => {
  assert.deepEqual(lay(['42', '7up', 'Emil', 'Émile', 'Zoe', 'Анна']).tabs.map(({ letter }) => letter), ['#', 'E', 'Z', 'А'])
  assert.equal(initialOf('  kim'), 'K')
  assert.equal(initialOf('村上'), '村')
})

void test('more letters than the edge has space for share the tabs', () => {
  const names = Array.from({ length: 60 }, (_, index) => String.fromCodePoint(0x4e00 + index))
  const { tabs } = lay(names, 413)
  assert.ok(tabs.length <= 22 && tabs.length > 10)
  assert.equal(tabs[0]?.letter, names[0])
  const last = placeTab(tabs.length - 1, tabs.length, BOOK.height)
  assert.ok(last.top + last.height < 1)
})

void test('the pages of a spread', () => {
  assert.deepEqual(pagesOfSpread(3, true), { left: 6, right: 7 })
  assert.deepEqual(pagesOfSpread(3, false), { left: null, right: 3 })
  assert.equal(lastSpread(5, true), 2)
  // The page at the left is the back of a leaf that is turned already.
  assert.deepEqual([5, 6, 7].map((page) => isAtRight(page, 3, true)), [false, false, true])
})

void test('a typed letter goes to the next name and starts again', () => {
  const cards = cardsOf(['Ada', 'Kim', 'Kurt', 'Zoe'])
  assert.equal(findByLetter(cards, 'k', null, compare), '1')
  assert.equal(findByLetter(cards, 'k', '1', compare), '2')
  assert.equal(findByLetter(cards, 'k', '2', compare), '1')
  assert.equal(findByLetter(cards, 'x', null, compare), null)
})

void test('a text breaks at any letter', () => {
  const measure = (text: string) => text.length * 10
  assert.equal(countLines('', 100, measure), 1)
  assert.equal(countLines('a'.repeat(10), 100, measure), 1)
  assert.equal(countLines('a'.repeat(11), 100, measure), 2)
})

void test('the open book is inside of each window', () => {
  for (const [width, height] of [[1150, 650], [2560, 1100], [820, 600], [700, 500], [699, 900], [390, 844], [1150, 360]] as const) {
    const plan = planBook(width, height)
    assert.equal(plan.hasTwoPages, width >= 700)
    assert.ok(plan.top > 0 && plan.top + plan.height < height, `${String(width)}x${String(height)}`)
    assert.ok(plan.fold + plan.width < width)
    if (plan.hasTwoPages) assert.ok(plan.fold - plan.width > 0)
  }
})
