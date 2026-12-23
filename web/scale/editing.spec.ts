import { expect, type Page } from '@playwright/test'
import { expectStill, findProblems, item, lift, NIGHTLY, open, places, pointOf, rest, rowOf, test, WINDOWS } from './room.ts'

const announced = (page: Page) => page.locator('[aria-live]').first()
const slip = (page: Page) => page.locator('.slip')
const objectOf = async (page: Page, name: string) => {
  const place = await page.evaluate((name) => window.room.object(name), name)
  if (!place) throw new Error(`${name} isn't in the view.`)
  return place
}
const press = async (page: Page, name: string) => {
  const { x, y } = await objectOf(page, name)
  await page.mouse.click(x, y)
}
/** The name of the item of a label. */
const labelOf = async (page: Page, name: string) => (await page.locator('[data-object^="label "]', { hasText: `Label of the shelf ${name}` }).getAttribute('data-object')) ?? ''

async function openBook(page: Page, title: string) {
  const { x, y } = await pointOf(page, title)
  await page.mouse.click(x, y)
  const book = page.getByRole('dialog', { name: title })
  await expect(book).toHaveAttribute('data-ready', 'true')
  await rest(page)
  return book
}

async function expectSound(page: Page) {
  await expectStill(page)
  expect(await findProblems(page)).toEqual([])
}

test('a read is written, stamped, changed, crossed out, and taken back', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  const lines = book.locator('.page-line')
  const before = await lines.count()
  await book.getByRole('button', { name: 'Write a line' }).click()
  await expect(book.getByRole('textbox', { name: 'Date read' })).toBeFocused()
  await page.keyboard.type('may 2024')
  await expect(book.getByText('= May 2024')).toBeVisible()
  await book.getByRole('button', { name: '8 of 10', exact: true }).click()
  await book.getByRole('textbox', { name: 'Review' }).fill('Better the second time.')
  await book.getByRole('button', { name: 'Save' }).click()
  await expect(lines).toHaveCount(before + 1)
  await expect(book.getByRole('button', { name: 'Change the line of May 2024' })).toBeEnabled()
  await expect(book.getByRole('img', { name: 'Rated 8 of 10' })).toBeVisible()

  await book.getByRole('button', { name: 'Change the line of May 2024' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill('nonsense')
  await book.getByRole('button', { name: 'Save' }).click()
  await expect(book.locator('.entry-hint[data-problem="true"]')).toBeVisible()
  await book.getByRole('textbox', { name: 'Date read' }).fill('June 2024')
  await page.keyboard.press('Enter')
  await expect(book.getByRole('button', { name: 'Change the line of June 2024' })).toBeEnabled()

  await book.getByRole('button', { name: 'Change the line of June 2024' }).click()
  await book.getByRole('button', { name: 'Cross out' }).click()
  await expect(slip(page)).toContainText('The line is erased.')
  await expect(lines).toHaveCount(before)
  await slip(page).getByRole('button', { name: 'Take it back' }).click()
  await expect(lines).toHaveCount(before + 1)
  await expect(slip(page)).toHaveCount(0)
  await expectSound(page)
})

test('the keyboard writes a read and closes one thing after the other', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await item(page, 'Dune').focus()
  await page.keyboard.press('Enter')
  const book = page.getByRole('dialog', { name: 'Dune', exact: true })
  await expect(book).toHaveAttribute('data-ready', 'true')
  await book.getByRole('button', { name: 'Write a line' }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.type('2020')
  await page.keyboard.press('Tab')
  // A digit stamps its number.
  await page.keyboard.press('9')
  await expect(book.getByRole('button', { name: '9 of 10', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Tab')
  await expect(book.getByRole('textbox', { name: 'Review' })).toBeFocused()
  await page.keyboard.type('Sand')
  await page.keyboard.press('Control+Enter')
  await expect(book.getByRole('button', { name: 'Change the line of 2020' })).toBeEnabled()
  await expect(book.getByRole('button', { name: 'Write a line' })).toBeFocused()

  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(book.locator('.entry')).toHaveCount(0)
  await expect(book.getByRole('button', { name: 'Write a line' })).toBeFocused()
  await book.getByRole('button', { name: /^Status/ }).press('Enter')
  await expect(page.getByRole('dialog', { name: 'Ribbons' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(book.getByRole('button', { name: /^Status/ })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(book).toHaveCount(0)
  await expect(item(page, 'Dune')).toBeFocused()
  await expectSound(page)
})

test('the ribbon changes the status, and the user winds and cuts an own ribbon', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  const ribbon = book.getByRole('button', { name: /^Status/ })
  await ribbon.click()
  await page.getByRole('button', { name: 'Postponed', exact: true }).click()
  await expect(ribbon).toHaveAccessibleName('Status: Postponed')
  await rest(page)

  await ribbon.click()
  await page.getByRole('button', { name: 'New ribbon' }).click()
  await expect(page.getByRole('textbox', { name: 'Name of the ribbon' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#ribbon-note')).toHaveAttribute('data-problem', 'true')
  await page.keyboard.type('Reread in winter')
  await page.getByRole('button', { name: /^Color 5 of/ }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(ribbon).toHaveAccessibleName('Status: Reread in winter')

  await page.getByRole('button', { name: 'Change the ribbon Reread in winter' }).click()
  await page.getByRole('button', { name: 'Cut it off' }).click()
  await expect(page.locator('#ribbon-note')).toContainText('1 book has this ribbon.')
  await page.getByRole('button', { name: 'Dropped', exact: true }).click()
  await expect(ribbon).toHaveAccessibleName('Status: Dropped')
  await expect(slip(page)).toContainText('The status is removed.')
  await slip(page).getByRole('button', { name: 'Take it back' }).click()
  await expect(ribbon).toHaveAccessibleName('Status: Reread in winter')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('.ribbon-card')).toHaveCount(0)
  await expectSound(page)
})

test('the stamp sets, changes, and clears the format', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: 'Stamp the format' }).click()
  await book.getByRole('button', { name: 'Audiobook', exact: true }).click()
  await book.getByRole('button', { name: 'Format: Audiobook' }).click()
  await book.getByRole('button', { name: 'E-book', exact: true }).click()
  await book.getByRole('button', { name: 'Format: E-book' }).click()
  await book.getByRole('button', { name: 'E-book', exact: true }).click()
  await expect(book.getByRole('button', { name: 'Stamp the format' })).toBeVisible()
  await expectSound(page)
})

test('a book from the cart says why it has no reads and no status', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'The Road')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await expect(book.locator('#card-reason')).toContainText('Put the book on a shelf first.')
  await book.getByRole('button', { name: 'No ribbon yet' }).click()
  await expect(book.locator('#status-reason')).toContainText('Put the book on a shelf first.')
  await expectStill(page)
})

test('a shelf gets another name, a new shelf comes, and a shelf with books goes and comes back', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await press(page, await labelOf(page, 'Classics'))
  const field = page.getByRole('textbox', { name: 'Name of the shelf' })
  await expect(field).toBeFocused()
  await field.fill('')
  await page.keyboard.press('Enter')
  await expect(page.locator('#label-note')).toHaveAttribute('data-problem', 'true')
  await field.fill('Old friends')
  await page.keyboard.press('Enter')
  await expect(field).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Old friends, 14 books' })).toHaveCount(1)
  await expect(page.locator('[data-object^="label "]:focus')).toContainText('Old friends')

  await press(page, 'spare')
  await expect(field).toBeFocused()
  await page.keyboard.type('Poetry')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: 'Poetry, 0 books' })).toHaveCount(1)
  await expectSound(page)

  const before = await places(page)
  await press(page, await labelOf(page, 'Ideas'))
  await page.getByRole('button', { name: 'Take the shelf away' }).click()
  await page.getByRole('button', { name: 'Poetry', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Poetry, 8 books' })).toHaveCount(1)
  await expectSound(page)
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('region', { name: 'Ideas, 8 books' })).toHaveCount(1)
  await expectSound(page)
  expect(await places(page)).toEqual(before)
})

test('the keyboard and the hand move a shelf', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const order = () => page.evaluate(() => [...document.querySelectorAll('.mirror section')].map((each) => each.getAttribute('aria-label')?.split(',')[0]))
  await page.locator(`[data-object="${await labelOf(page, 'Classics')}"]`).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Move the shelf one place earlier' }).press('Enter')
  await expect.poll(order).toEqual(['Classics', 'Other worlds', 'Ideas', 'Wishlist cart'])
  await page.keyboard.press('Escape')
  await expectSound(page)

  const from = await objectOf(page, await labelOf(page, 'Classics'))
  const to = await objectOf(page, await labelOf(page, 'Ideas'))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(order).toEqual(['Other worlds', 'Ideas', 'Classics', 'Wishlist cart'])
  await expectSound(page)
})

test('a book goes into the crate, comes back, and is gone after the time', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const before = await places(page)
  await lift(page, await pointOf(page, 'Hyperion'))
  const crate = await objectOf(page, 'crate')
  await page.mouse.move(crate.x, crate.y - 60, { steps: 8 })
  await page.mouse.up()
  await expect(slip(page)).toContainText('The book is removed.')
  await expect.poll(() => page.evaluate(() => window.room.given)).toBe('Hyperion')
  await rest(page)
  await press(page, 'crate')
  await expect(slip(page)).toHaveCount(0)
  await expectSound(page)
  expect(await places(page)).toEqual(before)

  // Only with the keyboard.
  await item(page, 'Neuromancer').focus()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.room.books.some(({ mode }) => mode === 'hand'))
  await page.keyboard.press('Delete')
  await expect(announced(page)).toContainText('The book is removed. Press Control Z to take it back.')
  await expect(page.locator('.mirror [data-item]:focus')).toHaveCount(1)
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  expect(await page.evaluate(() => window.room.given)).toBeNull()
  expect(await rowOf(page, 'Neuromancer')).toBeNull()
  await expectSound(page)
})

test('the papers are in the window, and their texts are on them at each size', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const check = async (name: string) => {
    await rest(page)
    const { papers, width, height } = await page.evaluate(() => ({ papers: window.room.papers, width: window.innerWidth, height: window.innerHeight }))
    expect(papers.length, name).toBeGreaterThan(0)
    for (const { name: paper, sheet, text } of papers) {
      const at = `${name} ${paper}`
      expect(text.left >= 0 && text.top >= 0 && text.right <= width && text.bottom <= height, at).toBe(true)
      for (const side of ['left', 'right', 'top', 'bottom'] as const) expect(Math.abs(sheet[side] - text[side]), `${at} ${side}`).toBeLessThan(paper.includes('pad') ? 6 : 3)
    }
  }
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: 'Write a line' }).click()
  for (const size of ['form', 'ribbons'] as const) {
    if (size === 'ribbons') {
      await page.keyboard.press('Escape')
      await book.getByRole('button', { name: /^Status/ }).click()
    }
    for (const [width, height] of [...WINDOWS, [1440, 900] as const]) {
      await page.setViewportSize({ width, height })
      const name = `${size} ${String(width)}x${String(height)}`
      await check(name)
      // Nothing on the card is cut off at the side.
      expect(await page.evaluate(() => [...document.querySelectorAll('.page-card *, .paper *')].filter((each) => each.scrollWidth > each.clientWidth + 1 && getComputedStyle(each).overflowX !== 'visible' && !each.matches('input')).map((each) => each.className)), name).toEqual([])
    }
  }
})

test.describe('with a finger and calm motion', () => {
  test.use({ hasTouch: true, contextOptions: { reducedMotion: 'reduce' } })
  test('a read is written and crossed out, and a label opens', { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    const { x, y } = await pointOf(page, 'Foundation')
    await page.touchscreen.tap(x, y)
    const book = page.getByRole('dialog', { name: 'Foundation' })
    await book.getByRole('button', { name: 'Write a line' }).tap()
    await page.keyboard.type('2021')
    await book.getByRole('button', { name: '7 of 10', exact: true }).tap()
    await book.getByRole('button', { name: 'Save' }).tap()
    await book.getByRole('button', { name: 'Change the line of 2021' }).tap()
    await book.getByRole('button', { name: 'Cross out' }).tap()
    await slip(page).getByRole('button', { name: 'Take it back' }).tap()
    await expect(book.getByRole('button', { name: 'Change the line of 2021' })).toHaveCount(1)
    await book.getByRole('button', { name: 'Put back' }).tap()
    await expect(book).toHaveCount(0)
    const label = await objectOf(page, await labelOf(page, 'Classics'))
    await page.touchscreen.tap(label.x, label.y)
    await expect(page.getByRole('textbox', { name: 'Name of the shelf' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expectSound(page)
  })
})
