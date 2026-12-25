import { expect } from '@playwright/test'
import { announced, enter, expectOpen, item, openBook, test } from './story.ts'

const BOOKS = 2000
const SHELVES = 40

test('a library with 2,000 books opens, and a change in it is saved', async ({ page, api }) => {
  test.setTimeout(400_000)
  for (let n = 1; n < SHELVES; n++) await api.addShelf(`Shelf ${String(n)}`)
  const { shelves } = await api.library()
  const numbers = Array.from({ length: BOOKS }, (_, n) => n)
  const titles = (n: number) => `Volume ${String(n).padStart(4, '0')}`
  const ids = shelves.map(({ id }) => id)
  const add = async (n: number) => {
    const { edition } = await api.send<{ edition: { id: string } }>('POST', 'books/manual', { title: titles(n), authors: [`Author ${String(n % 200)}`] })
    await api.send('POST', 'library/items?wing=BOOKS', { recordId: edition.id, target: { place: { type: 'SHELF', shelfId: ids[n % SHELVES] }, index: 0 } })
  }
  // The server takes the changes of one library one after another, so more at the same time are no faster.
  while (numbers.length > 0) await Promise.all(numbers.splice(0, 8).map(add))

  const start = Date.now()
  const loaded = page.waitForResponse((response) => response.url().endsWith('/api/v1/library?wing=BOOKS'))
  await page.goto('/')
  const answer = await loaded
  const answered = Date.now() - start
  await expectOpen(page)
  await expect(item(page, titles(BOOKS - 1))).toBeAttached()
  const opened = Date.now() - start
  const { size, sent } = { size: (await answer.body()).length, sent: (await answer.request().sizes()).responseBodySize }
  console.log(`${String(BOOKS)} books: the library came after ${String(answered)} ms (${String(Math.round(size / 1024))} KiB, ${String(Math.round(sent / 1024))} KiB sent), the room opened after ${String(opened)} ms`)

  await enter(page)
  const book = await openBook(page, titles(0))
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill('2024')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.getByRole('button', { name: 'Change the line of 2024' })).toBeEnabled()
  await expect(announced(page)).not.toHaveText(/doesn't answer/)
  expect((await api.itemOf(titles(0))).reads).toHaveLength(1)
})
