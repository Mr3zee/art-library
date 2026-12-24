import { expect, type Page } from '@playwright/test'
import { item, labelOf, NIGHTLY, objectOf, open, openBook, press, slip, slowFrames, test } from './room.ts'

// These tests measure the time of a slip, and the fast clock would hide the slow frames.
test.use({ clock: 'real' })

/** One frame of a computer without a graphics card. The way of a slip then takes some seconds. */
const FRAME_MS = 300
const WINDOW_MS = 8000

interface Seen {
  /** The slip is there, and then it lies still. */
  came: number
  rested: number
  /** The user can't press it anymore. */
  ended: number
  /** The part of the line of ink that was dry when the slip came to rest. */
  dryAtRest: number
  /** The same in the last frame before the end, and the time of this frame. */
  dryAtEnd: number
  looked: number
}

/** Writes down the life of the next slip. */
const watchSlip = (page: Page) =>
  page.evaluate(() => {
    const seen: Partial<Seen> = {}
    Object.assign(window, { seen })
    const look = () => {
      const paper = document.querySelector<HTMLElement>('.slip:not([inert])')
      const ink = paper?.querySelector('.slip-line')?.getAnimations()[0]
      const dry = ink?.effect?.getComputedTiming().progress ?? 0
      if (paper) seen.came ??= performance.now()
      if (paper?.dataset['still'] === 'true' && seen.rested === undefined) Object.assign(seen, { rested: performance.now(), dryAtRest: dry })
      if (paper && seen.rested !== undefined) Object.assign(seen, { looked: performance.now(), dryAtEnd: dry })
      if (!paper && seen.came !== undefined) seen.ended = performance.now()
      if (seen.ended === undefined) requestAnimationFrame(look)
    }
    look()
  })

/** Puts a book into the crate with the keyboard. */
async function remove(page: Page, title: string) {
  await item(page, title).focus()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.room.books.some(({ mode }) => mode === 'hand'))
  await page.keyboard.press('Delete')
}

/** The dry part of the line of ink, from 0 to 1. */
const dry = (page: Page) => page.locator('.slip-line').evaluate((line) => line.getAnimations()[0]?.effect?.getComputedTiming().progress ?? 0)

const MATILDA = '9780142410370'

/** What the user does for each slip, and the words on it. `UndoStore` has the time of a removal, and `useSlipTime` the time of the others. */
const slips: { name: string; text: string; isSmall?: true; act: (page: Page) => Promise<void> }[] = [
  {
    name: 'a removed book', text: 'The book is removed.', isSmall: true,
    act: async (page) => {
      await watchSlip(page)
      await remove(page, 'Neuromancer')
    },
  },
  {
    name: 'a line of the library card', text: 'The line is erased.',
    act: async (page) => {
      const book = await openBook(page, 'Foundation')
      await book.getByRole('button', { name: /^Change the line of/ }).first().click()
      await watchSlip(page)
      await book.getByRole('button', { name: 'Cross out' }).click()
    },
  },
  {
    name: 'a new book', text: 'On the wishlist cart: Matilda', isSmall: true,
    act: async (page) => {
      await press(page, 'drawer-2')
      await page.getByLabel('ISBN, title, or author').fill(MATILDA)
      await expect(page.locator('.catalog-card').getByRole('heading', { name: 'Matilda' })).toBeVisible()
      await watchSlip(page)
      await page.locator('.catalog-card:not([inert])').getByRole('button', { name: /on the (wishlist )?cart/i }).click()
    },
  },
  {
    name: 'a list', text: 'On the wishlist cart: 1 new book.',
    act: async (page) => {
      await press(page, 'drawer-2')
      await page.getByRole('button', { name: /a list/i }).first().click()
      await page.locator('.catalog-card:not([inert]) textarea').fill(MATILDA)
      await watchSlip(page)
      await page.locator('.catalog-card:not([inert])').getByRole('button', { name: /on the (wishlist )?cart/i }).click()
    },
  },
  {
    name: 'a moved shelf', text: 'The shelf Classics has another place.',
    act: async (page) => {
      const [from, to] = [await objectOf(page, await labelOf(page, 'Classics')), await objectOf(page, await labelOf(page, 'Other worlds'))]
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y, { steps: 6 })
      await watchSlip(page)
      await page.mouse.up()
    },
  },
]

for (const { name, text, isSmall, act } of slips) {
  test(`the user has 8 seconds for the slip of ${name}, also on a slow computer`, isSmall ? {} : { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    await slowFrames(page, FRAME_MS)
    await act(page)
    await expect(slip(page)).toContainText(text)
    await page.waitForFunction(() => (Reflect.get(window, 'seen') as Partial<Seen>).ended !== undefined)
    const { came, rested, looked, ended, dryAtRest, dryAtEnd } = await page.evaluate(() => Reflect.get(window, 'seen') as Seen)
    expect(rested - came, 'The way of the slip is slow in this test.').toBeGreaterThan(1000)
    expect(ended - rested).toBeGreaterThan(WINDOW_MS - 500)
    expect(ended - rested).toBeLessThan(WINDOW_MS + 4000)
    expect(dryAtRest).toBeLessThan(0.05)
    // The line dries as fast as the time goes, also when the last frame comes long before the end.
    expect(Math.abs(dryAtEnd - (looked - rested) / WINDOW_MS)).toBeLessThan(0.1)
  })
}

test('a new text on a slip that lies there already has its own 8 seconds', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await remove(page, 'Neuromancer')
  await expect.poll(() => dry(page)).toBeGreaterThan(0.3)
  await remove(page, 'Hyperion')
  const start = performance.now()
  await expect.poll(() => dry(page)).toBeLessThan(0.3)
  await expect(slip(page)).toHaveCount(0)
  expect(performance.now() - start).toBeGreaterThan(WINDOW_MS - 1000)
  expect(performance.now() - start).toBeLessThan(WINDOW_MS + 6000)
})
