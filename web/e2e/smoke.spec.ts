import { expect } from '@playwright/test'
import { Api, invite, newReader } from './api.ts'
import { announced, enter, expectAtDesk, expectOpen, expectWelcome, handIn, item, ON_SHELF, openBook, openDrawer, test, word } from './story.ts'

/** The merge check can run only this one, see `tools/e2e.sh --smoke`. */
test('a reader signs in, adds a book, rates it, and finds the rating after a reload', { tag: '@smoke' }, async ({ page }) => {
  const reader = newReader()
  const api = await Api.create()
  await api.register(reader, await invite())
  const name = (await api.library()).shelves[0]?.name ?? ''
  await enter(page)
  await expectAtDesk(page)
  await handIn(page, reader)
  await expectWelcome(page, reader)
  await openDrawer(page)
  await page.keyboard.type('9780142410370')
  await word(page, ON_SHELF).click()
  await word(page, name).click()
  await expect(announced(page)).toContainText('Matilda')
  // The drawer closes with Escape.
  await page.keyboard.press('Escape')
  const book = await openBook(page, 'Matilda')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill('May 2024')
  await book.locator('.entry .page-rating button').nth(8).click()
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.getByRole('button', { name: 'Change the line of May 2024' })).toBeEnabled()
  expect((await api.itemOf('Matilda')).reads).toEqual([expect.objectContaining({ date: '2024-05', ratingQuarters: 36 })])
  await page.reload()
  await expectOpen(page)
  await expect(item(page, 'Matilda')).toContainText('Read, last read May 2024, rated 9 of 10')
})
