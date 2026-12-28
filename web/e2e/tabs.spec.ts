import { expect, type Page } from '@playwright/test'
import { Api, invite, newReader } from './api.ts'
import { announced, card, endSession, ENGINE, enter, expectAtDesk, FAILED_REQUESTS, item, object, openBook, press, ringBell, slip, test } from './story.ts'

test('two tabs of one reader: a change in one doesn\'t overwrite the other one', { tag: ENGINE }, async ({ page, api }) => {
  const [shelf] = (await api.library()).shelves
  const name = shelf?.name ?? ''
  await api.addBook('First', name)
  await api.addBook('Second', name)
  await enter(page)
  const other = await page.context().newPage()
  await enter(other)
  const book = await openBook(page, 'First')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill('2021')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.getByRole('button', { name: 'Change the line of 2021' })).toBeEnabled()
  // The other tab is behind now. Its own change stays, and it gets the change of the first one.
  await press(item(other, 'Second'), 'Space')
  await other.keyboard.press('ArrowLeft')
  await other.keyboard.press('Space')
  await expect.poll(async () => (await api.places())[name]).toEqual(['Second', 'First'])
  await expect(item(other, 'First')).toContainText('last read 2021')
  expect((await api.itemOf('First')).reads).toHaveLength(1)
})

test('a tab shows the changes of another one when the reader comes back to it', { tag: ENGINE }, async ({ page, api }) => {
  await enter(page)
  await api.addBook('From the phone', null)
  // A test browser shows all tabs all the time, so the page gets only the event.
  /** Returns the size of the library in the answer. The status isn't enough: Playwright reports the 304 of WebKit as 200. */
  const comeBack = async () => {
    const answer = page.waitForResponse((response) => response.url().endsWith('/api/v1/library?wing=BOOKS'))
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })
    return (await (await answer).request().sizes()).responseBodySize
  }
  expect(await comeBack()).toBeGreaterThan(0)
  await expect(item(page, 'From the phone')).toBeAttached()
  // Nothing changed since then, so the gateway doesn't send the library again.
  expect(await comeBack()).toBe(0)
  await expect(item(page, 'From the phone')).toBeAttached()
})

/** The reader writes a line in the open book, and another device takes the book out of the library before they save it. */
async function writeTooLate(page: Page, api: Api, takeAway: () => Promise<void>) {
  await api.addBook('Gone soon', (await api.library()).shelves[0]?.name ?? '')
  await enter(page)
  const book = await openBook(page, 'Gone soon')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('textbox', { name: 'Review' }).fill('Too late')
  await takeAway()
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book).toHaveCount(0)
  await expect(slip(page)).toBeVisible()
  // The same action can't work later.
  await expect(slip(page).getByRole('button')).toHaveText(['Put away'])
}

test('a book that another device put into the crate closes, the room says why, and the text is still on its card', async ({ page, api, troubles }) => {
  troubles.allowed = FAILED_REQUESTS
  await writeTooLate(page, api, () => api.giveAway('Gone soon'))
  const reason = 'Another device put the book in the crate. Your text is kept.'
  await expect(announced(page)).toHaveText(reason)
  await expect(slip(page).locator('p')).toHaveText(reason)
  await slip(page).getByRole('button', { name: 'Put away' }).click()
  await expect(slip(page)).toHaveCount(0)

  await press(page.locator('[data-object^="crate-book"]', { hasText: 'Gone soon' }))
  await press(page.locator('.crate-strip').getByRole('button', { name: /^Put it back on / }))
  await expect.poll(() => api.crate()).toEqual([])
  const book = await openBook(page, 'Gone soon')
  await expect(book.getByRole('textbox', { name: 'Review' })).toHaveValue('Too late')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect.poll(async () => (await api.itemOf('Gone soon')).reads.map(({ review }) => review)).toEqual(['Too late'])
})

test('a book that another device gave away for good closes, and the room says why', async ({ page, api, troubles }) => {
  troubles.allowed = FAILED_REQUESTS
  await writeTooLate(page, api, async () => {
    await api.giveAway('Gone soon')
    await api.emptyCrate()
  })
  const reason = 'Another device gave this book away.'
  await expect(announced(page)).toHaveText(reason)
  await expect(slip(page).locator('p')).toHaveText(reason)
  await expect(item(page, 'Gone soon')).toHaveCount(0)
  await expect(page.locator('[data-object^="crate-book"]')).toHaveCount(0)
})

test('a room that the reader opens on another device comes when the reader looks at this one again', { tag: ENGINE }, async ({ page, api }) => {
  await enter(page)
  await expect(object(page, 'way-right')).toHaveCount(0)
  await api.send('PUT', 'library/wings/VIDEO')
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })
  await expect(announced(page)).toHaveText('The room Films is open.')
  await expect(object(page, 'way-right')).toBeAttached()
})

test('a sign-out in one tab closes the library in the other one', { tag: ENGINE }, async ({ page, api, troubles }) => {
  troubles.allowed = FAILED_REQUESTS
  await api.addBook('A quiet garden', null)
  await enter(page)
  const other = await page.context().newPage()
  await enter(other)
  await ringBell(page)
  await card(page).getByRole('button', { name: 'To leave the library, pull the card up out of the slot.' }).click()
  await expectAtDesk(page)
  await other.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })
  await expectAtDesk(other)
  await expect(other.locator('body')).not.toContainText('A quiet garden')
})

test('another reader signs in in another tab, and this tab shows only the new one', async ({ page, api, troubles }) => {
  troubles.allowed = FAILED_REQUESTS
  await api.addBook('A quiet garden', null)
  await enter(page)
  await endSession(page)
  const reader = newReader()
  await new Api(page.context().request).register(reader, await invite())
  await openBook(page, 'A quiet garden')
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })
  await expect(page.locator('.page')).toHaveCount(0)
  await expect(item(page, 'A quiet garden')).toHaveCount(0)
  await ringBell(page)
  await expect(card(page)).toContainText(reader.displayName)
  await expect(announced(page)).toHaveText('Another reader is signed in now. Nothing was saved.')
})
