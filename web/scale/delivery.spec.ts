import { expect, type Page } from '@playwright/test'
import { findPaleWords, turnLampOff } from './contrast.ts'
import { callTrolley, deliveryCard, isTrolleyHere, openSlip, orderList, placeAll, sendAway, slip, slipWord } from './deliveries.ts'
import { announced, expectStill, findProblems, isbnOf, NIGHTLY, open, openWithoutScene, press, rest, START_LIMIT, test } from './room.ts'

const UNKNOWN = '9780306406157'
const MATILDA = '9780142410370'
const labels = (page: Page) => page.locator('[data-group="trolley-books"] button')
const waiting = (page: Page) => page.evaluate(() => window.room.engine.field.waiting.length)
const isbns = (count: number, first = 0) => Array.from({ length: count }, (_, index) => isbnOf(first + index))

/** A room where a list waits already. */
async function openWith(page: Page, delivery: number, more = '') {
  await page.goto(`/?room=books&books=300&delivery=${String(delivery)}${more}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

test('a list waits on the bookcase, and the keyboard gives each book its place', async ({ page }) => {
  await open(page, 300)
  await orderList(page, isbns(3))
  await expect(announced(page)).toHaveText('A delivery is ready.')
  await callTrolley(page)
  await expectStill(page)
  await expect(labels(page)).toHaveCount(3)
  // Enter opens the string and asks for the place.
  await labels(page).first().press('Enter')
  await expect(slip(page)).toContainText('Where does it go?')
  await page.keyboard.press('Escape')
  await expect(labels(page).first()).toBeFocused()
  await labels(page).first().press('Enter')
  await slipWord(page, 'Shelf 3').click()
  await expect(labels(page)).toHaveCount(2)
  await rest(page)
  // Space takes the book into the hand, and Escape puts it back.
  await labels(page).first().press('Space')
  await expect.poll(() => waiting(page)).toBe(1)
  await page.keyboard.press('Escape')
  await expect.poll(() => waiting(page)).toBe(2)
  await rest(page)
  for (const left of [1, 0]) {
    await labels(page).first().press('Enter')
    await slipWord(page, 'Wishlist wheel').click()
    await expect(labels(page)).toHaveCount(left)
    await rest(page)
  }
  // The card falls onto the empty deck and leaves with it.
  await expect.poll(() => isTrolleyHere(page)).toBe(false)
  await expect(deliveryCard(page)).toHaveCount(0)
  await rest(page)
  expect(await findProblems(page)).toEqual([])
  await expectStill(page)
})

test('the shutter waits for the script of a delivery that waits already, so the card is there from the start', async ({ page }) => {
  await page.route(/trolleyRoom/, async (route) => {
    await new Promise((resolve) => { setTimeout(resolve, 3000) })
    await route.continue()
  })
  await page.goto('/?room=books&books=300&delivery=4')
  // The shutter opens at this mark.
  await page.waitForFunction(() => performance.getEntriesByName('room still').length > 0, null, { timeout: START_LIMIT })
  expect(await page.evaluate(() => window.room.engine.objects.delivery?.isThere)).toBe(true)
})

test('"Bring them back" takes back "All to one shelf", and "Send it back" gives up the list', async ({ page }) => {
  await openWith(page, 4)
  await callTrolley(page)
  await placeAll(page, 4, 'Shelf 3')
  await openSlip(page)
  await slipWord(page, 'Bring them back').click()
  await expect.poll(() => waiting(page)).toBe(4)
  await rest(page)
  await openSlip(page)
  await slipWord(page, 'Send it back').click()
  await expect(slipWord(page, 'Really send it back?')).toBeVisible()
  await slipWord(page, 'Really send it back?').click()
  await expect(deliveryCard(page)).toHaveCount(0)
  await rest(page)
  expect(await isTrolleyHere(page)).toBe(false)
})

test('the reader corrects a line without a book, and strikes another one out', async ({ page }) => {
  await open(page, 0)
  await orderList(page, [UNKNOWN, 'a title'])
  await expect(deliveryCard(page)).toBeAttached()
  await callTrolley(page)
  await openSlip(page)
  const lines = slip(page).locator('li[data-line] button')
  await expect(lines).toHaveCount(2)
  await lines.nth(1).click()
  await slipWord(page, 'Strike it out').click()
  await expect(lines).toHaveCount(1)
  await expect(lines.first()).toBeFocused()
  await lines.first().click()
  await slip(page).getByRole('textbox').fill(MATILDA)
  await slipWord(page, 'Look again').click()
  // The slip leaves with the trolley, which fetches the book.
  await expect(deliveryCard(page)).toHaveAccessibleName('Delivery, 1 book. Unpack')
  await expect.poll(() => waiting(page)).toBe(1)
  await expect.poll(() => isTrolleyHere(page)).toBe(true)
  await expect(slip(page)).toHaveCount(0)
})

test('a line without a book gets its card by hand', async ({ page }) => {
  await open(page, 0)
  await orderList(page, [UNKNOWN])
  await callTrolley(page)
  await openSlip(page)
  await slip(page).locator('li[data-line] button').click()
  await slipWord(page, 'Write the card by hand').click()
  const card = page.locator('.catalog-card:not([inert])')
  await expect(card.getByLabel('Title', { exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.room.engine.objects.trolley?.isAway)).toBe(true)
})

test('two lists wait, and "Later" lets the other one come first', async ({ page }) => {
  await open(page, 300)
  await orderList(page, isbns(2))
  await expect(deliveryCard(page)).toBeAttached()
  await rest(page)
  await orderList(page, isbns(3, 10))
  await expect(deliveryCard(page)).toHaveAccessibleName('Delivery, 5 books. Unpack')
  await callTrolley(page)
  expect(await waiting(page)).toBe(2)
  await sendAway(page)
  await callTrolley(page)
  expect(await waiting(page)).toBe(3)
})

test('a drawer behind the trolley opens after the trolley left', async ({ page }) => {
  await openWith(page, 4)
  await callTrolley(page)
  // The trolley hides the drawer from the pointer, but not from the keyboard.
  await page.locator('[data-object="drawer-1"]').press('Enter')
  await expect(page.locator('.catalog-card:not([inert])')).toHaveAttribute('data-still', 'true')
  expect(await isTrolleyHere(page)).toBe(false)
  await expect(deliveryCard(page)).toHaveAccessibleName('Delivery, 4 books. Unpack')
})

test('a place that fails puts the book back on the deck', async ({ page }) => {
  await openWith(page, 4)
  await callTrolley(page)
  await labels(page).first().press('Enter')
  await page.evaluate(() => { window.room.failNextChange() })
  await slipWord(page, 'Shelf 3').click()
  await expect(page.locator('.slip:not([inert])')).toBeVisible()
  await rest(page)
  expect(await waiting(page)).toBe(4)
})

test('each string is tied again after the reader was in another room', async ({ page }) => {
  await openWith(page, 14)
  await callTrolley(page)
  const bows = page.locator('[data-object^="trolley-bow"]')
  await expect(bows).toHaveCount(2)
  await bows.first().press('Enter')
  await expect(bows).toHaveCount(1)
  for (const [way, room] of [['way-right', 'films'], ['way-left', 'books']] as const) {
    await press(page, way)
    await page.waitForFunction((room) => document.querySelector(`[data-object="${room === 'films' ? 'way-left' : 'delivery-card'}"]`) !== null, room, { timeout: START_LIMIT })
    await rest(page)
  }
  await callTrolley(page)
  await expect(bows).toHaveCount(2)
})

test('in a narrow window, the trolley comes from beyond the edge of the window', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openWith(page, 4)
  await page.evaluate(() => {
    const { engine } = window.room
    const places: number[] = []
    Object.assign(window, { places })
    const tick = engine.motor.tick.bind(engine.motor)
    engine.motor.tick = (...values) => {
      tick(...values)
      const { trolley } = engine.objects
      if (trolley && !trolley.isAway) places.push(engine.project(trolley.place.x + trolley.shift + 424, trolley.place.top, 26).x)
    }
  })
  await callTrolley(page)
  const places = await page.evaluate(() => (window as unknown as { places: number[] }).places)
  expect(places[0]).toBeLessThanOrEqual(20)
  expect(places.at(-1)).toBeGreaterThan(200)
  for (const [index, place] of places.entries()) expect(place).toBeGreaterThanOrEqual((places[index - 1] ?? place) - 0.01)
})

test('the words on the packing slip are easy to read, also at night', { tag: NIGHTLY }, async ({ page }) => {
  await openWith(page, 6, '&missing=2')
  const problems: string[] = []
  for (const light of ['day', 'night']) {
    if (light === 'night') await turnLampOff(page)
    await callTrolley(page)
    await openSlip(page)
    problems.push(...(await findPaleWords(page, `${light}, the list`)))
    await slip(page).locator('li[data-line] button').first().click()
    await rest(page)
    problems.push(...(await findPaleWords(page, `${light}, a line`)))
    await slipWord(page, 'Back').click()
    await slipWord(page, 'All to one shelf').click()
    await rest(page)
    problems.push(...(await findPaleWords(page, `${light}, the shelves`)))
    await slipWord(page, 'Back').click()
    await slipWord(page, 'Later').click()
    await expect.poll(() => isTrolleyHere(page)).toBe(false)
    await rest(page)
  }
  expect(problems).toEqual([])
})

test('without WebGL, the slip is a page with each waiting book', async ({ page }) => {
  await openWithoutScene(page, '/?room=books&books=20&delivery=3&missing=1')
  await deliveryCard(page).press('Enter')
  const books = slip(page).locator('li:not([data-line]) button')
  await expect(books).toHaveCount(3)
  await books.first().click()
  await expect(slip(page)).toContainText('Where does it go?')
  await slipWord(page, 'Wishlist wheel').click()
  await expect(books).toHaveCount(2)
  await slipWord(page, 'All to the wheel').click()
  await expect(books).toHaveCount(0)
  await slipWord(page, 'Bring them back').click()
  await expect(books).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(slip(page)).toHaveCount(0)
  await expect(deliveryCard(page)).toBeFocused()
})
