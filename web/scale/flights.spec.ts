import { expect, type Page } from '@playwright/test'
import { LIST_FRAMES, within } from '../scripts/limits.ts'
import { expectOnShelf, isbnOf, open, press, rest, slip, test } from './room.ts'

const MATILDA = '9780142410370'
const DRAWER = 2

interface Flight {
  /** The looks at the books on their way: one after each step of the collision check, so a slow computer has them all too. */
  steps: number
  /** The way of the drawer in millimeters, at the first and at the last step in which a book is lower than its edge. */
  least: number
}

const drawer = (page: Page) => page.locator(`[data-object="drawer-${String(DRAWER)}"]`)

/** Looks for contacts after each step of the motions, and for how far the drawer is out while a new book is in it. */
async function watch(page: Page) {
  await page.evaluate((index) => {
    const known = ((window as unknown as { known?: Set<string> }).known ??= new Set(window.room.boards.keys()))
    const flight: Flight = { steps: 0, least: Infinity }
    window.room.watchCollisions()
    Object.assign(window, { flight })
    const { motor } = window.room.engine
    const tick = motor.tick.bind(motor)
    motor.tick = (...values) => {
      tick(...values)
      if ((window as unknown as { flight: Flight }).flight === flight) look()
    }
    const look = () => {
      const fresh = window.room.books.filter(({ itemId, mode }) => !known.has(itemId) && mode !== 'shelf')
      if (fresh.length === 0) return
      flight.steps++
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

/** The library has these books no more, so they are on their way back. */
const expectGone = (page: Page) =>
  expect.poll(() => page.evaluate(() => [...window.room.boards.keys()].every((itemId) => (window as unknown as { known: Set<string> }).known.has(itemId)))).toBe(true)

/** At least so many looks at the way, otherwise the test saw nothing. */
const ENOUGH = 20
/** The drawer is open completely at 86 mm. */
const OPEN = 70

for (const [target, books] of [['cart', 0], ['Other worlds', 0], ['cart', 2000], ['Shelf 3', 2000]] as const) {
  test(`a new book for ${target} with ${String(books)} more books goes through nothing, and its way back into the open drawer too`, async ({ page }) => {
    await open(page, books)
    await findMatilda(page)
    const there = await watch(page)
    if (target === 'cart') await choice(page, /on the (wishlist )?cart/i).click()
    else {
      await choice(page, /on a shelf/i).click()
      await choice(page, new RegExp(`^${target}$`)).click()
    }
    await expect(slip(page)).toBeVisible()
    await expectOnShelf(page, 'Matilda')
    const out = await there()
    expect(out.steps).toBeGreaterThan(ENOUGH)
    expect(out.contacts).toEqual([])
    expect(out.least).toBeGreaterThan(OPEN)
    await expect(drawer(page)).toHaveAttribute('aria-expanded', 'false')

    const back = await watch(page)
    await slip(page).getByRole('button', { name: 'Take it back' }).click()
    await expectGone(page)
    await rest(page)
    const home = await back()
    expect(home.steps).toBeGreaterThan(ENOUGH)
    expect(home.contacts).toEqual([])
    expect(home.least).toBeGreaterThan(OPEN)
    await expect(drawer(page)).toHaveAttribute('aria-expanded', 'false')
  })
}

test('Control Z takes a new book back into the open drawer', async ({ page }) => {
  await open(page, 0)
  await findMatilda(page)
  await watch(page)
  await choice(page, /on the (wishlist )?cart/i).click()
  await expect(slip(page)).toBeVisible()
  await expectOnShelf(page, 'Matilda')
  const back = await watch(page)
  await page.keyboard.press('Control+z')
  await expectGone(page)
  await rest(page)
  const { steps, least, contacts } = await back()
  expect(steps).toBeGreaterThan(ENOUGH)
  expect(least).toBeGreaterThan(OPEN)
  expect(contacts).toEqual([])
})

test('the books of a list go through nothing on their way to the cart and back', async ({ page }) => {
  await open(page)
  await press(page, `drawer-${String(DRAWER)}`)
  await page.getByRole('button', { name: /a list/i }).first().click()
  await page.locator('.catalog-card:not([inert]) textarea').fill(Array.from({ length: 40 }, (_, index) => isbnOf(index)).join('\n'))
  const there = await watch(page)
  await choice(page, /on the (wishlist )?cart/i).click()
  // The books leave the drawer one after the other: 43 seconds on a quiet machine, with and without the collision check.
  await expect(slip(page)).toContainText('40 new books', { timeout: within(90_000, LIST_FRAMES) })
  expect((await there()).contacts).toEqual([])
  const back = await watch(page)
  await slip(page).getByRole('button', { name: 'Take the list back' }).click()
  await expectGone(page)
  await rest(page)
  const { steps, contacts } = await back()
  expect(steps).toBeGreaterThan(ENOUGH)
  expect(contacts).toEqual([])
})
