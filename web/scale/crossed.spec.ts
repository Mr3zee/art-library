import { expect, type Locator, type Page } from '@playwright/test'
import { crossedLine, crossOut, editOf, expectDry, leaveLine, rubAll, rubOut, writeAgain, writeLine } from './card.ts'
import { readWords, turnLampOff } from './contrast.ts'
import { goOn, stopRubberOver } from './rubber.ts'
import { announced, expectReady, expectStill, findProblems, item, NIGHTLY, open, openBook, rest, slip, test } from './room.ts'
import { expectSolid } from './watch.ts'
import { LEAST_SIZE, readSizes } from './words.ts'

const REVIEW = 'Better the second time. The mayor is the best part of it, and I read the end two times.'
/** WCAG asks for this contrast of large letters. The reader doesn't need a crossed-out line, so it is fainter than the others. */
const FADED = 3

/** The height of a line, in rows of the paper. */
const row = (each: Locator) => each.evaluate((line) => (line.closest('.page-line')?.getBoundingClientRect().height ?? 0) / parseFloat(getComputedStyle(line.closest('li') ?? line).lineHeight))
const datesOf = (book: Locator) => book.locator('.page-card li[data-key]').locator('.page-date').allTextContents()

/** In a narrow window, the camera goes to the book first. */
async function openWithKeys(page: Page) {
  await item(page, 'Foundation').focus()
  await page.keyboard.press('Enter')
  const book = page.getByRole('dialog', { name: 'Foundation' })
  await expectReady(page, book)
  await rest(page)
  return book
}

async function openNote(page: Page, book: Locator) {
  await book.locator('.note-corner').click()
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
  await rest(page)
}

test('a crossed-out line stays at its place on the card, and the user writes it again', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 9, REVIEW)
  await writeLine(book, '2025', 6)
  const before = await datesOf(book)
  await crossOut(book, 'May 2024')
  const line = crossedLine(book)
  await expect(line).toHaveAccessibleName(/^Crossed out: read of May 2024, rating 9\. Better the second time\..*… Write it again, or rub it out\.$/)
  await expect(line).toBeFocused()
  await expect(announced(page)).toContainText('Crossed out: read of May 2024')
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  expect(await datesOf(book)).toEqual(before)
  await expect.poll(() => row(line)).toBeCloseTo(1, 1)
  await expect(line).toHaveAttribute('aria-expanded', 'false')

  await line.click()
  await expect(line).toHaveAttribute('aria-expanded', 'true')
  await expect(book.locator('.crossed p')).toHaveText(REVIEW)
  await writeAgain(book).click()
  await expect(editOf(book, 'May 2024')).toBeFocused()
  await expect(announced(page)).toContainText('It is written again: read of May 2024')
  await expect(line).toHaveCount(0)
  expect(await datesOf(book)).toEqual(before)
  await rest(page)
  expect(await findProblems(page)).toEqual([])
})

test('only the second press rubs a line out, and each other action ends the first one', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 9, REVIEW)
  await crossOut(book, 'May 2024')
  const line = crossedLine(book, 'read of May 2024')
  const isRubberAway = () => page.evaluate(() => !window.room.engine.rubber.group.visible)
  const arm = async () => {
    if ((await line.getAttribute('aria-expanded')) === 'false') await line.click()
    // The second click of a double click isn't the second press.
    await rubOut(book).dblclick()
    await expect(rubAll(book)).toBeVisible()
    await rest(page)
    expect(await page.evaluate(() => window.room.engine.rubber.isWaiting)).toBe(true)
  }
  const ways: Record<string, () => Promise<unknown>> = {
    'the words': () => leaveLine(book).click(),
    Escape: () => page.keyboard.press('Escape'),
    'a press on the page': () => book.locator('.page-title h2').click(),
    'another line': () => editOf(book, '2016').click(),
    'the line itself': () => line.click(),
  }
  for (const [name, leave] of Object.entries(ways)) {
    await arm()
    await leave()
    await expect(rubAll(book), name).toHaveCount(0)
    await expect(line, name).toHaveCount(1)
    if (name === 'another line') await book.getByRole('button', { name: 'Leave it' }).click()
    await rest(page)
    expect(await isRubberAway(), name).toBe(true)
  }
  await expect(book).toHaveCount(1)

  await arm()
  await expect(announced(page)).toContainText('Rub all of it out')
  await rubAll(book).click()
  await expect(line).toHaveCount(0)
  await expect(announced(page)).toHaveText('The line is rubbed out. It is gone for good.')
  await rest(page)
  await expect(book.locator('.crossed')).toHaveCount(0)
  expect(await isRubberAway()).toBe(true)
  await expect(editOf(book, '2016')).toBeFocused()
  await expectStill(page)
  expect(await findProblems(page)).toEqual([])
})

test('the ink goes away behind the rubber', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 9, REVIEW)
  await crossOut(book, 'May 2024')
  await crossedLine(book).click()
  await rubOut(book).click()
  await rest(page)
  const first = book.locator('.crossed [data-first]')
  await expect(first).toHaveCSS('opacity', '0.4')
  await page.evaluate(() => {
    const seen: { rubbed: number; height: number; isPicture: boolean }[] = []
    Object.assign(window, { seen })
    const look = () => {
      const line = document.querySelector('.crossed')
      const rubbed = line?.querySelector<HTMLElement>('[data-rubbed]')?.dataset['rubbed']
      if (rubbed !== undefined && window.room.engine.rubber.group.visible)
        seen.push({ rubbed: Number(rubbed), height: line?.getBoundingClientRect().height ?? 0, isPicture: document.querySelector<HTMLElement>('.page')?.dataset['picture'] === 'true' })
      if (line) requestAnimationFrame(look)
    }
    look()
  })
  await rubAll(book).click()
  await rest(page)
  await expect(book.locator('.crossed')).toHaveCount(0)
  const seen = await page.evaluate(() => Reflect.get(window, 'seen') as { rubbed: number; height: number; isPicture: boolean }[])
  expect(new Set(seen.map(({ rubbed }) => rubbed)).size).toBeGreaterThan(5)
  expect(seen.every(({ rubbed }, index) => rubbed >= (seen[index - 1]?.rubbed ?? 0))).toBe(true)
  // The place of the line closes only after the rubber is away, and the words are under the rubber the whole time.
  expect(new Set(seen.map(({ height }) => Math.round(height))).size).toBe(1)
  expect(seen.every(({ isPicture }) => isPicture)).toBe(true)
})

test('the words "Leave it" and "Rub all of it out" stay until the rubber takes them away', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 9, REVIEW)
  await crossOut(book, 'May 2024')
  await crossedLine(book).click()
  await rubOut(book).click()
  await rest(page)
  await page.evaluate(() => {
    const ways: { words: string; isSeen: boolean; opacity: number; rubbed: number; ink: number }[] = []
    Object.assign(window, { ways })
    const look = () => {
      const [line, words] = [document.querySelector<HTMLElement>('.crossed'), document.querySelector<HTMLElement>('.crossed-actions')]
      if (line && line.dataset['closing'] === undefined) {
        const style = words && getComputedStyle(words)
        ways.push({
          words: words?.textContent ?? '', isSeen: style?.visibility === 'visible', opacity: Number(style?.opacity ?? 0),
          rubbed: Number(words?.dataset['rubbed'] ?? 0), ink: Number(line.querySelector<HTMLElement>('.crossed-ink')?.dataset['rubbed'] ?? 0),
        })
      }
      if (line) requestAnimationFrame(look)
    }
    look()
  })
  await rubAll(book).click()
  await expect(book.locator('.crossed')).toHaveCount(0)
  const ways = await page.evaluate(() => Reflect.get(window, 'ways') as { words: string; isSeen: boolean; opacity: number; rubbed: number; ink: number }[])
  expect(ways.length).toBeGreaterThan(10)
  // The same words are on the paper from the first press to the rubber.
  expect(new Set(ways.map(({ words }) => words)).size).toBe(1)
  expect(ways.every(({ isSeen, opacity }) => isSeen && opacity === 1)).toBe(true)
  // The rubber goes over the text first, and then over the words below it.
  const most = Math.max(...ways.map(({ ink }) => ink))
  expect(ways.every(({ rubbed, ink }) => rubbed === 0 || ink === most)).toBe(true)
  expect(new Set(ways.map(({ rubbed }) => rubbed)).size).toBeGreaterThan(3)
})

test.describe('with a clock that the test holds', () => {
  test.use({ clock: 'counted' })
  test('the words "Leave it" take a press while the rubber lies over them', async ({ page }) => {
    await open(page, 0)
    const book = await openBook(page, 'Foundation')
    await writeLine(book, 'May 2024', 9, REVIEW)
    await crossOut(book, 'May 2024')
    await crossedLine(book).click()
    await rest(page)
    const { x, y } = await stopRubberOver(page, book.locator('.crossed-actions button').first(), () => rubOut(book).click())
    await expect(leaveLine(book)).toHaveCount(1)
    await page.mouse.click(x, y)
    await goOn(page)
    await expect(leaveLine(book)).toHaveCount(0)
    await rest(page)
    await expect(crossedLine(book)).toHaveCount(1)
  })
})

test('the ink that the rubber took away never shows again', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 9, REVIEW)
  await crossOut(book, 'May 2024')
  await crossedLine(book).click()
  await rubOut(book).click()
  await rest(page)
  await page.evaluate(() => {
    const inks: number[] = []
    Object.assign(window, { inks })
    const look = () => {
      const [line, ink] = [document.querySelector<HTMLElement>('.crossed'), document.querySelector('.crossed-ink')]
      if (line?.dataset['closing'] !== undefined && ink) inks.push(Number(getComputedStyle(ink).opacity))
      if (line) requestAnimationFrame(look)
    }
    look()
  })
  await rubAll(book).click()
  await expect(book.locator('.crossed')).toHaveCount(0)
  const inks = await page.evaluate(() => Reflect.get(window, 'inks') as number[])
  expect(inks.length).toBeGreaterThan(3)
  // Only the smear stays, see `SMEAR` in `rubbing.ts`.
  expect(Math.max(...inks)).toBeLessThanOrEqual(0.1)
})

test('the line "Not finished" is crossed out, written again, and rubbed out', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Neuromancer')
  const line = book.getByRole('button', { name: 'Change the line “Not finished”' })
  const write = async (text: string) => {
    await book.getByRole('button', { name: 'Not finished? Write why' }).click()
    await book.getByRole('textbox', { name: 'Review' }).fill(text)
    await book.getByRole('button', { name: 'Write it down' }).click()
    await expect(line).toHaveAttribute('aria-disabled', 'false')
  }
  const crossed = crossedLine(book, 'the line “Not finished”')
  await write('Too many wires.')
  await line.click()
  await book.getByRole('button', { name: 'Cross out' }).click()
  await expect(crossed).toBeFocused()
  // The book has a place for the next line, and the two change their places later.
  await write('Too slow.')
  await crossed.click()
  await writeAgain(book).click()
  await expect(line).toBeFocused()
  await expect(book.locator('.page-card li:not(.crossed) .page-line')).toContainText('Too many wires.')
  await expect(crossed).toHaveAccessibleName(/Too slow\./)
  await rest(page)
  await crossed.click()
  await rubOut(book).click()
  await rubAll(book).click()
  await expect(crossed).toHaveCount(0)
  await expect(line).toHaveCount(1)
  await rest(page)
  await expect(book.locator('.crossed')).toHaveCount(0)
})

test('the private note is crossed out, written again, and rubbed out, and the note stays open', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Neuromancer')
  const field = book.getByRole('textbox', { name: 'Private note' })
  const crossed = crossedLine(book, 'private note')
  await openNote(page, book)
  await field.fill('Bob has it.')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
  await openNote(page, book)
  await book.getByRole('button', { name: 'Cross out the private note' }).click()
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  await expect(crossed).toHaveAccessibleName('Crossed out: private note. Bob has it. Write it again, or rub it out.')
  await expectDry(crossed)
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
  await expect(slip(page)).toHaveCount(0)

  // The new note and the old one change their places, and both texts stay.
  await field.fill('Ann has it.')
  await crossed.click()
  await writeAgain(book).click()
  await expect(field).toHaveValue('Bob has it.')
  await expect(crossed).toHaveAccessibleName(/Ann has it\./)
  await expectDry(crossed)
  await expect(field).toBeFocused()
  await rest(page)

  await crossed.click()
  await rubOut(book).click()
  await rest(page)
  // Escape goes to the innermost thing first: the first press, the open line, and the note.
  await page.keyboard.press('Escape')
  await expect(rubOut(book)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(crossed).toHaveAttribute('aria-expanded', 'false')
  await crossed.click()
  await rubOut(book).click()
  await rubAll(book).click()
  await expect(crossed).toHaveCount(0)
  await rest(page)
  await expect(field).toHaveValue('Bob has it.')
  await page.keyboard.press('Escape')
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
  await rest(page)
  expect(await findProblems(page)).toEqual([])
})

test('the newest read of a card with many crossed-out lines is visible without a scroll', { tag: NIGHTLY }, async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 600 })
  await open(page, 0)
  let book = await openBook(page, 'Foundation')
  const isInSight = (line: Locator) =>
    line.evaluate((each) => {
      const [own, all] = [each.getBoundingClientRect(), each.closest('ol')?.getBoundingClientRect()]
      return !!all && own.top >= all.top - 1 && own.bottom <= all.bottom + 1
    })
  const reopen = async () => {
    await page.mouse.click(12, 320)
    await expect(book).toHaveCount(0)
    await rest(page)
    book = await openBook(page, 'Foundation')
  }
  for (const year of ['2021', '2022', '2023', '2024']) {
    await writeLine(book, year, 8, REVIEW)
    await crossOut(book, year)
    if (year !== '2022') continue
    await reopen()
    // Two lines have a place.
    await expect(crossedLine(book)).toHaveCount(2)
    expect(await isInSight(editOf(book, '2016'))).toBe(true)
  }
  // A line stays in sight as long as the book is open.
  await expect(crossedLine(book)).toHaveCount(4)
  await reopen()
  await expect(crossedLine(book)).toHaveCount(0)
  const fold = book.getByRole('button', { name: 'Show 4 crossed-out lines' })
  expect(await isInSight(book.getByRole('button', { name: 'Write a line' }))).toBe(true)
  expect(await isInSight(fold)).toBe(true)
  expect(await isInSight(editOf(book, '2016'))).toBe(true)
  await fold.press('Enter')
  await expect(crossedLine(book)).toHaveCount(4)
  await expect(crossedLine(book, 'read of 2024')).toBeFocused()
  await rest(page)
  for (const line of await crossedLine(book).all()) expect(await row(line)).toBeCloseTo(1, 1)
  await expect.poll(() => datesOf(book)).toEqual(['2024', '2023', '2022', '2021', '2016'])
  // The complete text and its buttons come into sight.
  await crossedLine(book, 'read of 2021').press('Enter')
  await expect.poll(() => isInSight(rubOut(book))).toBe(true)
})

test('the keyboard crosses a line out, writes it again, and rubs it out', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await editOf(book, '2016').press('Enter')
  await book.getByRole('button', { name: 'Cross out' }).press('Enter')
  const line = crossedLine(book, 'read of 2016')
  await expect(line).toBeFocused()
  await expectDry(line)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(writeAgain(book)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(editOf(book, '2016')).toBeFocused()
  await expect(editOf(book, '2016')).toHaveAttribute('aria-disabled', 'false')

  await page.keyboard.press('Enter')
  await book.getByRole('button', { name: 'Cross out' }).press('Enter')
  await expect(line).toBeFocused()
  await expectDry(line)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(rubOut(book)).toBeFocused()
  // A key that stays down is one press.
  await page.keyboard.down('Enter')
  for (let count = 0; count < 5; count++) await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await expect(rubAll(book)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(line).toHaveCount(0)
  await expect(book.getByRole('button', { name: 'Write a line' })).toBeFocused()
})

test('a crossed-out line is faded and still readable, by day and by night', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 9, REVIEW)
  await crossOut(book, 'May 2024')
  await openNote(page, book)
  await book.getByRole('textbox', { name: 'Private note' }).fill('Bob has it since May.')
  await page.keyboard.press('Control+Enter')
  await rest(page)
  await openNote(page, book)
  await book.getByRole('button', { name: 'Cross out the private note' }).click()
  await expectDry(crossedLine(book, 'private note'))
  await rest(page)
  const check = async (light: string) => {
    for (const open of ['', 'read of May 2024', 'private note']) {
      if (open) await crossedLine(book, open).click()
      await rest(page)
      const words = await readWords(page)
      const faded = words.filter(({ isFaded }) => isFaded)
      const name = `${light}, open: ${open || 'none'}`
      expect(faded.length, name).toBeGreaterThan(3)
      for (const { text, contrast } of faded) expect(contrast, `${name}: ${text}`).toBeGreaterThanOrEqual(FADED)
      const buttons = words.filter(({ text }) => /^(Write it again|Rub it out)$/.test(text))
      expect(buttons, name).toHaveLength(open ? 2 : 0)
      for (const { text, contrast } of buttons) expect(contrast, `${name}: ${text}`).toBeGreaterThanOrEqual(4.5)
      expect((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
    }
    await page.keyboard.press('Escape')
  }
  await check('day')
  while ((await page.getByRole('dialog').count()) > 0) {
    await page.keyboard.press('Escape')
    await rest(page)
  }
  await turnLampOff(page)
  await openWithKeys(page)
  await openNote(page, book)
  await check('night')
})

for (const [width, height] of [[1150, 650], [820, 600]] as const) {
  test(`the rubber passes through nothing, also while the stamp is on its pad, at ${String(width)}x${String(height)}`, { tag: NIGHTLY }, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, 0)
    const book = await openWithKeys(page)
    await writeLine(book, 'May 2024', 9, REVIEW)
    await crossOut(book, 'May 2024')
    await openNote(page, book)
    await book.getByRole('textbox', { name: 'Private note' }).fill('Bob has it since May. Ask at the party.')
    await page.keyboard.press('Control+Enter')
    await rest(page)
    await openNote(page, book)
    await book.getByRole('button', { name: 'Cross out the private note' }).click()
    await expectDry(crossedLine(book, 'private note'))
    await rest(page)
    const at = `${String(width)}x${String(height)}`
    await expectSolid(page, `the note folds while the rubber lies on it ${at}`, async () => {
      await crossedLine(book, 'private note').click()
      await rubOut(book).click()
      await rest(page)
      // The note folds only after the rubber is away.
      await page.evaluate(() => {
        const seen: boolean[] = []
        Object.assign(window, { seen })
        const look = () => {
          const state = document.querySelector<HTMLElement>('.note-layer')?.dataset['state']
          if (state === 'moving') seen.push(window.room.engine.rubber.group.visible)
          if (state !== 'in') requestAnimationFrame(look)
        }
        look()
      })
      await book.getByRole('button', { name: /^Fold it back/ }).click()
      await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
      await rest(page)
      const seen = await page.evaluate(() => Reflect.get(window, 'seen') as boolean[])
      expect(seen.length).toBeGreaterThan(0)
      expect(seen.includes(true)).toBe(false)
    })
    await openNote(page, book)
    await expectSolid(page, `the note while the stamp is on its pad ${at}`, async () => {
      await book.getByRole('button', { name: 'Write a line' }).click()
      await rest(page)
      await crossedLine(book, 'private note').click()
      await rubOut(book).click()
      await rest(page)
      await rubAll(book).click()
      await rest(page)
    })
    await page.keyboard.press('Escape')
    await rest(page)
    await expectSolid(page, `the form opens while the rubber waits ${at}`, async () => {
      if ((await book.locator('.entry').count()) > 0) await book.getByRole('button', { name: 'Leave it and drop the changes', exact: true }).click()
      await crossedLine(book, 'read of').click()
      await rubOut(book).click()
      await rest(page)
      // The rubber lies at the place of the pad, so the pad waits until the rubber is away.
      await page.evaluate(() => {
        const seen: boolean[] = []
        Object.assign(window, { seen })
        const look = () => {
          const isPad = document.querySelector('.ink-pad') !== null
          if (isPad) seen.push(window.room.engine.rubber.group.visible)
          if (!isPad || seen.length < 5) requestAnimationFrame(look)
        }
        look()
      })
      await book.getByRole('button', { name: 'Write a line' }).click()
      await expect(page.locator('.ink-pad')).toHaveCount(1)
      await rest(page)
      expect(await page.evaluate(() => (Reflect.get(window, 'seen') as boolean[]).includes(true))).toBe(false)
      await book.getByRole('button', { name: 'Leave it and drop the changes', exact: true }).click()
      await rest(page)
    })
    await expectSolid(page, `the note comes while the rubber waits ${at}`, async () => {
      await crossedLine(book, 'read of').click()
      await rubOut(book).click()
      await rest(page)
      // The note comes out of the pocket only after the rubber is away.
      await page.evaluate(() => {
        const seen: boolean[] = []
        Object.assign(window, { seen })
        const look = () => {
          const state = document.querySelector<HTMLElement>('.note-layer')?.dataset['state']
          if (state === 'moving') seen.push(window.room.engine.rubber.group.visible)
          if (state !== 'out') requestAnimationFrame(look)
        }
        look()
      })
      await page.locator('.note-corner').focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
      const seen = await page.evaluate(() => Reflect.get(window, 'seen') as boolean[])
      expect(seen.length).toBeGreaterThan(0)
      expect(seen.includes(true)).toBe(false)
      await rest(page)
      await page.keyboard.press('Escape')
      await rest(page)
    })
    await expectSolid(page, `the ribbon card comes while the rubber waits ${at}`, async () => {
      await crossedLine(book, 'read of').click()
      await rubOut(book).click()
      await rest(page)
      await book.getByRole('button', { name: /^Status/ }).click()
      await rest(page)
      await page.keyboard.press('Escape')
      await rest(page)
    })
    await expectSolid(page, `the text of the card ${at}`, async () => {
      await crossedLine(book, 'read of').click()
      await rubOut(book).click()
      // The second press comes while the rubber is on its way.
      await rubAll(book).click()
      await rest(page)
    })
    await crossOut(book, '2016')
    await expectSolid(page, `the book closes while the rubber waits ${at}`, async () => {
      await crossedLine(book, 'read of').click()
      await rubOut(book).click()
      await rest(page)
      await page.mouse.click(12, 320)
      await expect(book).toHaveCount(0)
      await rest(page)
    })
    await openWithKeys(page)
    await crossedLine(book, 'read of').click()
    await writeAgain(book).click()
    await expect(editOf(book, '2016')).toHaveAttribute('aria-disabled', 'false')
    await page.mouse.click(12, 320)
    await expect(book).toHaveCount(0)
    await rest(page)
  })
}

test.describe('with calm motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })
  test('a line is crossed out and rubbed out without the way of the rubber', { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    const book = await openBook(page, 'Foundation')
    await crossOut(book, '2016')
    await crossedLine(book).click()
    await rubOut(book).click()
    await expect(rubAll(book)).toBeVisible()
    expect(await page.evaluate(() => window.room.engine.rubber.group.visible)).toBe(false)
    await rubAll(book).click()
    await expect(book.locator('.crossed')).toHaveCount(0)
  })
})
