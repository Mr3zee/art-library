import { expect, type Page } from '@playwright/test'
import { LIST_FRAMES, within } from '../scripts/limits.ts'
import design from '../src/design/warm-study.design.json' with { type: 'json' }
import { announced, expectOnShelf, isbnOf, open, press, rest, test } from './room.ts'

const MATILDA = '9780142410370'
const DRAWER = 2

interface Flight {
  /** The looks at the books on their way: one after each step of the collision check, so a slow computer has them all too. */
  frames: number
  /** The way of the drawer in millimeters, at the first and at the last step in which a book is lower than its edge. */
  least: number
  /** The most books that waited in the drawer at the same time. */
  waiting: number
}

const drawer = (page: Page) => page.locator(`[data-object="drawer-${String(DRAWER)}"]`)

/** Looks for contacts after each step of the motions, and for how far the drawer is out while a new book is in it. */
async function watch(page: Page) {
  await page.evaluate((index) => {
    const known = ((window as unknown as { known?: Set<string> }).known ??= new Set(window.room.boards.keys()))
    const flight: Flight = { frames: 0, least: Infinity, waiting: 0 }
    window.room.watchCollisions()
    Object.assign(window, { flight })
    const { motor } = window.room.engine
    const tick = motor.tick.bind(motor)
    motor.tick = (...values) => {
      tick(...values)
      if ((window as unknown as { flight: Flight }).flight === flight) look()
    }
    const look = () => {
      flight.waiting = Math.max(flight.waiting, (window.room.engine.field as unknown as { queue: Map<string, unknown> }).queue.size)
      const fresh = window.room.books.filter(({ itemId, mode }) => !known.has(itemId) && mode !== 'shelf')
      if (fresh.length === 0) return
      flight.frames++
      const { drawers } = window.room.engine.objects
      const { top } = drawers.spaceOf(index)
      const { slides } = drawers as unknown as { slides: { value: number }[] }
      if (fresh.some(({ y }) => y < top - 1)) flight.least = Math.min(flight.least, slides[index]?.value ?? 0)
    }
  }, DRAWER)
  return () =>
    page.evaluate(() => {
      const report = window.room.stopCollisions()
      const contacts = report?.collisions.map(({ first, second, depth, samples, at, phases, place }) => `${first} | ${second}: ${depth.toFixed(1)} mm, ${String(samples)} samples at ${at.toFixed(2)} s (${phases}) near ${place.join()}`)
      return { ...(window as unknown as { flight: Flight }).flight, contacts }
    })
}

async function findMatilda(page: Page) {
  await press(page, `drawer-${String(DRAWER)}`)
  await page.getByLabel('ISBN, title, or author').fill(MATILDA)
  await expect(page.locator('.catalog-card').getByRole('heading', { name: 'Matilda' })).toBeVisible()
}

/** The words of the card had another form in the first version, and this file also runs there. */
const choice = (page: Page, name: RegExp) => page.locator('.catalog-card:not([inert])').getByRole('button', { name })

/** At least so many looks at the way, otherwise the test saw nothing. */
const ENOUGH = 20
/** The drawer is open completely at 86 mm. */
const OPEN = 70

for (const [target, books] of [['cart', 0], ['Other worlds', 0], ['cart', 2000], ['Shelf 3', 2000]] as const) {
  test(`a new book for ${target} with ${String(books)} more books goes through nothing`, async ({ page }) => {
    await open(page, books)
    await findMatilda(page)
    const there = await watch(page)
    if (target === 'cart') await choice(page, /on the (wishlist )?cart/i).click()
    else {
      await choice(page, /on a shelf/i).click()
      await choice(page, new RegExp(`^${target}$`)).click()
    }
    await expectOnShelf(page, 'Matilda')
    const out = await there()
    expect(out.frames).toBeGreaterThan(ENOUGH)
    expect(out.contacts).toEqual([])
    expect(out.least).toBeGreaterThan(OPEN)
    await expect(drawer(page)).toHaveAttribute('aria-expanded', 'false')
  })
}

/** More than 10 of these books wait in the drawer, so the faster pace of a long list applies. */
const LIST = 20
/** The longest time for a list: its books overlap on their ways, and here each one waits for the end of the one before it. */
const listMs = (books: number) => books * design.tokens['motion.emerge']

test('the books of a list go through nothing on their way to the cart', async ({ page }) => {
  await open(page)
  await press(page, `drawer-${String(DRAWER)}`)
  await page.getByRole('button', { name: /a list/i }).first().click()
  await page.locator('.catalog-card:not([inert]) textarea').fill(Array.from({ length: LIST }, (_, index) => isbnOf(index)).join('\n'))
  const there = await watch(page)
  await choice(page, /on the (wishlist )?cart/i).click()
  // The books come with the answers of the server, and the last one leaves the drawer after its answer.
  await page.waitForFunction((count) => {
    const { known } = window as unknown as { known: Set<string> }
    return [...window.room.boards.keys()].filter((itemId) => !known.has(itemId)).length === count && !window.room.engine.hasBooksInDrawer
  }, LIST, { timeout: within(listMs(LIST), LIST_FRAMES) })
  await expect(announced(page)).toHaveText(`On the wishlist cart: ${String(LIST)} new books.`)
  await rest(page)
  const out = await there()
  expect(out.contacts).toEqual([])
  expect(out.waiting).toBeGreaterThan(10)
})
