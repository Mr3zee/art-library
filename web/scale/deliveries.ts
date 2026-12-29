import { expect, type Page } from '@playwright/test'
import { LIST_FRAMES, within } from '../scripts/limits.ts'
import { press, rest } from './room.ts'

/** A load needs about 6 s from its way in to its way out. */
const LOAD_MS = 9000
export const listMs = (books: number) => within(20_000 + Math.min(4, Math.ceil(books / 8)) * LOAD_MS, LIST_FRAMES)

export const slip = (page: Page) => page.locator('.packing-slip:not([inert])')
export const slipWord = (page: Page, name: string) => slip(page).getByRole('button', { name, exact: true })
export const deliveryCard = (page: Page) => page.locator('[data-object="delivery-card"]')
export const isTrolleyHere = (page: Page) => page.evaluate(() => window.room.engine.objects.trolley?.isHere === true)

/** Writes a list on its card and orders it. The drawer can be open already. */
export async function orderList(page: Page, lines: readonly string[]) {
  const card = page.locator('.catalog-card:not([inert])')
  if ((await card.count()) === 0) await press(page, 'drawer-2')
  await page.getByRole('group', { name: 'Kinds of cards' }).getByRole('button', { name: 'A list' }).click()
  await card.getByRole('textbox').fill(lines.join('\n'))
  await card.getByRole('button', { name: 'Order them' }).click()
}

/** Waits for the delivery card, and calls the trolley. */
export async function callTrolley(page: Page) {
  await expect.poll(() => page.evaluate(() => window.room.engine.objects.delivery?.isThere === true), { timeout: within(30_000, LIST_FRAMES) }).toBe(true)
  await rest(page)
  await deliveryCard(page).press('Enter')
  await expect.poll(() => isTrolleyHere(page), { timeout: within(15_000, LIST_FRAMES) }).toBe(true)
  await rest(page)
}

export async function openSlip(page: Page) {
  await page.locator('[data-object="trolley-label"]').press('Enter')
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
}

/** Sends all books of the slip to the wheel or to one shelf, and waits until the deck is empty. */
export async function placeAll(page: Page, count: number, shelf: string | null = null) {
  await openSlip(page)
  await slipWord(page, shelf === null ? 'All to the wheel' : 'All to one shelf').click()
  if (shelf !== null) await slipWord(page, shelf).click()
  await page.waitForFunction(() => (window.room.engine as unknown as { porter: { isEmpty: boolean } | null }).porter?.isEmpty === true, null, { timeout: listMs(count) })
  await rest(page)
}

/** Ends the unpacking. */
export async function sendAway(page: Page) {
  await openSlip(page)
  await slipWord(page, 'Later').click()
  await page.waitForFunction(() => window.room.engine.objects.trolley?.isAway === true, null, { timeout: within(15_000, LIST_FRAMES) })
  await rest(page)
}
