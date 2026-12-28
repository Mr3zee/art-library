import { expect, type Page, type Route } from '@playwright/test'
import { Api, invite, newReader } from './api.ts'
import { announced, card, cardNote, closeBook, endSession, ENGINE, enter, expectAtDesk, expectWelcome, FAILED_REQUESTS, handIn, item, object, ON_CART, openBook, openDrawer, press, ringBell, slip, test, wallNote, word } from './story.ts'

test.beforeEach(({ troubles }) => {
  troubles.allowed = FAILED_REQUESTS
})

const isChange = (route: Route) => !['GET', 'HEAD'].includes(route.request().method())

/** Opens the book and writes a line that isn't saved yet. */
async function writeLine(page: Page, review: string) {
  const book = await openBook(page, 'The Lighthouse')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill('2024')
  await book.getByRole('textbox', { name: 'Review' }).fill(review)
  return { book, save: book.getByRole('button', { name: 'Write it down' }) }
}

test.describe('with a book on a shelf', () => {
  test.beforeEach(async ({ page, api }) => {
    await api.addBook('The Lighthouse', (await api.library()).shelves[0]?.name ?? '')
    await enter(page)
  })

  test('the session ends while the reader writes, and the text waits for the same reader', { tag: ENGINE }, async ({ page, reader, api }) => {
    const { save } = await writeLine(page, 'Half a thought')
    await endSession(page)
    await save.click()
    await expectAtDesk(page)
    await expect(announced(page)).toHaveText('Your card has run out. Hand it in again at the front desk.')
    await expect(page.locator('body')).not.toContainText('The Lighthouse')
    await handIn(page, reader)
    await expectWelcome(page, reader)
    const book = await openBook(page, 'The Lighthouse')
    await expect(book.getByRole('textbox', { name: 'Review' })).toHaveValue('Half a thought')
    await book.getByRole('button', { name: 'Write it down' }).click()
    await expect(book.getByRole('button', { name: 'Change the line of 2024' })).toBeEnabled()
    expect((await api.itemOf('The Lighthouse')).reads).toHaveLength(1)
  })

  test('another reader at the same desk sees nothing of the one before', async ({ page }) => {
    const { save } = await writeLine(page, 'Half a thought')
    await endSession(page)
    await save.click()
    await expectAtDesk(page)
    const other = newReader()
    await (await Api.create()).register(other, await invite())
    await handIn(page, other)
    await expectWelcome(page, other)
    await expect(item(page, 'The Lighthouse')).toHaveCount(0)
    expect(await page.content()).not.toContain('Half a thought')
  })

  test('on a slow network, a second press sends nothing twice', async ({ page, api }) => {
    const sent: string[] = []
    let release = () => {}
    const answer = new Promise<void>((resolve) => { release = resolve })
    await page.route('**/api/v1/**', async (route) => {
      if (isChange(route)) {
        sent.push(`${route.request().method()} ${new URL(route.request().url()).pathname.replace(/[0-9a-f-]{36}/, 'ID')}`)
        await answer
      }
      await route.continue()
    })
    const { book, save } = await writeLine(page, 'Once')
    await save.dblclick()
    // The ink is wet, and the reader can't start another line.
    const line = book.getByRole('button', { name: 'Change the line of 2024' })
    await expect(line).toBeDisabled()
    await expect(save).toHaveCount(0)
    await press(book.getByRole('button', { name: 'Write a line' }))
    await expect(slip(page)).toContainText('The app is still saving. Wait a moment.')
    release()
    await expect(line).toBeEnabled()
    expect(sent).toEqual(['POST /api/v1/library/items/ID/reads'])
    expect((await api.itemOf('The Lighthouse')).reads).toHaveLength(1)
  })

  test('the server fails to save a line, the text stays, and a second try saves it once', async ({ page, api }) => {
    await page.route('**/reads', (route) => route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: 'Not now.' } }), { times: 1 })
    const { book, save } = await writeLine(page, 'Again')
    await save.click()
    await expect(slip(page)).toBeVisible()
    await expect(book.getByRole('textbox', { name: 'Review' })).toHaveValue('Again')
    await press(slip(page).getByRole('button', { name: 'Try again' }))
    await expect(slip(page)).toHaveCount(0)
    await expect(book.getByRole('button', { name: 'Change the line of 2024' })).toBeEnabled()
    expect((await api.itemOf('The Lighthouse')).reads).toHaveLength(1)
  })

  test('the answer to a saved line gets lost, and the line is there one time', async ({ page, api }) => {
    await page.route('**/reads', async (route) => {
      await route.fetch()
      await route.abort('connectionreset')
    }, { times: 1 })
    const { book, save } = await writeLine(page, 'Lost and found')
    await save.click()
    await expect(book.getByRole('button', { name: 'Change the line of 2024' })).toBeEnabled()
    await expect(slip(page)).toHaveCount(0)
    expect((await api.itemOf('The Lighthouse')).reads).toHaveLength(1)
  })

  test('without a network, a moved book goes back and the room says why, and then it works again', { tag: ENGINE }, async ({ page, api }) => {
    const before = await api.places()
    await page.context().setOffline(true)
    await press(item(page, 'The Lighthouse'), 'Space')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Space')
    await expect(announced(page)).toContainText('The library doesn\'t answer. Check the connection.')
    await page.context().setOffline(false)
    await press(object(page, 'lamp'))
    if (await object(page, 'lamp').getAttribute('aria-checked') === 'false') await press(object(page, 'lamp'))
    await expect(wallNote(page)).toHaveCount(0)
    expect(await api.places()).toEqual(before)
    const book = await openBook(page, 'The Lighthouse')
    await expect(book).toBeVisible()
    await closeBook(page)
  })
})

test('the library does not load at first, the note says so, and the lamp loads it again', async ({ page, api }) => {
  await api.addBook('The Lighthouse', null)
  await page.route('**/api/v1/**', (route) => route.abort('connectionrefused'))
  await enter(page)
  await expect(announced(page)).toHaveText('The library doesn\'t answer. Check the connection. Pull the lamp cord to try again.')
  await page.unroute('**/api/v1/**')
  await press(object(page, 'lamp'))
  await expect(item(page, 'The Lighthouse')).toBeAttached()
  await ringBell(page)
  await expect(card(page)).toBeVisible()
})

test('the desk says that the server does not answer, and keeps what the reader wrote', async ({ page }) => {
  const reader = newReader()
  await (await Api.create()).register(reader, await invite())
  await enter(page)
  await expectAtDesk(page)
  await page.context().setOffline(true)
  await handIn(page, reader)
  await expect(cardNote(page)).toHaveText('The library doesn\'t answer. Check the connection.')
  await page.context().setOffline(false)
  await page.keyboard.press('Enter')
  await expectWelcome(page, reader)
})

test('on a slow network, a second Enter at the desk and a second click in the drawer send nothing', async ({ page }) => {
  const sent: string[] = []
  const answers: (() => void)[] = []
  await page.route('**/api/v1/**', async (route) => {
    if (isChange(route)) {
      sent.push(new URL(route.request().url()).pathname)
      await new Promise<void>((resolve) => { answers.push(resolve) })
    }
    await route.continue()
  })
  const reader = newReader()
  await (await Api.create()).register(reader, await invite())
  await enter(page)
  await expectAtDesk(page)
  await handIn(page, reader)
  await expect(announced(page)).toHaveText('The desk reads your card.')
  await page.keyboard.press('Enter')
  answers.shift()?.()
  await expectWelcome(page, reader)
  expect(sent.splice(0)).toEqual(['/api/v1/auth/login'])

  await openDrawer(page)
  await page.keyboard.type('9780142410370')
  await word(page, ON_CART).dblclick()
  await expect.poll(() => answers.length).toBe(1)
  answers.shift()?.()
  await expect(announced(page)).toHaveText('On the wishlist wheel: Matilda')
  await expect(item(page, 'Matilda')).toHaveCount(1)
  expect(sent).toEqual(['/api/v1/library/items'])
})

test('a new book waits in the drawer when the server fails, and a second try adds it once', async ({ page, api }) => {
  await page.route(/\/api\/v1\/library\/items\?/, (route) => route.fulfill({ status: 500, json: { code: 'INTERNAL', message: 'No.' } }), { times: 1 })
  await enter(page)
  await openDrawer(page)
  await page.keyboard.type('9780142410370')
  await word(page, ON_CART).click()
  await expect(page.locator('.catalog-card .card-note[data-problem="true"]')).toBeVisible()
  await word(page, ON_CART).click()
  await expect(item(page, 'Matilda')).toBeAttached()
  expect((await api.places())['cart']).toEqual(['Matilda'])
})
