import { expect, type Page } from '@playwright/test'
import { item, labelOf, NIGHTLY, open, openBook, press, rest, slip, test } from './room.ts'
import { findInkOnOtherPapers, LEAST_SIZE, readSizes } from './words.ts'

const LONG_TEXT = 'A long text has many lines, and the paper shows the first ones. '.repeat(12)

/** Brings each paper to the reader, one after the other, and looks at it. */
async function tour(page: Page, look: (name: string) => Promise<void>) {
  const at = async (name: string) => {
    await rest(page)
    await look(name)
  }
  const leave = async (title: string) => {
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: title })).toHaveCount(0)
    await rest(page)
  }
  for (const title of ['Dune', 'Hyperion']) {
    const book = await openBook(page, title)
    await at(`the card of ${title}`)
    await book.getByRole('button', { name: 'Write a line' }).click()
    await page.keyboard.type('tomorrow')
    await page.keyboard.press('Tab')
    await at(`the form of ${title}`)
    await book.getByRole('button', { name: 'Leave it' }).click()
    await book.getByRole('button', { name: 'Private note', exact: true }).click()
    await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
    await page.keyboard.type(LONG_TEXT)
    await at(`the open note of ${title}`)
    await book.getByRole('button', { name: 'Leave it' }).click()
    await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
    await leave(title)
  }
  // The card is full, and the reads have long texts.
  const long = await openBook(page, 'Dune')
  await long.getByRole('button', { name: 'Write a line' }).click()
  await long.getByRole('textbox', { name: 'Review' }).fill(LONG_TEXT)
  await at('the form with a long text')
  await long.getByRole('button', { name: 'Write it down' }).click()
  await expect(long.getByRole('button', { name: 'More below' })).toBeVisible()
  await at('the full card')
  await leave('Dune')
  let book = await openBook(page, 'Hyperion')
  await book.getByRole('button', { name: 'Not finished? Write why' }).click()
  await at('the line "Not finished"')
  await book.getByRole('button', { name: 'Leave it' }).click()
  await leave('Hyperion')
  book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: 'Stamp the format' }).click()
  await at('the stamps')
  await page.keyboard.press('Escape')
  await book.getByRole('button', { name: /^Status/ }).click()
  await at('the ribbon card')
  await page.getByRole('button', { name: 'New ribbon' }).click()
  await at('a new ribbon')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await rest(page)
  await leave('Foundation')

  await press(page, await labelOf(page, 'Classics'))
  await at('a label')
  await page.keyboard.press('Escape')
  await rest(page)

  const card = page.locator('.catalog-card:not([inert])')
  await press(page, 'drawer-2')
  await expect(card).toHaveAttribute('data-still', 'true')
  await at('an index card')
  await card.getByLabel('ISBN, title, or author').fill('dahl')
  await expect(page.locator('.catalog-results li')).toHaveCount(2)
  await at('the results')
  await card.getByLabel('ISBN, title, or author').fill('')
  await page.getByRole('button', { name: 'By hand' }).click()
  await card.getByRole('button', { name: 'Write it down' }).click()
  await at('a card by hand')
  await card.getByRole('button', { name: 'Tear it up' }).click()
  await page.getByRole('button', { name: 'A list' }).click()
  await card.getByRole('textbox').fill('9780000000019')
  await at('a list')
  await card.getByRole('textbox').fill('')
  await press(page, 'drawer-2')
  await expect(page.locator('.catalog-card')).toHaveCount(0)

  await item(page, 'Neuromancer').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  await expect(slip(page)).toBeVisible()
  await at('the slip')
}

for (const [width, height] of [[1150, 650], [820, 600]] as const) {
  test.describe(`at ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height } })
    test(`no word is smaller than ${String(LEAST_SIZE)} pixels, and no word goes over another paper, ${String(width)}x${String(height)}`, { tag: NIGHTLY }, async ({ page }) => {
      await open(page, 0)
      const small = new Set<string>()
      const over = new Set<string>()
      let count = 0
      await tour(page, async (name) => {
        const words = await readSizes(page)
        expect(words.length, name).toBeGreaterThan(0)
        count += words.length
        for (const { text, size } of words) if (size < LEAST_SIZE - 0.05) small.add(`${name}: "${text}" has ${size.toFixed(1)} px`)
        for (const problem of await findInkOnOtherPapers(page)) over.add(`${name}: ${problem}`)
      })
      expect(count).toBeGreaterThan(80)
      expect([...small]).toEqual([])
      expect([...over]).toEqual([])
    })
  })
}

test('the words "Not finished" and the rating have a place on one line, also on the card of a small book', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  for (const title of ['American Gods', 'Anna Karenina']) {
    const book = await openBook(page, title)
    await book.getByRole('button', { name: 'Not finished? Write why' }).click()
    await book.getByRole('button', { name: '9 of 10', exact: true }).click()
    await book.getByRole('button', { name: 'Write it down' }).click()
    for (const [width, height] of [[1150, 650], [820, 600]] as const) {
      await page.setViewportSize({ width, height })
      await rest(page)
      const lines = await book.locator('.page-line').evaluate((all) => all.getBoundingClientRect().height / parseFloat(getComputedStyle(all).lineHeight))
      expect(lines, `${title}, ${String(width)}x${String(height)}`).toBeCloseTo(1, 1)
    }
    await page.setViewportSize({ width: 1150, height: 650 })
    await rest(page)
    await page.keyboard.press('Escape')
    await expect(book).toHaveCount(0)
    await rest(page)
  }
})
