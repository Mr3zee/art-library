import { expect, type Page } from '@playwright/test'
import type { DeskProbe } from '../src/world/deskHook.ts'
import type { Formats } from '../src/texts/Formats.ts'
import { open, openBook, press, rest, test } from './room.ts'
import { goTo, openHome, refused } from './visits.ts'
import { findCrowded, LEAST_SIZE, readSizes } from './words.ts'

declare global {
  interface Window {
    desk: DeskProbe
    formatsOf: (region: string) => Formats
  }
}

const card = (page: Page) => page.locator('.reader-card:not(.card-behind)')

async function start(page: Page, query: string) {
  await page.goto(`/?${query}`)
  await page.waitForFunction(() => 'desk' in window)
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

async function callDesk(page: Page) {
  await page.waitForFunction(() => window.room.books.length > 0)
  await press(page, 'desk-call')
  await expect(card(page)).toBeVisible()
  await rest(page)
}

async function openDrawer(page: Page) {
  await page.locator('[data-object="desk-drawer"]').focus()
  await page.keyboard.press('Enter')
  await rest(page)
}

/** The texts of the desk, its things, and its announcements that aren't from the catalog. */
const findPlain = (page: Page, data: string[]) =>
  page.evaluate((data) => {
    const texts: string[] = []
    for (const element of document.querySelectorAll<HTMLElement>('.desk-paper, .desk-paper *, [data-object^="desk"], [data-row]')) {
      for (const name of ['aria-label', 'aria-valuetext', 'title', 'placeholder', 'alt']) texts.push(element.getAttribute(name) ?? '')
      if (!element.closest('[data-row]')) for (const node of element.childNodes) if (node instanceof Text) texts.push(node.data)
    }
    return [...new Set(texts.map((text) => text.trim()).filter((text) => /\p{L}/u.test(text) && !/^\[.*\]$/s.test(text) && !data.includes(text)))]
  }, data)

test.describe('in the test language', () => {
  for (const [width, height] of [[1150, 650], [820, 600]] as const) {
    test(`all words of the front desk have a place, ${String(width)}x${String(height)}`, async ({ page }) => {
      test.slow()
      await page.setViewportSize({ width, height })
      const look = async (name: string, data: string[] = []) => {
        await rest(page)
        expect.soft(await findCrowded(page), name).toEqual([])
        // The title of the card behind is ink on the card. Its button has the same words, transparent, with 1 pixel.
        expect.soft((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE && size > 2), name).toEqual([])
        expect.soft(await findPlain(page, ['Demo library', ...data]), name).toEqual([])
        if (process.env['PICTURES']) await page.screenshot({ path: `${process.env['PICTURES']}/${name.replaceAll(' ', '-')}-${String(width)}.png` })
      }
      await start(page, 'signedOut=1&registration=INVITE&language=test')
      await expect(card(page)).toBeVisible()
      await look('the card for the sign-in')
      await card(page).locator('input[name="USER_NAME"]').fill('nobody')
      await card(page).locator('input[name="PASSWORD"]').fill('a wrong password')
      await page.keyboard.press('Enter')
      await expect(card(page).locator('.card-note')).toHaveAttribute('data-problem', 'true')
      await look('the card with a problem', ['nobody'])
      await page.locator('.card-behind .card-tab').click()
      await expect(card(page).locator('input')).toHaveCount(4)
      await look('the card of a new reader', ['nobody'])
      await card(page).locator('input[name="USER_NAME"]').fill('A reader')
      await card(page).locator('input[name="DISPLAY_NAME"]').fill('Ada')
      await card(page).locator('input[name="PASSWORD"]').fill('short')
      await page.keyboard.press('Enter')
      await expect(card(page).locator('.card-note')).toHaveAttribute('data-problem', 'true')
      await look('the card of a new reader with a problem', ['nobody', 'A reader', 'Ada'])

      await start(page, 'language=test')
      await callDesk(page)
      const [name, userName] = await card(page).evaluate((paper) => [paper.querySelector('header .card-ink')?.textContent ?? '', paper.querySelector('.card-lines b')?.textContent ?? ''])
      const own = [name, userName]
      await look('the own card', own)
      await card(page).locator('.card-pencil').click()
      const code = await card(page).locator('.card-code').textContent()
      await look('the own card with an invite', [...own, code ?? ''])
      for (const [side, line] of [['the card for a new name', 'header .card-ink'], ['the card for a new password', '.card-lines .card-ink']] as const) {
        await card(page).locator(line).first().click()
        await expect(card(page).locator('form')).toBeVisible()
        await look(side, own)
        await page.keyboard.press('Enter')
        await rest(page)
        if (side.endsWith('password')) break
        await expect(card(page).locator('form')).toHaveCount(0)
        await expect(card(page).locator('.card-side')).toBeVisible()
      }

      await start(page, 'language=test')
      await callDesk(page)
      await openDrawer(page)
      await look('the open drawer', own)
      const { engraved, printSizes } = await page.evaluate(() => ({ engraved: window.desk.engraved, printSizes: window.desk.printSizes }))
      expect(engraved.map(({ text }) => /^\[.*\]$/.test(text))).toEqual([true, true, true])
      for (const [index, { left }] of engraved.entries()) expect(left).toBeGreaterThan((engraved[index - 1]?.right ?? 0) - 0.01)
      expect(printSizes.slide).toBeGreaterThanOrEqual(LEAST_SIZE)
    })
  }
})

/** Each text of the catalog is in brackets in the test language, and a sentence of a server is not. */
const OF_THE_CATALOG = /^\[.*\]$/s

test('no paper shows a sentence of the server', async ({ page }) => {
  await openHome(page, 'language=test')
  // The catalog knows no book with this number.
  await press(page, 'drawer-2')
  const note = page.locator('#catalog-note')
  await expect(note).toBeVisible()
  await page.keyboard.type('9780306406157')
  await expect(note).toHaveAttribute('data-problem', 'true')
  await expect(note).toHaveText(OF_THE_CATALOG)
  await press(page, 'drawer-2')
  await expect(note).toHaveCount(0)
  await rest(page)

  // The reader blocks this address, so their own library refuses the card.
  await press(page, 'address-book')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  const empty = page.locator('.address-book .book-side:not([inert]) [data-card="empty"]')
  for (let count = 0; count < 4 && (await empty.count()) === 0; count++) {
    await page.keyboard.press('ArrowRight')
    await rest(page)
  }
  await empty.click()
  await rest(page)
  const friend = page.locator('.friend-card:not([inert])')
  await friend.getByRole('textbox').fill('rude@b.example')
  await page.keyboard.press('Enter')
  await expect(friend.getByRole('textbox')).toHaveCount(0)
  await rest(page)
  await friend.locator('.friend-ways .paper-word').first().click()
  await expect(friend.locator('.friend-note[data-problem]')).toHaveText(OF_THE_CATALOG)
  await rest(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('.address-book')).toHaveCount(0)
  await rest(page)

  // The library of this friend doesn't answer.
  await goTo(page, 'lee')
  expect(await refused(page)).toMatch(OF_THE_CATALOG)
})

test('the words below a crossed-out line stay on the card in the test language', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 600 })
  await open(page, 0)
  await page.goto('/?language=test')
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  const book = await openBook(page, 'Foundation')
  await book.locator('.page-line-edit').first().click()
  await book.locator('.entry [data-quiet]').last().click()
  const line = page.locator('.crossed .page-line-edit')
  await expect(line).toHaveAttribute('aria-disabled', 'false')
  await line.click()
  const words = page.locator('.crossed-actions button')
  // The first press on the rubber changes both words.
  for (const press of [false, true]) {
    if (press) await words.last().click()
    await rest(page)
    await expect(words).toHaveText([/^\[.*\]$/, /^\[.*\]$/])
    const { cut, lines } = await page.locator('.crossed-actions').evaluate((all) => {
      // The row gets wider with its words, and the list doesn't.
      const area = all.closest('ol')?.getBoundingClientRect() ?? new DOMRect()
      return {
        cut: [...all.children].filter((each) => each.scrollWidth > each.clientWidth + 1 || each.getBoundingClientRect().right > area.right + 1 || each.getBoundingClientRect().left < area.left - 1).map((each) => each.textContent),
        lines: all.getBoundingClientRect().height / parseFloat(getComputedStyle(all).lineHeight),
      }
    })
    expect(cut).toEqual([])
    // The text below stays on the printed lines.
    expect(Math.abs(lines - Math.round(lines))).toBeLessThan(0.03)
  }
})

test('the engraved words of the slide have a space between them', async ({ page }) => {
  await open(page, 0)
  const words = await page.evaluate(() => window.desk.engraved)
  expect(words.map(({ text }) => text)).toEqual(['Calm', 'As this device', 'Lively'])
  // Each word has the space from one notch to the next one: 55 mm.
  for (const { text, left, right } of words) expect(right - left, text).toBeLessThan(54.5)
})

for (const [region, written, until, rating] of [
  ['US', 'March 4, 2015', /^until \p{L}+ \d+$/u, '8.75'],
  ['DE', '3 April 2015', /^until \d+ \p{L}+$/u, '8,75'],
] as const) {
  test(`the library card and the invite have the dates of the region ${region}`, async ({ page }) => {
    await start(page, `region=${region}`)
    await callDesk(page)
    await card(page).getByRole('button', { name: 'Write an invite for one new reader' }).click()
    await expect(card(page).locator('.card-code + span')).toHaveText(until)
    await page.keyboard.press('Escape')
    await rest(page)
    const book = await openBook(page, 'Foundation')
    await page.getByRole('button', { name: 'Write a line' }).click()
    const field = page.getByRole('textbox', { name: 'Date read' })
    await field.fill('3/4/2015')
    await expect(book.locator('.entry-date-note')).toHaveText(`= ${written}`)
    await page.getByRole('button', { name: 'Write it down' }).click()
    await expect(page.locator('.entry')).toHaveCount(0)
    const line = page.getByRole('button', { name: `Change the line of ${written}` })
    await expect(line).toHaveCount(1)
    // The reader gets the same words back, and the room can read them.
    await line.click()
    await expect(field).toHaveValue(written)
    await expect(book.locator('.entry-date-note')).not.toHaveAttribute('data-problem', 'true')
    expect(await page.evaluate((region) => window.formatsOf(region).number(8.75), region)).toBe(rating)
  })
}

test('each browser engine has the same dates, numbers, and alphabet for a region', async ({ page }) => {
  await open(page, 0)
  const read = (region: string) =>
    page.evaluate((region) => {
      const formats = window.formatsOf(region)
      const names = ['Zoe', 'Åsa', 'adam', 'Book 10', 'Book 9', 'Émile', 'Emma', 'Ян', 'Анна', '村上', 'あべ']
      return [formats.shortDate('2026-12-24'), formats.shortDate('2026-03-05'), formats.dateForm, formats.number(12345.75), formats.month(9, 'short'), formats.list(['a', 'b', 'c']), names.sort(formats.compare).join(' ')]
    }, region)
  const words = ['Sep', 'a, b, and c', 'adam Åsa Book 9 Book 10 Émile Emma Zoe Анна Ян あべ 村上']
  expect(await read('US')).toEqual(['12/24/2026', '03/05/2026', 'month-first', '12,345.75', ...words])
  expect(await read('GB')).toEqual(['24/12/2026', '05/03/2026', 'day-first', '12,345.75', ...words])
  expect(await read('DE')).toEqual(['24.12.2026', '05.03.2026', 'day-first', '12.345,75', ...words])
  expect(await read('JP')).toEqual(['2026/12/24', '2026/03/05', 'year-first', '12,345.75', ...words])
})
