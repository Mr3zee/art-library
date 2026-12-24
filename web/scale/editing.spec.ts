import { expect, type Locator, type Page } from '@playwright/test'
import { crossedLine, crossOut, editOf, expectDry, writeAgain } from './card.ts'
import { announced, expectStill, findProblems, item, labelOf, lift, NIGHTLY, objectOf, open, openBook, places, pointOf, press, rest, rowOf, slip, test, WINDOWS } from './room.ts'

async function expectSound(page: Page) {
  await expectStill(page)
  expect(await findProblems(page)).toEqual([])
}

test('a read is written, stamped, changed, crossed out, and written again', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  const lines = book.locator('.page-line')
  const before = await lines.count()
  await book.getByRole('button', { name: 'Write a line' }).click()
  await expect(book.getByRole('textbox', { name: 'Date read' })).toBeFocused()
  await page.keyboard.type('2024-05')
  await expect(book.getByText('= May 2024')).toBeVisible()
  await book.getByRole('button', { name: '8 of 10', exact: true }).click()
  await book.getByRole('textbox', { name: 'Review' }).fill('Better the second time.')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(lines).toHaveCount(before + 1)
  await expect(book.getByRole('button', { name: 'Change the line of May 2024' })).toBeEnabled()
  await expect(book.getByRole('img', { name: 'Rated 8 of 10' })).toBeVisible()

  await book.getByRole('button', { name: 'Change the line of May 2024' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill('nonsense')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.locator('.entry-date-note[data-problem="true"]')).toBeVisible()
  await book.getByRole('textbox', { name: 'Date read' }).fill('June 2024')
  await page.keyboard.press('Enter')
  await expect(book.getByRole('button', { name: 'Change the line of June 2024' })).toBeEnabled()

  await crossOut(book, 'June 2024')
  await crossedLine(book).click()
  await writeAgain(book).click()
  await expect(editOf(book, 'June 2024')).toBeFocused()
  await expect(lines).toHaveCount(before + 1)
  await expectSound(page)
})

test('the buttons of a new line are at their place from the first moment', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await expect(book.getByRole('button', { name: 'Write a line' })).toBeVisible()
  const tops = await page.evaluate(async () => {
    document.querySelector<HTMLElement>('.page-card li .page-free')?.click()
    const frame = () => new Promise((resolve) => { requestAnimationFrame(resolve) })
    while (!document.querySelector('.entry-actions button')) await frame()
    const button = document.querySelector('.entry-actions button')
    const seen: number[] = []
    // The form opens in this time. A browser scrolls to a button in the same way before a click, or for a screen reader.
    while (document.querySelector('.entry')?.closest('li')?.getAnimations().length !== 0 || seen.length < 5) {
      button?.scrollIntoView({ block: 'nearest' })
      seen.push(Math.round(button?.getBoundingClientRect().top ?? 0))
      await frame()
    }
    return seen
  })
  expect(new Set(tops).size, tops.join(' ')).toBe(1)
  // The click comes while the form opens.
  await book.getByRole('button', { name: /^Leave it/ }).click()
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill('May 2024')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(editOf(book, 'May 2024')).toBeEnabled()
})

test('a long card stands still under a press, and the press counts', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  const list = book.locator('.page-lines ol')
  const down = book.getByRole('button', { name: 'Write it down' })
  const write = async (date: string) => {
    await book.getByRole('button', { name: 'Write a line' }).click()
    await book.getByRole('textbox', { name: 'Date read' }).fill(date)
    // The form is longer than the card, so the button is out of sight.
    await book.getByRole('textbox', { name: 'Review' }).fill('Better the second time. The mayor is the best part of it, and I read the end two times.')
    await rest(page)
  }
  const partOfLine = () => list.evaluate((all) => (all.scrollTop / parseFloat(getComputedStyle(all).lineHeight)) % 1)

  // The last movement of a scroll comes while the pointer is down. The slide to a whole line waits for the release.
  await write('May 2024')
  await down.scrollIntoViewIfNeeded()
  await rest(page)
  await expect.poll(async () => Math.abs((await partOfLine()) - Math.round(await partOfLine()))).toBeLessThan(0.1)
  const box = await down.boundingBox()
  if (!box) throw new Error('The button has no place.')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  const moved = await list.evaluate(async (all) => {
    const end = new Promise((resolve) => { all.addEventListener('scrollend', resolve, { once: true }) })
    all.scrollTop -= parseFloat(getComputedStyle(all).lineHeight) * 0.4
    const before = all.scrollTop
    await end
    await new Promise((resolve) => setTimeout(resolve, 500))
    return all.scrollTop - before
  })
  expect(moved).toBe(0)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2)
  await page.mouse.up()
  await expect(editOf(book, 'May 2024')).toBeEnabled()

  // After the release, the card goes on to a whole line.
  await write('July 2024')
  await page.mouse.move(box.x, box.y)
  await list.hover()
  await page.mouse.down()
  await list.evaluate((all) => { all.scrollTop += parseFloat(getComputedStyle(all).lineHeight) * 0.4 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs((await partOfLine()) - Math.round(await partOfLine()))).toBeLessThan(0.1)
})

test('the line "Not finished" is written, changed, crossed out, and written again', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Neuromancer')
  const words = book.getByRole('button', { name: 'Not finished? Write why' })
  const line = book.getByRole('button', { name: 'Change the line “Not finished”' })
  await words.click()
  const review = book.getByRole('textbox', { name: 'Review' })
  await expect(review).toBeFocused()
  await expect(book.getByRole('textbox', { name: 'Date read' })).toHaveCount(0)
  // The words take the focus also when they are completely gone before the user presses Escape.
  await expect(book.locator('.page-foot-words')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(words).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Too many wires.')
  await book.getByRole('button', { name: '6 of 10', exact: true }).click()
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(line).toBeFocused()
  await expect(announced(page)).toHaveText('The line “Not finished” is on the card.')
  await expect(words).toHaveCount(0)
  await expect(book.locator('.page-line')).toContainText(['Too many wires.'])
  await expect(item(page, 'Neuromancer')).toContainText('rated 6 of 10')

  await line.click()
  await book.getByRole('button', { name: '6 of 10', exact: true }).click()
  await book.getByRole('button', { name: '7 of 10', exact: true }).click()
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(item(page, 'Neuromancer')).toContainText('rated 7 of 10')
  await expect(line).toBeEnabled()

  // The rating of a later read takes the place of this one on the sticker, and the line stays below the read.
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('button', { name: '9 of 10', exact: true }).click()
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(item(page, 'Neuromancer')).toContainText('rated 9 of 10')
  await expect(book.locator('.page-line')).toHaveCount(2)
  await expect(book.locator('.page-line').last()).toContainText('Not finished')

  await expect(line).toBeEnabled()
  await line.click()
  await book.getByRole('button', { name: 'Cross out' }).click()
  await expect(line).toHaveCount(0)
  await expectDry(crossedLine(book, 'the line “Not finished”'))
  await crossedLine(book, 'the line “Not finished”').click()
  await writeAgain(book).click()
  await expect(line).toHaveCount(1)
  await expectSound(page)
})

test('the free line and the newest read of a long card are visible without a scroll', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const title = 'Thinking, Fast and Slow'
  let book = await openBook(page, title)
  for (let year = 2016; year < 2024; year++) {
    await book.getByRole('button', { name: 'Write a line' }).click()
    await book.getByRole('textbox', { name: 'Date read' }).fill(String(year))
    await book.getByRole('textbox', { name: 'Review' }).fill('It is better each time, and the last chapters are the best ones.')
    await book.getByRole('button', { name: 'Write it down' }).click()
    await expect(book.getByRole('button', { name: `Change the line of ${String(year)}` })).toBeEnabled()
  }
  await page.mouse.click(12, 320)
  await expect(book).toHaveCount(0)
  await rest(page)
  book = await openBook(page, title)
  await expect(book.locator('.page-line')).toHaveCount(9)
  const list = book.locator('.page-card ol')
  for (const [width, height] of [...WINDOWS, [820, 600] as const]) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const isVisible = await list.evaluate((all) => {
      const { top, bottom } = all.getBoundingClientRect()
      const shown = [all.querySelector('.page-free'), all.querySelector('.page-line')].map((each) => each?.getBoundingClientRect())
      const corner = document.querySelector('.note-corner')?.getBoundingClientRect()
      if (!corner || corner.top < bottom - 1) return false
      return all.scrollTop === 0 && all.scrollHeight > all.clientHeight && shown.every((each) => each && each.top >= top - 1 && each.bottom <= bottom + 1)
    })
    expect(isVisible, `${String(width)}x${String(height)}`).toBe(true)
  }
  await expect(book.locator('.page-line').first()).toContainText('2023')

  // The foot of the card leads to the older lines, and each stop shows whole lines.
  const oldest = book.locator('.page-line').last()
  const isShown = (line: typeof oldest) => line.evaluate((each) => {
    const [own, all] = [each.getBoundingClientRect(), each.closest('ol')?.getBoundingClientRect()]
    return !!all && own.top >= all.top - 1 && own.bottom <= all.bottom + 1
  })
  expect(await isShown(oldest)).toBe(false)
  for (let count = 0; count < 9 && (await book.getByRole('button', { name: 'More below' }).count()) > 0; count++) {
    const before = await list.evaluate((all) => all.scrollTop)
    await book.getByRole('button', { name: 'More below' }).click()
    await list.evaluate((all, before) => new Promise<void>((resolve) => {
      let last = -1
      const look = () => {
        if (all.scrollTop > before && all.scrollTop === last) resolve()
        else {
          last = all.scrollTop
          setTimeout(look, 60)
        }
      }
      look()
    }), before)
    const part = await list.evaluate((all) => (all.scrollTop / parseFloat(getComputedStyle(all).lineHeight)) % 1)
    expect(Math.min(part, 1 - part)).toBeLessThan(0.06)
  }
  expect(await isShown(oldest)).toBe(true)
  await book.getByRole('button', { name: 'Back to the top' }).click()
  await expect.poll(() => list.evaluate((all) => all.scrollTop)).toBe(0)

  // The line at the end keeps its place on the screen when its form closes.
  const line = book.getByRole('button', { name: 'Change the line “Not finished”' })
  await line.click()
  await book.getByRole('textbox', { name: 'Review' }).fill('The first half was enough.')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(line).toBeFocused()
  await expect(line).toBeInViewport()
  await expectStill(page)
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
  await page.getByRole('button', { name: 'Write it down' }).click()
  await expect(ribbon).toHaveAccessibleName('Status: Reread in winter')

  await page.getByRole('button', { name: 'Change the ribbon Reread in winter' }).click()
  await page.getByRole('button', { name: 'Cut it off' }).click()
  await expect(page.locator('#ribbon-note')).toContainText('1 book has this ribbon.')
  await page.getByRole('button', { name: 'Dropped', exact: true }).click()
  await expect(ribbon).toHaveAccessibleName('Status: Dropped')
  await expect(slip(page)).toContainText('The status is removed.')
  await slip(page).getByRole('button', { name: 'Take it back' }).click()
  await expect(ribbon).toHaveAccessibleName('Status: Reread in winter')
  await page.getByRole('button', { name: 'Put away' }).click()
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
  // Not `expectSound`: it waits until the slip is gone, and then nothing is left to take back.
  await rest(page)
  expect(await findProblems(page)).toEqual([])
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

test('a book that returns takes the focus only when the user is not somewhere else', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const undo = slip(page).getByRole('button', { name: 'Take it back' })
  const wind = async (book: Locator, name: string) => {
    await book.getByRole('button', { name: /^Status/ }).click()
    await page.getByRole('button', { name: 'New ribbon' }).click()
    await page.getByRole('textbox', { name: 'Name of the ribbon' }).fill(name)
    await page.getByRole('button', { name: 'Write it down' }).click()
    await expect(page.getByRole('button', { name: `Change the ribbon ${name}` })).toBeVisible()
    await page.getByRole('button', { name: 'Put away' }).click()
    await expect(page.locator('.ribbon-card')).toHaveCount(0)
  }
  const cutRibbon = async (name: string) => {
    const book = await openBook(page, 'Foundation')
    await wind(book, name)
    await book.getByRole('button', { name: /^Status/ }).click()
    await page.getByRole('button', { name: `Change the ribbon ${name}` }).click()
    await page.getByRole('button', { name: 'Cut it off' }).click()
    await page.getByRole('button', { name: 'Read', exact: true }).click()
    await expect(undo).toBeVisible()
    await page.getByRole('button', { name: 'Put away' }).click()
    await expect(page.locator('.ribbon-card')).toHaveCount(0)
    return book
  }
  // The user goes to the slip while the book is on its way.
  let book = await cutRibbon('Reread')
  await page.keyboard.press('Escape')
  await undo.focus()
  await expect(book).toHaveCount(1)
  await expect(book).toHaveCount(0)
  await rest(page)
  await expect(undo).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(slip(page)).toHaveCount(0)

  // The slip had the focus before the book moved, and the user did nothing after that.
  book = await cutRibbon('On paper')
  await undo.focus()
  await page.keyboard.press('Escape')
  await expect(book).toHaveCount(0)
  await expect(item(page, 'Foundation')).toBeFocused()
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
      expect(await page.evaluate(() => [...document.querySelectorAll('.page-card *, .paper *:not(.visually-hidden)')].filter((each) => each.scrollWidth > each.clientWidth + 1 && getComputedStyle(each).overflowX !== 'visible' && !each.matches('input')).map((each) => each.className)), name).toEqual([])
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
    await book.getByRole('button', { name: 'Write it down' }).tap()
    await book.getByRole('button', { name: 'Change the line of 2021' }).tap()
    await book.getByRole('button', { name: 'Cross out' }).tap()
    await expectDry(crossedLine(book, 'read of 2021'))
    await crossedLine(book, 'read of 2021').tap()
    await writeAgain(book).tap()
    await expect(book.getByRole('button', { name: 'Change the line of 2021' })).toHaveCount(1)
    await page.touchscreen.tap(12, 320)
    await expect(book).toHaveCount(0)
    const label = await objectOf(page, await labelOf(page, 'Classics'))
    await page.touchscreen.tap(label.x, label.y)
    await expect(page.getByRole('textbox', { name: 'Name of the shelf' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expectSound(page)
  })
})
