import { expect, type Page } from '@playwright/test'
import { budgetsOf, expectFramesInBudgets } from './frameBudgets.ts'
import { installRecorder, record } from './recorder.ts'
import { expectStill, NIGHTLY, objectOf, open, rest, shelfOf, someBook, START_LIMIT, test, wheel } from './room.ts'
import { expectSolid } from './watch.ts'

/** The trays of the wheel, and the ones that stand in front at rest. */
const TRAYS = 3
const FRONT = 2
/** Many books on the wishlist. */
const MANY = 2000

interface Frame {
  /** The turn of the wheel in trays. */
  turn: number
  /** The place of the pointer in the pile, in boards. */
  progress: number
  /** The board of each book that the picture has. */
  books: Record<string, number>
}

/** Looks at the wheel in each frame from now on. */
const watchWheel = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const frames: Frame[] = []
  Object.assign(window, { wheelFrames: frames })
  const draw = engine.draw.bind(engine)
  engine.draw = () => {
    draw()
    const { cart } = engine.travels
    const books = window.room.books.filter(({ area, mode }) => area === 'cart' && mode === 'shelf').map(({ itemId, board }) => [itemId, board])
    frames.push({ turn: cart.position / engine.room.row, progress: cart.progress, books: Object.fromEntries(books) as Record<string, number> })
  }
})
const framesOf = (page: Page) => page.evaluate(() => (Reflect.get(window, 'wheelFrames') as Frame[]).splice(0))

const isWhole = (turn: number) => Math.abs(turn - Math.round(turn)) < 1e-6
const boardsOf = ({ books }: Frame) => [...new Set(Object.values(books))].sort((a, b) => a - b)

/** The load of a tray changes only while the wheel is at a whole tray. There, nobody sees the trays behind the front ones. */
function expectHiddenChanges(frames: Frame[]) {
  for (const [index, frame] of frames.entries()) {
    const before = frames[index - 1]
    if (!before || isWhole(frame.turn) || isWhole(before.turn)) continue
    expect(frame.books, `The books change at ${frame.turn.toFixed(3)} trays.`).toEqual(before.books)
  }
}

const middleOf = (page: Page) => page.evaluate(() => {
  const { left, right, top, bottom } = window.room.openings.cart
  return { x: (left + right) / 2, y: (top + bottom) / 2 }
})
const crank = (page: Page) => page.locator('[data-object="crank"]')

test('the wheel turns by whole trays, and each load changes behind the front trays', async ({ page }) => {
  await open(page, MANY)
  await watchWheel(page)
  const { x, y } = await middleOf(page)
  await page.mouse.move(x, y)
  await wheel(page, 150)
  await rest(page)
  const first = await shelfOf(page, 'cart')
  expect(first).toBeGreaterThan(0)
  expect(first % 1).toBe(0)
  const frames = await framesOf(page)
  expect(frames.some(({ turn }) => !isWhole(turn)), 'The wheel turns, and it does not jump.').toBe(true)
  expectHiddenChanges(frames)
  const last = frames.at(-1)
  expect(last && boardsOf(last), 'At rest, only the front trays have books.').toEqual([first, first + 1])
  await expectStill(page)
})

test('the crank turns the wheel while the hand holds it, and one press is one tray', async ({ page }) => {
  await open(page, MANY)
  await watchWheel(page)
  const grip = await objectOf(page, 'crank')
  await page.mouse.move(grip.x, grip.y)
  await page.mouse.down()
  await page.mouse.move(grip.x, grip.y + 45, { steps: 6 })
  await page.waitForFunction(() => window.room.scroll.cart > window.room.scroll.row * 1.2)
  await page.mouse.up()
  await rest(page)
  const held = await shelfOf(page, 'cart')
  expect(held % 1).toBe(0)
  expectHiddenChanges(await framesOf(page))
  await crank(page).press('ArrowDown')
  await rest(page)
  expect(await page.evaluate(() => window.room.engine.travels.cart.shelf)).toBe(held + 1)
  await crank(page).press('ArrowUp')
  await rest(page)
  expect(await page.evaluate(() => window.room.engine.travels.cart.shelf)).toBe(held)
})

test('a far jump has at most two full turns, and the pointer goes the whole way', async ({ page }) => {
  await open(page, MANY)
  await watchWheel(page)
  for (const key of ['End', 'Home']) {
    await crank(page).press(key)
    await rest(page)
    const frames = await framesOf(page)
    const [from, to] = [frames[0], frames.at(-1)]
    if (!from || !to) throw new Error('The wheel drew no picture.')
    expect(Math.abs(to.turn - from.turn), key).toBeLessThanOrEqual(2 * TRAYS)
    expect(isWhole(to.turn), key).toBe(true)
    expectHiddenChanges(frames)
    const last = await page.evaluate(() => window.room.engine.travels.cart.lastShelf)
    expect(last).toBeGreaterThan(2 * TRAYS)
    const board = key === 'End' ? last : 0
    expect(to.progress, key).toBe(board)
    expect(boardsOf(to), key).toEqual([board, board + 1])
    // The pointer goes only in one direction, and it passes the middle of the scale.
    const way = frames.map(({ progress }) => key === 'End' ? progress : last - progress)
    expect(way.every((value, index) => value >= (way[index - 1] ?? 0) - 1e-6), key).toBe(true)
    expect(way.some((value) => value > last * 0.3 && value < last * 0.7), key).toBe(true)
  }
})

test('with a few books, the wheel stands still', async ({ page }) => {
  await open(page, 0)
  const before = await page.evaluate(() => window.room.books.filter(({ area }) => area === 'cart').map(({ itemId, board }) => [itemId, board]))
  expect(before.length).toBeGreaterThan(0)
  expect(before.every(([, board]) => Number(board) < FRONT)).toBe(true)
  const { x, y } = await middleOf(page)
  await page.mouse.move(x, y)
  await wheel(page, 400)
  await crank(page).press('End')
  await rest(page)
  expect(await shelfOf(page, 'cart')).toBe(0)
  expect(await page.evaluate(() => window.room.books.filter(({ area }) => area === 'cart').map(({ itemId, board }) => [itemId, board]))).toEqual(before)
})

test('nothing passes through the wheel, its trays, or their books in a turn', async ({ page }) => {
  await open(page, MANY)
  const { x, y } = await middleOf(page)
  await page.mouse.move(x, y)
  await expectSolid(page, 'some trays further', async () => { await wheel(page, 500) })
  await expectSolid(page, 'one tray back', async () => { await wheel(page, -150) })
  await expectSolid(page, 'to the end', async () => { await crank(page).press('End') })
  const book = await someBook(page, 'cart')
  const goal = await someBook(page)
  await expectSolid(page, 'a book of the wheel goes to a shelf', async () => {
    await page.mouse.move(book.x, book.y)
    await page.mouse.down()
    await page.mouse.move(goal.x, goal.y, { steps: 15 })
    await rest(page)
    await page.mouse.up()
  })
  expect(await page.evaluate((itemId) => window.room.books.find((each) => each.itemId === itemId)?.area, book.itemId)).toBe('bookcase')
})

test('a full tray gives its last books to the next one, and a new tray comes in unseen', async ({ page }) => {
  await open(page, MANY)
  await watchWheel(page)
  const front = () => page.evaluate(() => window.room.books.filter(({ area }) => area === 'cart').map(({ itemId, board }) => [itemId, board] as const))
  const turns: number[] = []
  // The first books fill the two trays, so a later one needs a new tray.
  for (let count = 0; count < 8 && !turns.some((turn) => turn < 0); count++) {
    const before = await front()
    const book = await page.evaluate(() => {
      const unread = new Set([...document.querySelectorAll('.mirror [data-item]')].filter((each) => /, Unread/.test(each.textContent)).map((each) => each.getAttribute('data-item')))
      const { top, bottom } = window.room.openings.bookcase
      const found = window.room.books.find((each) => each.area === 'bookcase' && unread.has(each.itemId) && each.top > top && each.bottom < bottom)
      return found && { itemId: found.itemId, x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
    })
    if (!book) throw new Error('There is no unread book in the view.')
    const goal = await page.evaluate(() => {
      const first = window.room.books.filter(({ area, board }) => area === 'cart' && board === 0).sort((a, b) => a.left - b.left)[0]
      return first && { x: first.left + 2, y: (first.top + first.bottom) / 2 }
    })
    if (!goal) throw new Error('The first tray is empty.')
    await expectSolid(page, `book ${String(count + 1)}`, async () => {
      await page.mouse.move(book.x, book.y)
      await page.mouse.down()
      await page.mouse.move(goal.x, goal.y, { steps: 15 })
      await rest(page)
      // In front of a full tray, the hand moves no other book.
      expect((await front()).filter(([itemId]) => itemId !== book.itemId)).toEqual(before)
      await page.mouse.up()
    })
    const after = new Map(await front())
    expect(after.get(book.itemId)).toBe(0)
    const first = before.filter(([, board]) => board === 0)
    const crossed = first.filter(([itemId]) => after.get(itemId) === 1)
    expect(crossed).toEqual(first.slice(first.length - crossed.length))
    const frames = await framesOf(page)
    expectHiddenChanges(frames)
    turns.push(...frames.map(({ turn }) => turn))
  }
  expect(Math.min(...turns), 'The wheel turns back until the later trays are behind the front ones.').toBeCloseTo(-1, 3)
  expect(await shelfOf(page, 'cart')).toBe(0)
})

for (const name of ['books', 'films'] as const) {
  test(`the wheel keeps the budgets of a frame when its trays get other things, in the room "${name}"`, { tag: NIGHTLY }, async ({ page }) => {
    await page.goto(`/?room=${name}&books=${String(MANY)}`)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await rest(page)
    await installRecorder(page)
    const budgets = await budgetsOf(page)
    const press = async (key: string) => { await crank(page).press(key) }
    const carry = async () => {
      const goal = await someBook(page, 'cart')
      const itemId = await page.evaluate(() => {
        // Only a thing without a line on its card can go to the wishlist.
        const isFresh = (itemId: string) => {
          const thing = window.room.engine.field.bookOf(itemId)
          return thing?.reads.length === 0 && !thing.opinion
        }
        const { top, bottom } = window.room.openings.bookcase
        return window.room.books.find((each) => each.area === 'bookcase' && isFresh(each.itemId) && each.top > top && each.bottom < bottom)?.itemId
      })
      const from = await page.evaluate((itemId) => window.room.books.find((each) => each.itemId === itemId), itemId)
      if (!from) throw new Error('No thing on the shelves can go to the wheel.')
      await page.mouse.move((from.left + from.right) / 2, (from.top + from.bottom) / 2)
      await page.mouse.down()
      await page.mouse.move(goal.x, goal.y, { steps: 15 })
      await rest(page)
      await page.mouse.up()
      await rest(page)
      expect(await page.evaluate((itemId) => window.room.books.find((each) => each.itemId === itemId)?.area, from.itemId)).toBe('cart')
    }
    const motions = [['one tray', () => press('ArrowDown')], ['to the end', () => press('End')], ['to the start', () => press('Home')], ['a thing comes to a full tray', carry], ['one more', carry]] as const
    for (const [motion, run] of motions) {
      const { frames } = await record(page, run, rest)
      expect(frames.length, motion).toBeGreaterThan(3)
      expectFramesInBudgets(`${motion}, ${name}`, frames, budgets)
    }
  })
}
