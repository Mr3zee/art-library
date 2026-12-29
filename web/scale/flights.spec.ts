import { expect } from '@playwright/test'
import { callTrolley, orderList, placeAll } from './deliveries.ts'
import { isbnOf, open, test } from './room.ts'
import { expectSolid } from './watch.ts'

/** Two trips, so the trolley also changes its load. */
const LIST = 20

test('the books of a list go through nothing on their way from the trolley to the wheel', async ({ page }) => {
  await open(page)
  const before = await page.evaluate(() => window.room.boards.size)
  await expectSolid(page, 'a list of new books', async () => {
    await orderList(page, Array.from({ length: LIST }, (_, index) => isbnOf(index)))
    await callTrolley(page)
    await placeAll(page, LIST)
  })
  expect(await page.evaluate(() => window.room.boards.size)).toBe(before + LIST)
})
