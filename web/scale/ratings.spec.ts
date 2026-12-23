import { expect } from '@playwright/test'
import { item, NIGHTLY, open, openBook, test } from './room.ts'

test('the room shows the quarters of a rating, and the ten numbers stamp whole ratings', { tag: NIGHTLY }, async ({ page }) => {
  const title = "The Hitchhiker's Guide to the Galaxy"
  await open(page, 0)
  await expect(item(page, title)).toContainText('rated 8.75 of 10')
  const book = await openBook(page, title)
  await expect(book.getByRole('img', { name: 'Rated 8.75 of 10' })).toHaveCount(2)

  await book.getByRole('button', { name: /^Change the line of .*2025/ }).click()
  const quarter = book.getByRole('button', { name: '8.75 of 10', exact: true })
  await expect(quarter).toHaveAttribute('aria-pressed', 'true')
  await quarter.click()
  await expect(book.locator('.entry [aria-pressed="true"]')).toHaveCount(0)
  await book.getByRole('button', { name: '10 of 10', exact: true }).click()
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.getByRole('img', { name: 'Rated 10 of 10' })).toHaveCount(1)
  await expect(item(page, title)).toContainText('rated 10 of 10')
})
