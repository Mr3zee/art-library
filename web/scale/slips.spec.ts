import { expect, type Page } from '@playwright/test'
import { crossedLine, crossOut, writeAgain } from './card.ts'
import { findPaleWords, turnLampOff } from './contrast.ts'
import { announced, expectStill, failMove, labelOf, NIGHTLY, objectOf, open, openBook, pass, rest, slip, test } from './room.ts'
import { expectSolid } from './watch.ts'
import { findInkOnOtherPapers, LEAST_SIZE, readSizes } from './words.ts'

/** The slip of paper says why the room couldn't save something. It is the only one, and it has no time limit (docs/ways-back.md). */

const word = (page: Page, name: string) => slip(page).getByRole('button', { name, exact: true })
const shelves = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.mirror section:not([data-group])')].map((each) => each.getAttribute('aria-label')?.split(',')[0]))
const failNext = (page: Page) => page.evaluate(() => { window.room.failNextChange() })
const TEN_MINUTES = 600_000
const REASON = /^The library didn.t confirm the change\./

/** Each kind of change whose failure comes on the slip. `prepare` ends before the change that fails. */
const failures: { name: string; prepare?: (page: Page) => Promise<void>; act: (page: Page) => Promise<void>; isSaved: (page: Page) => Promise<boolean> }[] = [
  {
    name: 'the move of a shelf',
    act: async (page) => {
      const [from, to] = [await objectOf(page, await labelOf(page, 'Classics')), await objectOf(page, await labelOf(page, 'Other worlds'))]
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y, { steps: 6 })
      await page.mouse.up()
    },
    isSaved: async (page) => (await shelves(page))[0] === 'Classics',
  },
  {
    name: 'the removal of a shelf',
    prepare: async (page) => {
      await page.locator(`[data-object="${await labelOf(page, 'Ideas')}"]`).press('Enter')
      await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
    },
    act: (page) => page.locator('.targets').getByRole('button', { name: 'Classics' }).press('Enter'),
    isSaved: async (page) => !(await shelves(page)).includes('Ideas'),
  },
  {
    name: 'a ribbon',
    prepare: async (page) => {
      await openBook(page, 'Foundation')
      await page.getByRole('button', { name: /^Status/ }).click()
      await rest(page)
    },
    act: (page) => page.locator('.ribbon-card').getByRole('button', { name: 'Postponed', exact: true }).click(),
    isSaved: async (page) => (await page.getByRole('button', { name: 'Status: Postponed' }).count()) === 1,
  },
  {
    name: 'a line of the card',
    prepare: async (page) => {
      const book = await openBook(page, 'Foundation')
      await book.getByRole('button', { name: 'Write a line' }).click()
      await book.getByRole('textbox', { name: 'Date read' }).fill('May 2024')
    },
    act: (page) => page.getByRole('button', { name: 'Write it down' }).click(),
    isSaved: async (page) => (await page.getByRole('button', { name: 'Change the line of May 2024' }).count()) === 1,
  },
  {
    name: 'a crossed-out line',
    prepare: async (page) => {
      const book = await openBook(page, 'Foundation')
      await crossOut(book, '2016')
      await crossedLine(book).click()
    },
    act: (page) => writeAgain(page.getByRole('dialog', { name: 'Foundation' })).click(),
    isSaved: async (page) => (await page.getByRole('button', { name: 'Change the line of 2016' }).count()) === 1,
  },
  {
    name: 'the private note',
    prepare: async (page) => {
      const book = await openBook(page, 'Foundation')
      await book.getByRole('button', { name: 'Private note', exact: true }).click()
      await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
      await page.getByRole('textbox', { name: 'Private note' }).fill('Bob has it')
    },
    act: (page) => page.getByRole('button', { name: 'Fold it back' }).click(),
    isSaved: async (page) => (await page.getByRole('button', { name: /^Open the private note/ }).count()) === 1,
  },
]

for (const [index, { name, prepare, act, isSaved }] of failures.entries()) {
  test(`the slip about a failed save says why, and "Try again" saves it: ${name}`, index === 0 ? {} : { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    await prepare?.(page)
    await failNext(page)
    await act(page)
    await expect(slip(page).locator('p')).toHaveText(REASON)
    await expect(announced(page)).toHaveText(REASON)
    await rest(page)
    expect(await isSaved(page)).toBe(false)
    // A second failure shows the slip again.
    await failNext(page)
    await word(page, 'Try again').click()
    await rest(page)
    await expect(word(page, 'Try again')).toBeVisible()
    expect(await isSaved(page)).toBe(false)
    await word(page, 'Try again').click()
    await expect(slip(page)).toHaveCount(0)
    await expect.poll(() => isSaved(page)).toBe(true)
  })
}

test.describe('with a clock that skips the wait', () => {
  test.use({ clock: 'counted' })
  test('the slip about a failed save stays without a frame until the reader puts it away', async ({ page }) => {
    await open(page, 0)
    const before = await shelves(page)
    await failMove(page, 'Classics', 'Other worlds')
    await expectStill(page)
    const frames = await page.evaluate(() => window.room.frames)
    await pass(page, TEN_MINUTES)
    await expect(slip(page)).toHaveAttribute('data-still', 'true')
    expect(await page.evaluate(() => window.room.frames)).toBe(frames)
    await word(page, 'Put away').click()
    await expect(slip(page)).toHaveCount(0)
    expect(await shelves(page)).toEqual(before)
    await expectStill(page)
  })
})

test('the slip about a failed save goes away when the same action works without it', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill('May 2024')
  await failNext(page)
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(slip(page)).toBeVisible()
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.getByRole('button', { name: 'Change the line of May 2024' })).toBeEnabled()
  await expect(slip(page)).toHaveCount(0)
})

test('the slip about a failed save works with the keyboard alone', { tag: NIGHTLY }, async ({ page, browserName }) => {
  // Safari's Tab key goes to the fields only, and with Alt to each button.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  await open(page, 0)
  const label = page.locator(`[data-object="${await labelOf(page, 'Classics')}"]`)
  await label.press('Enter')
  await failNext(page)
  await page.getByRole('button', { name: 'Move the shelf one place earlier' }).press('Enter')
  await page.keyboard.press('Escape')
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await expect(slip(page).getByRole('group', { name: 'Slip about a problem' })).toHaveCount(1)
  await expect(async () => {
    await page.keyboard.press(tab)
    await expect(word(page, 'Try again')).toBeFocused({ timeout: 50 })
  }).toPass()
  await page.keyboard.press(tab)
  await expect(word(page, 'Put away')).toBeFocused()
  await page.keyboard.press(`Shift+${tab}`)
  await page.keyboard.press('Enter')
  await expect(slip(page)).toHaveCount(0)
  expect((await shelves(page))[0]).toBe('Classics')
})

test('the slip about a failed save comes and goes through nothing', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await expectSolid(page, 'the slip comes', () => failMove(page, 'Classics', 'Other worlds'))
  await expectSolid(page, 'the slip goes', async () => {
    await word(page, 'Put away').click()
    await expect(slip(page)).toHaveCount(0)
  })
})

for (const [width, height, language] of [[1150, 650, 'English'], [1150, 650, 'test'], [820, 600, 'English'], [820, 600, 'test']] as const) {
  test(`the slip about a failed save is readable by day and at night, language ${language}, ${String(width)}x${String(height)}`, { tag: NIGHTLY }, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const load = async () => {
      await page.goto(language === 'test' ? '/?crate=0&language=test' : '/?crate=0')
      await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
      await page.evaluate(() => document.fonts.ready)
      await rest(page)
    }
    await load()
    for (const time of ['by day', 'at night']) {
      if (time === 'at night') {
        // The lamp isn't in the view of a narrow window. The room remembers the lamp, and a new load shows the start of the shelf again.
        await page.setViewportSize({ width: 1150, height: 650 })
        await rest(page)
        await turnLampOff(page)
        await page.setViewportSize({ width, height })
        await load()
        expect(await page.evaluate(() => window.room.isLampOn)).toBe(false)
      }
      const book = await openBook(page, 'Foundation')
      await book.locator('.page-line-edit').first().click()
      await failNext(page)
      await book.locator('.entry [data-quiet]').last().click()
      await expect(slip(page)).toHaveAttribute('data-still', 'true')
      const words = slip(page).locator('button')
      await expect(words).toHaveText(language === 'test' ? [/^\[.*\]$/, /^\[.*\]$/] : ['Try again', 'Put away'])
      const cut = await slip(page).evaluate((paper) => {
        const area = paper.getBoundingClientRect()
        return [...paper.querySelectorAll('button, p')].flatMap((each) => {
          const { left, right, top, bottom } = each.getBoundingClientRect()
          return left < area.left || right > area.right || top < area.top || bottom > area.bottom || each.scrollWidth > each.clientWidth + 1 ? [each.textContent] : []
        })
      })
      expect(cut, time).toEqual([])
      expect((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05), time).toEqual([])
      expect(await findInkOnOtherPapers(page), time).toEqual([])
      expect(await findPaleWords(page, time)).toEqual([])
      await words.last().click()
      await expect(slip(page)).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog', { name: 'Foundation' })).toHaveCount(0)
      await rest(page)
    }
  })
}
