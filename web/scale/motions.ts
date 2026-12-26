import type { Page } from '@playwright/test'
import { objectOf, press, rest, someBook } from './room.ts'

/** An action of the reader that moves the room. The motions depend on each other, so run them in their order. */
export interface Motion {
  name: string
  /** Not measured. */
  prepare?: (page: Page) => Promise<void>
  start: (page: Page) => Promise<void>
}

const bookPage = (page: Page) => page.locator('.page')
/**
 * Waits until an element is in the page, or until none is there. An `expect` that isn't fulfilled yet writes a text of the
 * complete page. With slow scripts, this work stops the frames for a second, and the measurement shows it as the room's.
 */
const waitFor = (page: Page, selector: string, isThere = true) =>
  page.waitForFunction(({ selector, isThere }) => (document.querySelector(selector) !== null) === isThere, { selector, isThere })

/** The next room can still load when the key is up. The motion runs when the room changes. */
const goToRoom = async (page: Page, key: string, id: string) => {
  await page.keyboard.press(key)
  await page.waitForFunction((id) => window.room.engine.description.id === id, id)
}

/** All motions of the room that a reader sees often, with a large library. */
export const MOTIONS: readonly Motion[] = [
  { name: 'lever', start: (page) => press(page, 'lever') },
  {
    name: 'scroll',
    prepare: async (page) => { await page.mouse.move(400, 300); await rest(page) },
    start: async (page) => { for (let count = 0; count < 12; count++) await page.mouse.wheel(0, 120) },
  },
  {
    name: 'tidy up',
    prepare: async (page) => {
      await page.mouse.move(3, 3)
      await page.locator('[data-object="duster"]').focus()
      await page.keyboard.press('Enter')
      await waitFor(page, '[role="menuitem"]:focus')
      await page.keyboard.press('ArrowRight')
      await rest(page)
    },
    start: (page) => page.keyboard.press('Enter'),
  },
  {
    name: 'book out',
    start: async (page) => {
      const { x, y } = await someBook(page)
      await page.mouse.click(x, y)
      await waitFor(page, '.page[data-ready="true"]')
    },
  },
  { name: 'note out', start: (page) => bookPage(page).getByRole('button', { name: /private note/i }).first().click() },
  { name: 'note in', start: (page) => page.keyboard.press('Escape') },
  { name: 'write a line', start: (page) => bookPage(page).getByRole('button', { name: 'Write a line' }).click() },
  { name: 'stamp wheel', start: (page) => page.locator('.stamp-wheel').click() },
  { name: 'stamp', start: (page) => page.locator('.entry .page-rating button').nth(7).click() },
  {
    name: 'book back',
    prepare: async (page) => { await page.keyboard.press('Escape'); await rest(page) },
    start: async (page) => {
      for (let count = 0; count < 3 && (await bookPage(page).count()) > 0; count++) {
        await page.keyboard.press('Escape')
        await page.waitForTimeout(100)
      }
    },
  },
  {
    name: 'drag a book',
    prepare: async (page) => { await page.mouse.move(3, 3); await rest(page) },
    start: async (page) => {
      const from = await someBook(page)
      const to = await someBook(page, 'bookcase', 1)
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x + 40, to.y, { steps: 40 })
      await page.mouse.up()
    },
  },
  {
    name: 'drag a label',
    prepare: async (page) => { await page.mouse.move(3, 3); await rest(page) },
    start: async (page) => {
      const names = await page.evaluate(() => [...document.querySelectorAll('[data-object^="label "]')].map((each) => each.getAttribute('data-object') ?? '').filter((name) => window.room.object(name) !== null))
      const from = await objectOf(page, names[0] ?? '')
      const to = await objectOf(page, names[1] ?? '')
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y, { steps: 40 })
      await page.mouse.up()
    },
  },
  {
    name: 'crated book up',
    prepare: async (page) => { await page.mouse.move(3, 3); await rest(page) },
    start: (page) => page.locator('[data-object^="crate-book"]').first().press('Enter'),
  },
  {
    name: 'crated book out',
    start: async (page) => {
      await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
      await waitFor(page, '.page[data-ready="true"]')
    },
  },
  { name: 'crated book back', start: async (page) => { await page.keyboard.press('Escape'); await waitFor(page, '.page', false) } },
  {
    name: 'out of the crate',
    prepare: async (page) => { await page.locator('[data-object^="crate-book"]').first().press('Enter'); await rest(page) },
    start: (page) => page.locator('.crate-strip').getByRole('button', { name: /^Put it back on/ }).click(),
  },
  {
    name: 'into the crate',
    prepare: async (page) => { await page.mouse.move(3, 3); await rest(page) },
    start: async (page) => {
      const { x, y } = await objectOf(page, 'crate')
      // The way is as long as the one of "drag a book".
      const from = await page.evaluate((x) => {
        const thin = window.room.books.filter((book) => book.mode === 'shelf' && book.area === 'bookcase' && book.top > 0 && book.bottom < innerHeight && book.thickness < 20 && book.right < x - 200).sort((a, b) => b.x - a.x)[0]
        if (!thin) throw new Error('There is no book.')
        return { x: (thin.left + thin.right) / 2, y: (thin.top + thin.bottom) / 2 }
      }, x)
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(x, y - 60, { steps: 40 })
      await page.mouse.up()
    },
  },
  { name: 'floor opens', prepare: async (page) => { await page.mouse.move(3, 3); await rest(page) }, start: (page) => press(page, 'crate-ring') },
  { name: 'floor closes', start: (page) => page.keyboard.press('Escape') },
  { name: 'books fall', prepare: async (page) => { await press(page, 'crate-ring'); await rest(page) }, start: (page) => press(page, 'crate-ring') },
  { name: 'lamp off', prepare: async (page) => { await page.mouse.move(3, 3); await rest(page) }, start: (page) => press(page, 'lamp') },
  { name: 'lamp on', start: (page) => press(page, 'lamp') },
  {
    name: 'drawer',
    start: async (page) => {
      await press(page, 'drawer-2')
      await waitFor(page, '.catalog-card:not([inert])[data-still="true"]')
    },
  },
  { name: 'typing', start: (page) => page.keyboard.type('the river', { delay: 90 }) },
  { name: 'drawer in', start: async (page) => { await press(page, 'drawer-2'); await waitFor(page, '.catalog-card', false) } },
  { name: 'desk', start: (page) => press(page, 'desk-call') },
  { name: 'to the keeper’s side', start: (page) => press(page, 'keeper-key') },
  { name: 'back to the card', start: (page) => press(page, 'keeper-key') },
  { name: 'desk away', start: (page) => page.keyboard.press('Escape') },
  {
    name: 'address book',
    prepare: async (page) => { await page.mouse.move(3, 3); await rest(page) },
    start: async (page) => { await press(page, 'address-book'); await page.waitForFunction(() => window.room.addressBook.isStill) },
  },
  { name: 'address book away', start: (page) => page.keyboard.press('Escape') },
  // The library of the films is small, so the way back is the last motion.
  { name: 'to the films', prepare: async (page) => { await page.mouse.move(3, 3); await rest(page) }, start: (page) => goToRoom(page, 'Shift+ArrowRight', 'films') },
  { name: 'back to the books', start: (page) => goToRoom(page, 'Shift+ArrowLeft', 'books') },
]

/** The motions of the room of the films, with a large library. */
export const FILM_MOTIONS: readonly Motion[] = [
  ...MOTIONS.filter(({ name }) => ['lever', 'scroll'].includes(name)),
  {
    name: 'can out',
    prepare: async (page) => { await page.mouse.move(3, 3); await rest(page) },
    start: async (page) => {
      const { x, y } = await someBook(page)
      await page.mouse.click(x, y)
      await waitFor(page, '.film-page[data-ready="true"]')
    },
  },
  { name: 'can back', start: async (page) => { await page.keyboard.press('Escape'); await waitFor(page, '.film-page', false) } },
]
