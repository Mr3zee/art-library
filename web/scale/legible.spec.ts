import { expect, type Page } from '@playwright/test'
import { crossedLine, crossOut, rubOut, writeLine } from './card.ts'
import { announced, failMove, item, labelOf, lift, NIGHTLY, objectOf, open, openBook, pointOf, press, rest, someBook, test } from './room.ts'
import { readSheet, turnLampOff } from './contrast.ts'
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
  await expect(page.locator('[aria-live]').first()).toContainText('is on the card.')
  // The card shows its start or its end, because the reader saved the line from the lower end of a long form.
  for (const part of ['one end', 'the other end']) {
    await at(`the full card, ${part}`)
    await long.getByRole('button', { name: /^(More below|Back to the top)$/ }).click()
  }
  await leave('Dune')
  let book = await openBook(page, 'Hyperion')
  await book.getByRole('button', { name: 'Not finished? Write why' }).click()
  await at('the line "Not finished"')
  await book.getByRole('button', { name: 'Leave it' }).click()
  await leave('Hyperion')
  book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 10, LONG_TEXT)
  await crossOut(book, 'May 2024')
  await at('a crossed-out line')
  await writeLine(book, '2025', 3, 'Short.')
  await crossOut(book, '2025')
  await crossedLine(book, 'read of 2025').click()
  await at('an open crossed-out line')
  await rubOut(book).click()
  await at('the rubber on the pocket')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await book.getByRole('button', { name: 'Private note', exact: true }).click()
  await page.keyboard.type('Bob has it. '.repeat(6))
  await page.keyboard.press('Control+Enter')
  await book.getByRole('button', { name: /^Open the private note/ }).click()
  await book.getByRole('button', { name: 'Cross out the private note' }).click()
  await at('a crossed-out note')
  await crossedLine(book, 'private note').click()
  await rubOut(book).click()
  await at('the rubber on the note')
  for (let count = 0; count < 3; count++) await page.keyboard.press('Escape')
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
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
  await rest(page)
  await page.locator('[data-object^="crate-book "]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.crate-strip')).toHaveAttribute('data-still', 'true')
  await at('the strip of the crate')
  await page.keyboard.press('Escape')
  await expect(page.locator('.crate-strip')).toHaveCount(0)
  await rest(page)
  // A narrow window shows only a part of the bookcase.
  await page.evaluate(() => { window.room.engine.rig.goTo(0) })
  await rest(page)
  await failMove(page, 'Other worlds', 'Ideas')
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
      expect.soft([...small]).toEqual([])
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

/** The middle of a 3D paper on the window, without its edge. */
const middleOf = (page: Page, name: 'note' | 'sign') =>
  page.evaluate((name) => {
    const { objects, rig } = window.room.engine
    const { group } = objects[name]
    const box = name === 'note' ? objects.note.hotspot.box : (() => {
      const at = group.position
      const [x, y] = [55 * group.scale.x, 9 * group.scale.x]
      return { min: { x: at.x - x, y: at.y - y, z: at.z }, max: { x: at.x + x, y: at.y + y, z: at.z } }
    })()
    const on = (x: number, y: number, z: number) => {
      const point = group.position.clone().set(x, y, z).project(rig.camera)
      return { x: ((point.x + 1) / 2) * innerWidth, y: ((1 - point.y) / 2) * innerHeight }
    }
    const [from, to] = [on(box.min.x, box.max.y, box.min.z), on(box.max.x, box.min.y, box.min.z)]
    const [width, height] = [to.x - from.x, to.y - from.y]
    return { x: from.x + width * 0.06, y: from.y + height * 0.2, width: width * 0.88, height: height * 0.7, isInside: from.y > 0 && from.x > 0 }
  }, name)

test.describe('the messages of the room', () => {
  test.use({ deviceScaleFactor: 2 })

  const expectReadable = async (page: Page, name: 'note' | 'sign', light: string) => {
    await rest(page)
    const { isInside, ...clip } = await middleOf(page, name)
    expect(isInside, light).toBe(true)
    if (name === 'note') expect(await page.evaluate(() => window.room.coversOf('note')), light).toEqual([])
    const { contrast } = await readSheet(page, clip)
    if (process.env['CONTRAST_LOG']) console.log(`${name}, ${light}: ${contrast.toFixed(1)}`)
    expect(contrast, `the ${name}, ${light}`).toBeGreaterThan(4.5)
  }

  test('a note on the wall and the refusal of the cart are readable with the lamp on and off', { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    for (const light of ['with the lamp', 'without the lamp']) {
      if (light === 'without the lamp') await turnLampOff(page)
      // The state of the room shows both papers. A paper that only the test showed would go away with the next render of the room.
      await page.evaluate(() => { window.room.failNextChange() })
      const { x, y } = await someBook(page)
      const crate = await objectOf(page, 'crate')
      await lift(page, { x, y })
      await page.mouse.move(crate.x, crate.y - 60, { steps: 8 })
      await page.mouse.up()
      await expect(page.locator('[data-object="note"]')).toHaveCount(1)
      await expectReadable(page, 'note', light)
      const read = await pointOf(page, 'Dune')
      await lift(page, read)
      const cart = await someBook(page, 'cart')
      await page.mouse.move(cart.x, cart.y, { steps: 8 })
      await page.mouse.up()
      await expect(announced(page)).toContainText('it stays in the library')
      await expectReadable(page, 'sign', light)
    }
  })

  for (const [name, answer] of [
    ['no network', null],
    ['a gateway without its server', { status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>' }],
    ['an error of the server', { status: 500, body: '' }],
  ] as const) {
    test(`after a failed load, the note is readable and has no technical words: ${name}`, { tag: NIGHTLY }, async ({ page }) => {
      await page.route('**/api/**', (route) => (answer ? route.fulfill(answer) : route.abort()))
      await page.goto('/?http=1')
      const live = page.locator('[aria-live]').first()
      await expect(live).toHaveText(/Pull the lamp cord to try again/)
      expect(await live.textContent()).not.toMatch(/\d|HTTP|status|server|gateway/i)
      await expectReadable(page, 'note', name)
    })
  }
})
