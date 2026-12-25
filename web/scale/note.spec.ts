import { expect, type Locator, type Page } from '@playwright/test'
import { crossedLine, expectDry, writeAgain } from './card.ts'
import { announced, expectStill, findProblems, item, NIGHTLY, open, openBook, rest, START_LIMIT, test } from './room.ts'

const blank = (book: Locator) => book.getByRole('button', { name: 'Private note', exact: true })
const written = (book: Locator) => book.getByRole('button', { name: 'Open the private note. Only you see it.' })
const field = (book: Locator) => book.getByRole('textbox', { name: 'Private note' })
const way = (page: Page) => page.evaluate(() => window.room.note.way)

/** The note came to rest on the page, or in its pocket. The engine tells React one frame later. */
async function atRest(page: Page, state: 'in' | 'out') {
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', state)
  await rest(page)
  expect(await way(page)).toBe(state === 'out' ? 1 : 0)
}

const boxOf = async (part: Locator) => {
  const box = await part.boundingBox()
  if (!box) throw new Error('The part is not visible.')
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height }
}

async function expectApart(first: Locator, second: Locator) {
  const [a, b] = [await boxOf(first), await boxOf(second)]
  const [across, down] = [Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)]
  // A part of a pixel is a rounding error.
  expect(Math.min(across, down) < 0.5, `${JSON.stringify(a)} and ${JSON.stringify(b)}`).toBe(true)
}

for (const [place, title] of [['shelf', 'Neuromancer'], ['cart', 'The Road']] as const) {
  test(`the private note comes out, is written, and goes back in each way, on a ${place}`, async ({ page }) => {
    await open(page, 0)
    const book = await openBook(page, title)
    await blank(book).click()
    await expect(field(book)).toBeFocused()
    await atRest(page, 'out')
    await expect(book.getByRole('group', { name: 'Private note' })).toContainText('Only you see this')
    // Nothing was written, so nothing is saved.
    await page.keyboard.press('Escape')
    await atRest(page, 'in')
    await expect(blank(book)).toBeFocused()

    await page.keyboard.press('Enter')
    await page.keyboard.type('Bob has it.')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Ask in May.')
    await page.keyboard.press('Escape')
    await expect(announced(page)).toHaveText('The private note is in the pocket of the card. Only you see it.')
    await atRest(page, 'in')
    await expect(written(book)).toBeFocused()

    const text = book.locator('.page-title').getByRole('heading')
    const ways = {
      'the words': () => book.getByRole('button', { name: 'Fold it back' }).click(),
      'a press on the page': async () => {
        const { left, top } = await boxOf(book.locator('.page-title'))
        await page.mouse.click(left + 40, top + 12)
      },
      'a press beside the book': () => page.mouse.click(12, 320),
      'the keys of a form': () => page.keyboard.press('Control+Enter'),
    }
    let last = 'Bob has it.\nAsk in May.'
    for (const [name, putBack] of Object.entries(ways)) {
      await written(book).click()
      await expect(field(book)).toHaveValue(last)
      await atRest(page, 'out')
      last = `Saved by ${name}`
      await field(book).fill(last)
      await putBack()
      await atRest(page, 'in')
      await expect(book).toHaveCount(1)
      await expect(text).toBeVisible()
    }

    // "Leave it" drops the change.
    await written(book).click()
    await field(book).fill('Not this')
    await book.getByRole('button', { name: 'Leave it' }).click()
    await atRest(page, 'in')
    await written(book).click()
    await expect(field(book)).toHaveValue(last)

    await book.getByRole('button', { name: 'Cross out' }).click()
    await expect(field(book)).toHaveValue('')
    await expectDry(crossedLine(book, 'private note'))
    await page.keyboard.press('Escape')
    await expect(blank(book)).toBeVisible()
    await atRest(page, 'in')
    await blank(book).click()
    await atRest(page, 'out')
    await crossedLine(book, 'private note').click()
    await writeAgain(book).click()
    await expect(field(book)).toHaveValue(last)
    // An empty text crosses the note out too.
    await expect(crossedLine(book)).toHaveCount(0)
    await field(book).fill('')
    await page.keyboard.press('Escape')
    await expect(announced(page)).toHaveText(`Crossed out: private note. ${last}`)
    await atRest(page, 'in')
    await expect(blank(book)).toBeVisible()
    await expectStill(page)
    expect(await findProblems(page)).toEqual([])
    await page.keyboard.press('Escape')
    await expect(book).toHaveCount(0)
    await rest(page)
  })
}

test('the note, the line of the card, and the ink pad never cover each other', async ({ page }) => {
  await open(page, 0)
  for (const [width, height] of [[1150, 650], [820, 600], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    // In a narrow window the book isn't in the view, and the keyboard finds it.
    await item(page, 'Foundation').focus()
    await page.keyboard.press('Enter')
    const book = page.getByRole('dialog', { name: 'Foundation' })
    await expect(book).toHaveAttribute('data-ready', 'true')
    await rest(page)
    await book.getByRole('button', { name: 'Write a line' }).click()
    await rest(page)
    const pad = page.locator('.ink-pad')
    await expectApart(book.locator('.note-corner'), pad)
    await expectApart(book.locator('.note-corner'), book.locator('.page-lines'))
    await blank(book).click()
    await atRest(page, 'out')
    await expectApart(book.locator('.note-sheet'), pad)
    await expectApart(book.locator('.note-sheet'), book.locator('.page-card'))
    // Each control is on a paper: the card, the title page, or the note (P-081).
    const lost = await book.evaluate((page) => {
      const papers = [...page.querySelectorAll('.page-card, .page-title, .note-sheet')].map((each) => each.getBoundingClientRect())
      return [...page.querySelectorAll('button:not(.page-back, .page-ribbon), input, textarea')]
        .filter((each) => each.getClientRects().length > 0 && getComputedStyle(each).visibility === 'visible')
        .filter((each) => {
          const { left, right, top, bottom } = each.getBoundingClientRect()
          return !papers.some((paper) => left > paper.left - 1 && right < paper.right + 1 && top > paper.top - 1 && bottom < paper.bottom + 1)
        })
        .map((each) => each.textContent)
    })
    expect(lost).toEqual([])
    // The words of the title are over the 3D scene, so the part under the note is cut out of them.
    const cut = () => book.locator('.page-title').evaluate((each) => getComputedStyle(each).clipPath)
    expect(await cut()).toContain('evenodd')
    await expect(book.getByRole('textbox', { name: 'Date read' })).toBeVisible()
    // Escape goes to the paper with the focus.
    await field(book).fill('Second shelf')
    await page.keyboard.press('Escape')
    await atRest(page, 'in')
    expect(await cut()).toBe('none')
    await expect(book.getByRole('textbox', { name: 'Date read' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(book.locator('.entry')).toHaveCount(0)
    await written(book).click()
    await field(book).fill('')
    await page.keyboard.press('Escape')
    await atRest(page, 'in')
    await book.focus()
    await page.keyboard.press('Escape')
    await expect(book).toHaveCount(0)
    await rest(page)
  }
})

test('the note passes through nothing while the stamp is on its pad', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await rest(page)
  await page.evaluate(() => { window.room.watchCollisions() })
  await blank(book).click()
  await atRest(page, 'out')
  await page.keyboard.press('Escape')
  await atRest(page, 'in')
  // The number and the note one right after the other: the note waits for the stamp.
  await page.evaluate(() => {
    const seen: boolean[] = []
    Object.assign(window, { seen })
    let last = 0
    const look = () => {
      const { note, engine } = window.room
      if (last === 0 && note.way > 0) seen.push((engine.stamp as unknown as { target: unknown }).target !== null)
      last = note.way
      requestAnimationFrame(look)
    }
    look()
  })
  await book.getByRole('button', { name: '1 of 10', exact: true }).click()
  await blank(book).click()
  await atRest(page, 'out')
  expect(await page.evaluate(() => (window as unknown as { seen: boolean[] }).seen)).toEqual([false])
  await page.keyboard.press('Escape')
  await atRest(page, 'in')
  // The other order: the stamp starts while the note is on its way over the card, and passes below it.
  for (const [value, start] of [[3, 0.02], [8, 0.02], [4, 0.2], [9, 0.3]] as const) {
    await blank(book).click()
    await page.waitForFunction((start) => window.room.note.way > start, start)
    await book.getByRole('button', { name: `${String(value)} of 10`, exact: true }).evaluate((each: HTMLButtonElement) => { each.click() })
    await atRest(page, 'out')
    await page.keyboard.press('Escape')
    await atRest(page, 'in')
  }
  const report = await page.evaluate(() => window.room.stopCollisions())
  expect(report?.samples).toBeGreaterThan(100)
  expect(report?.collisions).toEqual([])
})

test('a long note slides by whole lines, and a note that is too long stays open', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Neuromancer')
  await blank(book).click()
  await atRest(page, 'out')
  const text = 'He asked for it in the spring. '.repeat(330).slice(0, 9990)
  await field(book).fill(text)
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' the end')
  const rows = book.locator('.note-rows')
  // The line with the pen is visible.
  await expect.poll(() => rows.evaluate((all) => all.scrollHeight - all.clientHeight - all.scrollTop < parseFloat(getComputedStyle(all).lineHeight) * 2)).toBe(true)
  await field(book).fill(text.repeat(2))
  await expect(book.locator('.note-remark')).toHaveAttribute('data-problem', 'true')
  await page.keyboard.press('Escape')
  await page.mouse.click(12, 320)
  await expect(book).toHaveCount(1)
  await expect(field(book)).toBeFocused()
  // The ribbon card doesn't come over a note that can't go back.
  await book.getByRole('button', { name: /^Status/ }).click()
  await rest(page)
  await expect(page.locator('.ribbon-card')).toHaveCount(0)
  await field(book).fill(text)
  await page.keyboard.press('Escape')
  await atRest(page, 'in')
  await written(book).click()
  await atRest(page, 'out')
  await expect(field(book)).toHaveValue(text.trim())
})

test('the ribbon card and the way back of the book wait for the note', async ({ page }) => {
  await open(page, 0)
  let book = await openBook(page, 'Foundation')
  await blank(book).click()
  await field(book).fill('Second shelf')
  await atRest(page, 'out')
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    const look = () => {
      const { note, engine } = window.room
      if (note.way > 0 && document.querySelector('.ribbon-card')) seen.push('ribbon card')
      if (note.way > 0 && engine.pulled.openAngle < 0.98) seen.push('cover')
      requestAnimationFrame(look)
    }
    look()
  })
  await book.getByRole('button', { name: /^Status/ }).click()
  await expect(page.getByRole('dialog', { name: 'Ribbons' })).toBeVisible()
  await atRest(page, 'in')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ribbon-card')).toHaveCount(0)
  await written(book).click()
  await atRest(page, 'out')
  await book.getByRole('button', { name: 'Put back' }).press('Enter')
  await expect(book).toHaveCount(0)
  await rest(page)
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([])
  book = await openBook(page, 'Foundation')
  await expect(written(book)).toBeVisible()
})

for (const [room, title] of [['books', 'Foundation'], ['films', 'Our Summer at Pebble Quay']] as const) {
  test(`one press on "Put back" folds the note and then puts the item back, from a shelf and from the crate, ${room}`, async ({ page }) => {
    await page.goto(`/?room=${room}`)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await rest(page)
    const paper = page.locator('.page')
    const shut = async () => {
      await atRest(page, 'out')
      await page.evaluate(() => {
        const seen = { early: 0, folding: 0 }
        Object.assign(window, { seen })
        const look = () => {
          const { note, engine } = window.room
          if (note.way > 0 && note.way < 1) seen.folding++
          if (note.way > 0 && engine.pulled.openAngle < 0.98) seen.early++
          if (engine.pulled.awayId !== null) requestAnimationFrame(look)
        }
        look()
      })
      await paper.getByRole('button', { name: 'Put back', exact: true }).press('Enter')
      await expect(paper).toHaveCount(0)
      await rest(page)
      const seen = await page.evaluate(() => (window as unknown as { seen: { early: number; folding: number } }).seen)
      expect(seen.folding).toBeGreaterThan(0)
      expect(seen.early).toBe(0)
    }
    const shown = page.locator('.mirror [data-item]', { hasText: title }).first()
    const itemId = (await shown.getAttribute('data-item')) ?? ''
    await shown.press('Enter')
    await expect(paper).toHaveAttribute('data-ready', 'true')
    await rest(page)
    await blank(paper).click()
    await field(paper).fill('Bob has it.')
    await shut()
    await shown.focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('Delete')
    await page.locator(`[data-object="crate-book ${itemId}"]`).press('Enter')
    await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
    await expect(paper).toHaveAttribute('data-ready', 'true')
    await rest(page)
    await page.locator('.note-corner').click()
    await expect(page.locator('.note-sheet')).toContainText('Bob has it.')
    await shut()
  })
}

test('the picture of the note has its words on the way, and each frame has one of them', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await page.evaluate(() => {
    const seen = { both: 0, none: 0, moving: 0, blank: 0 }
    Object.assign(window, { seen })
    const look = () => {
      const { note, engine } = window.room
      if (note.picture + note.elements > 1) seen.both++
      if (note.picture + note.elements < 1) seen.none++
      if (note.way > 0 && note.way < 1) {
        seen.moving++
        const picture = engine.materials.noteInk.uInk.value?.image as HTMLCanvasElement | undefined
        const data = picture?.getContext('2d')?.getImageData(0, 0, picture.width, picture.height).data
        if (!data?.some((value) => value > 0)) seen.blank++
      }
      requestAnimationFrame(look)
    }
    look()
  })
  await blank(book).click()
  // The user already writes while the note is on its way.
  await page.waitForFunction(() => window.room.note.way > 0.05)
  await page.keyboard.type('Bob')
  await atRest(page, 'out')
  await page.keyboard.press('Escape')
  await atRest(page, 'in')
  const seen = await page.evaluate(() => (window as unknown as { seen: Record<string, number> }).seen)
  expect(seen).toMatchObject({ both: 0, none: 0, blank: 0 })
  expect(seen['moving']).toBeGreaterThan(5)
})

test('the keyboard alone writes a note, and the Tab key stays in the book', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await item(page, 'Dune').focus()
  await page.keyboard.press('Enter')
  const book = page.getByRole('dialog', { name: 'Dune', exact: true })
  await expect(book).toHaveAttribute('data-ready', 'true')
  for (let count = 0; count < 20 && !(await blank(book).evaluate((each) => each === document.activeElement)); count++) await page.keyboard.press('Tab')
  await expect(blank(book)).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Sand in the pages')
  await page.keyboard.press('Tab')
  await expect(book.getByRole('button', { name: 'Fold it back' })).toBeFocused()
  await page.keyboard.press('Enter')
  await atRest(page, 'in')
  await expect(written(book)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(book).toHaveCount(0)
  await expect(item(page, 'Dune')).toBeFocused()
})

test('the card has pencil words for a missing date, and its foot has the offer for a book that is not finished', async ({ page }) => {
  await open(page, 0)
  let book = await openBook(page, 'Neuromancer')
  const offer = book.locator('.page-foot-words')
  await expect(offer).toHaveText('Not finished? Write why')
  await expect(offer).toHaveAttribute('data-stopped', 'false')
  await book.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('button', { name: 'Postponed', exact: true }).click()
  await expect(offer).toHaveAttribute('data-stopped', 'true')
  await rest(page)
  // Below all lines, and beside the corner of the note.
  await expectApart(offer, book.locator('.page-lines'))
  await expectApart(offer, book.locator('.note-corner'))

  await book.getByRole('button', { name: 'Write a line' }).click()
  const date = book.getByRole('textbox', { name: 'Date read' })
  await expect(date).not.toHaveValue('')
  await book.getByRole('button', { name: 'No date' }).click()
  await expect(date).toHaveValue('')
  await expect(date).toBeFocused()
  await expect(book.getByText('a day, a month, a year, or nothing')).toBeVisible()
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.locator('.page-line')).toHaveText(['No date'])
  await expect(offer).toBeHidden()
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(book).toHaveCount(0)
  await rest(page)
  // A book on the cart has no offer.
  book = await openBook(page, 'The Road')
  await expect(book.locator('.page-foot-words')).toHaveCount(0)
})

test('a new size of the window paints no picture of the note', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await blank(book).click()
  await atRest(page, 'out')
  const picture = () => page.evaluate(() => {
    const { value } = window.room.engine.materials.noteInk.uInk
    return `${value?.uuid ?? ''} ${String(value?.version)}`
  })
  const before = await picture()
  for (const [width, height] of [[1000, 600], [820, 600], [1150, 650]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const [sheet, card] = [await boxOf(book.locator('.note-sheet')), await boxOf(book.locator('.page-title'))]
    expect(sheet.left > card.left && sheet.right < card.right && sheet.bottom < card.bottom).toBe(true)
  }
  expect(await picture()).toBe(before)
})
