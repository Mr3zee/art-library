import { expect, type Page } from '@playwright/test'
import { NIGHTLY, open, openBook, test, WINDOWS } from './room.ts'

const field = (page: Page) => page.getByRole('textbox', { name: 'Date read' })
const linesOf = (page: Page) => page.locator('.page-line-edit')
const labelsOf = (page: Page) => linesOf(page).evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')))

async function startLine(page: Page) {
  await page.getByRole('button', { name: 'Write a line' }).click()
  await expect(field(page)).toBeFocused()
  // While the line opens, the card scrolls, and a press on a word can end next to it.
  const motions = () => page.locator('.page-card').evaluate((card) => card.getAnimations({ subtree: true }).length)
  await expect.poll(motions).toBe(0)
}

async function save(page: Page) {
  await page.getByRole('button', { name: 'Write it down' }).click()
  await expect(page.locator('.entry')).toHaveCount(0)
  await expect(page.locator('.page-card li[data-wet="true"]')).toHaveCount(0)
}

test.describe('in a time zone that is a day ahead', () => {
  // At this moment it is 31 December in UTC.
  test.use({ timezoneId: 'Asia/Tokyo' })

  test('a new line has the date of today, and the user clears it for a read without a date', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-31T20:00:00Z'))
    await open(page, 0)
    const book = await openBook(page, 'Foundation')
    const before = await labelsOf(page)
    await startLine(page)
    await expect(field(page)).toHaveValue('January 1, 2027')
    await save(page)
    // The newest read is the first line below the free line.
    expect(await labelsOf(page)).toEqual(['Change the line of January 1, 2027', ...before])

    // The text is selected, so one key clears it.
    await startLine(page)
    await page.keyboard.press('Backspace')
    await expect(field(page)).toHaveValue('')
    await expect(field(page)).not.toHaveAttribute('placeholder')
    await page.getByRole('textbox', { name: 'Review' }).fill('As a child')
    await expect(book.locator('.entry-date-note')).not.toHaveAttribute('data-problem', 'true')
    await save(page)
    // A read without a date is the oldest one, so it is the last line.
    const undated = 'Change the line without a date'
    expect(await labelsOf(page)).toEqual(['Change the line of January 1, 2027', ...before, undated])
    await expect(book.locator('.page-line').last()).toHaveText('No dateAs a child')

    // A saved read loses its date, and gets one again.
    await linesOf(page).first().click()
    await field(page).fill('')
    await save(page)
    expect(await labelsOf(page)).toEqual([...before, undated, undated])
    // The last one has no other value, and it keeps its ruled line with the pencil words.
    const lines = () => book.locator('.page-line').last().evaluate((each) => each.getBoundingClientRect().height / parseFloat(getComputedStyle(each).lineHeight))
    // The line opens with an animation.
    await expect.poll(lines).toBeCloseTo(1, 1)
    await linesOf(page).last().click()
    await expect(field(page)).toHaveValue('')
    await field(page).fill('2025-02')
    await save(page)
    expect(await labelsOf(page)).toEqual(['Change the line of February 2025', ...before, undated])
  })

  test('a new line that the user leaves alone goes away with the book', { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    const book = await openBook(page, 'Foundation')
    await startLine(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('.entry')).toHaveCount(0)
    await startLine(page)
    await page.mouse.click(12, 320)
    await expect(book).toHaveCount(0)
    await openBook(page, 'Foundation')
    await expect(page.locator('.entry')).toHaveCount(0)
  })
})

for (const [locale, words] of [['en-GB', '3 April 2015'], ['en-US', 'March 4, 2015']] as const) {
  test.describe(`with the locale ${locale}`, () => {
    test.use({ locale })

    test('a date with two meanings has the order of the locale', async ({ page }) => {
      await open(page, 0)
      const book = await openBook(page, 'Foundation')
      await startLine(page)
      await page.keyboard.type('3/4/2015')
      await expect(book.locator('.entry-date-note')).toHaveText(`= ${words}`)
      await save(page)
      expect(await labelsOf(page)).toContain(`Change the line of ${words}`)
    })
  })
}

test('the longest date and the rating have a place on one line, also on the card of a small book', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  const smallest = await page.evaluate(() => {
    const isVisible = ({ left, right, top, bottom }: { left: number; right: number; top: number; bottom: number }) =>
      left > 20 && right < window.innerWidth - 20 && top > 20 && bottom < window.innerHeight - 20
    const titles = window.room.books.filter((each) => each.area === 'bookcase' && isVisible(each)).sort((a, b) => a.height - b.height)
    return titles.find(({ title }) => window.room.books.filter((each) => each.title === title).length === 1)?.title ?? ''
  })
  for (const title of [smallest, 'Foundation']) {
    if (title === 'Foundation') await open(page, 0)
    await openBook(page, title)
    for (const date of ['May 28, 2024', 'November 30, 2020', 'September 28, 2026']) {
      await startLine(page)
      await field(page).fill(date)
      await page.getByRole('button', { name: '9 of 10', exact: true }).click()
      for (const [width, height] of WINDOWS) {
        await page.setViewportSize({ width, height })
        const problems = await page.evaluate(() => {
          const card = document.querySelector('.page-card ol')?.getBoundingClientRect() ?? new DOMRect()
          const stamps = document.querySelector('.entry .page-rating')?.getBoundingClientRect() ?? new DOMRect()
          const input = document.querySelector<HTMLInputElement>('.entry input')
          return [input && input.scrollWidth > input.clientWidth && 'The date is cut.', stamps.right > card.right + 1 && 'The numbers are cut.'].filter(Boolean)
        })
        expect(problems, `the form of ${title}, ${date}, ${String(width)}x${String(height)}`).toEqual([])
      }
      await save(page)
      for (const [width, height] of WINDOWS) {
        await page.setViewportSize({ width, height })
        const problems = await page.evaluate(() => {
          const card = document.querySelector('.page-card ol')
          const line = parseFloat(getComputedStyle(card ?? document.body).lineHeight)
          return [...document.querySelectorAll('.page-line')].flatMap((each) => {
            const [date, rating] = [each.querySelector('.page-date'), each.querySelector('.page-rating')].map((part) => part?.getBoundingClientRect())
            if (!date || !rating) return []
            const right = card?.getBoundingClientRect().right ?? 0
            return Math.abs(rating.top - date.top) > line / 2 || rating.left < date.right || rating.right > right + 1 ? [each.textContent] : []
          })
        })
        expect(problems, `a line of ${title}, ${String(width)}x${String(height)}`).toEqual([])
      }
      await page.setViewportSize({ width: 1150, height: 650 })
    }
  }
})
