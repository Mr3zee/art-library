import { expect, type Page } from '@playwright/test'
import { isbnOf, open, press, rest, slip, test } from './room.ts'

const MATILDA = '9780142410370'
const DRAWER = 2

interface Flight {
  frames: number
  problems: Record<string, number>
  /** The way of the drawer in millimeters, at the first and at the last frame in which a book is lower than its edge. */
  least: number
}

const drawer = (page: Page) => page.locator(`[data-object="drawer-${String(DRAWER)}"]`)

/** Looks at each frame at the books that weren't in the library before: what they go through, and how far the drawer is out. */
async function watch(page: Page) {
  await page.evaluate((index) => {
    const known = ((window as unknown as { known?: Set<string> }).known ??= new Set(window.room.boards.keys()))
    const flight: Flight = { frames: 0, problems: {}, least: Infinity }
    Object.assign(window, { flight })
    let last = -1
    const look = () => {
      if ((window as unknown as { flight: Flight }).flight !== flight) return
      requestAnimationFrame(look)
      if (window.room.frames === last) return
      last = window.room.frames
      const fresh = window.room.books.filter(({ itemId, mode }) => !known.has(itemId) && mode !== 'shelf')
      if (fresh.length === 0) return
      flight.frames++
      for (const problem of window.room.findCrossings(fresh.map(({ itemId }) => itemId), index)) {
        const kind = problem.replace(/[\d.]+ mm /, '')
        flight.problems[kind] = (flight.problems[kind] ?? 0) + 1
      }
      const { drawers } = window.room.engine.objects
      const { top } = drawers.spaceOf(index)
      const { slides } = drawers as unknown as { slides: { value: number }[] }
      if (fresh.some(({ y }) => y < top - 1)) flight.least = Math.min(flight.least, slides[index]?.value ?? 0)
    }
    requestAnimationFrame(look)
  }, DRAWER)
  return () => page.evaluate(() => (window as unknown as { flight: Flight }).flight)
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

/** At least so many frames of the way, otherwise the test saw nothing. */
const ENOUGH = 20
/** The drawer is open completely at 86 mm. */
const OPEN = 70

for (const [target, books] of [['cart', 0], ['Other worlds', 0], ['Shelf 3', 2000]] as const) {
  test(`a new book for ${target} goes through nothing, and its way back into the open drawer too`, async ({ page }) => {
    await open(page, books)
    await findMatilda(page)
    const there = await watch(page)
    if (target === 'cart') await choice(page, /on the (wishlist )?cart/i).click()
    else {
      await choice(page, /on a shelf/i).click()
      await choice(page, new RegExp(`^${target}$`)).click()
    }
    await expect(slip(page)).toBeVisible()
    await rest(page)
    const out = await there()
    expect(out.frames).toBeGreaterThan(ENOUGH)
    expect(out.problems).toEqual({})
    expect(out.least).toBeGreaterThan(OPEN)
    await expect(drawer(page)).toHaveAttribute('aria-expanded', 'false')

    const back = await watch(page)
    await slip(page).getByRole('button', { name: 'Take it back' }).click()
    await expectGone(page)
    await rest(page)
    const home = await back()
    expect(home.frames).toBeGreaterThan(ENOUGH)
    expect(home.problems).toEqual({})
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
  await rest(page)
  const back = await watch(page)
  await page.keyboard.press('Control+z')
  await expectGone(page)
  await rest(page)
  const { frames, least, problems } = await back()
  expect(frames).toBeGreaterThan(ENOUGH)
  expect(least).toBeGreaterThan(OPEN)
  expect(problems).toEqual({})
})

test('the stacks of a list go through nothing on their way to the cart and back', async ({ page }) => {
  await open(page)
  await press(page, `drawer-${String(DRAWER)}`)
  await page.getByRole('button', { name: /a list/i }).first().click()
  await page.locator('.catalog-card:not([inert]) textarea').fill(Array.from({ length: 40 }, (_, index) => isbnOf(index)).join('\n'))
  const there = await watch(page)
  await choice(page, /on the (wishlist )?cart/i).click()
  await expect(slip(page)).toContainText('40 new books', { timeout: 60_000 })
  expect((await there()).problems).toEqual({})
  const back = await watch(page)
  await slip(page).getByRole('button', { name: 'Take the list back' }).click()
  await expectGone(page)
  await rest(page)
  const { frames, problems } = await back()
  expect(frames).toBeGreaterThan(ENOUGH)
  expect(problems).toEqual({})
})
