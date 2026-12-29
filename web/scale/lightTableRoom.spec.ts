import { expect, type Page } from '@playwright/test'
import { findPaleWords } from './contrast.ts'
import { expectFreeControls } from './controls.ts'
import { expectDeskInBudget, visitDesk } from './deskVisit.ts'
import { budgetsOf, expectFramesInBudgets } from './frameBudgets.ts'
import { expectInBudget } from './knownExcess.ts'
import { picture } from './ownPicture.ts'
import { installRecorder, record } from './recorder.ts'
import { NIGHTLY, press, rest, restTexts, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'
import { findInkOnOtherPapers, LEAST_SIZE, readSizes } from './words.ts'

/** The light table in the film room: it comes through the lift, the reader moves its window, and it goes home. */

/** A film from a source with its poster. */
const PRINTED = 'Pigeon Ambassador'

const film = (page: Page) => page.locator('.film-page')
const part = (page: Page) => page.getByRole('slider', { name: 'The part that shows' })
const tag = (page: Page) => page.locator('.light-tag')
const word = (page: Page, name: string) => tag(page).getByRole('button', { name, exact: true })
const says = (x: number, y: number, size: number) => `Middle ${String(x)}% from the left, ${String(y)}% from the top, size ${String(size)}%`

async function openRoom(page: Page, options = '') {
  await page.goto(`/?room=films&${options}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
}

async function openFilm(page: Page, title: string) {
  await page.locator('.mirror [data-item]', { hasText: title }).first().focus()
  await page.keyboard.press('Enter')
  await expect(film(page)).toHaveAttribute('data-ready', 'true', { timeout: START_LIMIT })
  await rest(page)
}

async function expectTable(page: Page) {
  await expect(part(page)).toBeFocused({ timeout: START_LIMIT })
  await rest(page)
}

async function expectCard(page: Page) {
  await expect(page.locator('.light-room')).toHaveCount(0, { timeout: START_LIMIT })
  await expect(film(page)).toHaveAttribute('data-ready', 'true', { timeout: START_LIMIT })
  await rest(page)
}

test('the word on the card brings the light table, the hand and the keys move the window, and the lid keeps the part', async ({ page }, info) => {
  const problems: string[] = []
  page.on('pageerror', ({ message }) => { problems.push(message) })
  await openRoom(page)
  await openFilm(page, PRINTED)
  await page.screenshot({ path: info.outputPath('1-card.png') })
  await film(page).getByRole('button', { name: 'Move the picture' }).click()
  await expectTable(page)
  await page.screenshot({ path: info.outputPath('2-table.png') })
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(50, 50, 100))
  for (let step = 0; step < 10; step++) await page.keyboard.press('-')
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(50, 50, 50))
  const box = (await part(page).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - 20, box.y + box.height / 2 - 30, { steps: 6 })
  await page.mouse.up()
  await rest(page)
  await page.screenshot({ path: info.outputPath('3-moved.png') })
  const place = (await part(page).getAttribute('aria-valuetext')) ?? ''
  expect(place).not.toBe(says(50, 50, 50))
  await word(page, 'Keep it').click()
  await expectCard(page)
  await expect(film(page).getByRole('button', { name: 'Move the picture' })).toBeFocused()
  await page.screenshot({ path: info.outputPath('4-kept.png') })
  // The poster on the lid brings the table too, and Escape leaves the part as it was.
  const lid = (await page.locator('.film-poster').boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  await page.mouse.click(lid.x + lid.width / 2, lid.y + lid.height / 2)
  await expectTable(page)
  await expect(part(page)).toHaveAttribute('aria-valuetext', place)
  await page.keyboard.press('Home')
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(50, 50, 100))
  await page.keyboard.press('Escape')
  await expectCard(page)
  await page.keyboard.press('Escape')
  await expect(film(page)).toHaveCount(0, { timeout: START_LIMIT })
  await rest(page)
  await page.screenshot({ path: info.outputPath('5-board.png') })
  expect(problems).toEqual([])
})

test('a film gets its first picture, another picture slides onto the glass, and a file that is no picture leaves the old one there', async ({ page }, info) => {
  await openRoom(page)
  // Only the reader's own film can get a picture.
  await press(page, 'drawer-7')
  const card = page.locator('.catalog-card:not([inert])')
  await card.getByRole('textbox', { name: 'Title', exact: true }).fill('Plain Paper')
  await card.getByRole('button', { name: 'Write it down' }).click()
  await card.getByRole('button', { name: 'On the wishlist wheel' }).click()
  await expect(page.locator('.mirror [data-item]', { hasText: 'Plain Paper' })).toHaveCount(1)
  await rest(page)
  await openFilm(page, 'Plain Paper')
  await film(page).getByRole('button', { name: 'Add a picture' }).click()
  await expect(word(page, 'Add a picture')).toBeFocused({ timeout: START_LIMIT })
  await rest(page)
  await page.screenshot({ path: info.outputPath('0-empty.png') })
  const file = tag(page).locator('input[type=file]')
  await file.setInputFiles({ name: 'first.png', mimeType: 'image/png', buffer: picture(300, 700) })
  await expect(part(page)).toBeVisible()
  await rest(page)
  await file.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from('no picture') })
  await expect(tag(page).getByRole('status')).toHaveText("The file is damaged or isn't a picture. Choose another one.")
  await rest(page)
  await page.screenshot({ path: info.outputPath('1-wrong.png') })
  await file.setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: picture(640, 480) })
  await expect(tag(page).getByRole('status')).toHaveText('')
  await rest(page)
  await page.screenshot({ path: info.outputPath('2-another.png') })
  await word(page, 'Keep it').click()
  await expectCard(page)
  await page.screenshot({ path: info.outputPath('3-card.png') })
  await page.keyboard.press('Escape')
  await expect(film(page)).toHaveCount(0, { timeout: START_LIMIT })
  await rest(page)
  await page.screenshot({ path: info.outputPath('4-board.png') })
})

test('the case keeps one can beside the light table, and its front has a part of its own', async ({ page }, info) => {
  await openRoom(page)
  await openSeriesCard(page)
  await page.screenshot({ path: info.outputPath('1-card.png') })
  await page.locator('.series-card-page').getByRole('button', { name: 'Move the picture' }).click()
  await expectTable(page)
  await page.screenshot({ path: info.outputPath('2-poster.png') })
  await word(page, 'Front').click()
  await expect(word(page, 'Front')).toHaveAttribute('aria-pressed', 'true')
  await part(page).focus()
  await page.keyboard.press('Shift+ArrowDown')
  await rest(page)
  await page.screenshot({ path: info.outputPath('3-front.png') })
  await word(page, 'Keep it').click()
  await expect(page.locator('.light-room')).toHaveCount(0, { timeout: START_LIMIT })
  await rest(page)
  await page.screenshot({ path: info.outputPath('4-kept.png') })
})

/** A real poster has far more pixels than the pictures of the demo. */
const useLargePosters = (page: Page) => page.addInitScript(() => {
  const poster = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1500"><rect width="1000" height="1500" fill="#8a3b62"/><circle cx="600" cy="600" r="300" fill="#ffe2a0"/></svg>')}`
  const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
  if (!source) throw new Error('An image has no address.')
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...source, set(value: string) { source.set?.call(this, value.startsWith('data:image/svg+xml') ? poster : value) } })
})

/** Opens the nearest film with a poster, or the nearest series with a poster and at least so many seasons. */
async function openLarge(page: Page, seasons: number) {
  const itemId = await page.evaluate((seasons) => {
    const { field, room, travels } = window.room.engine
    const now = Math.round(travels.bookcase.position / room.row)
    const [first] = field.places
      .filter(({ area, book }) => area === 'bookcase' && book.mediumCoverUrl && (seasons === 0 ? !book.case : (book.case?.seasons ?? 0) >= seasons))
      .sort((a, b) => Math.abs(a.board - now) - Math.abs(b.board - now))
    if (!first) throw new Error(`There is no poster with ${String(seasons)} seasons.`)
    travels.bookcase.stepBy(first.board - now)
    return first.book.ownerId
  }, seasons)
  await rest(page)
  await page.locator(`.mirror [data-item="${itemId}"]`).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator(seasons === 0 ? '.film-page' : '.series-page')).toHaveAttribute('data-ready', 'true', { timeout: START_LIMIT })
  await rest(page)
}

const callTable = async (page: Page) => {
  await page.getByRole('button', { name: 'Move the picture' }).click()
  await expectTable(page)
}
const expectNoTable = async (page: Page) => {
  await expect(page.locator('.light-room')).toHaveCount(0, { timeout: START_LIMIT })
  await rest(page)
}
/** All motions with the table: `seasons` is 0 for a film. */
const motionsOf = (seasons: number): { name: string; run: (page: Page) => Promise<void> }[] => [
  { name: 'the item opens', run: (page) => openLarge(page, seasons) },
  ...(seasons === 0 ? [] : [{ name: 'the card of the series comes', run: async (page: Page) => {
    await page.locator('.series-page .strip-head').click()
    await expect(page.locator('.series-card-page')).toHaveAttribute('data-ready', 'true', { timeout: START_LIMIT })
    await rest(page)
  } }]),
  { name: 'the table comes', run: callTable },
  { name: 'the window moves', run: async (page) => {
    for (let step = 0; step < 8; step++) await page.keyboard.press('-')
    for (let step = 0; step < 3; step++) await page.keyboard.press('Shift+ArrowUp')
    await rest(page)
  } },
  ...(seasons === 0 ? [] : [{ name: 'the window goes to the part of the front', run: async (page: Page) => {
    await word(page, 'Front').click()
    await rest(page)
  } }]),
  { name: 'the table goes home', run: async (page) => {
    await word(page, 'Keep it').click()
    await expectNoTable(page)
  } },
  { name: 'the item goes back', run: async (page) => {
    for (let step = 0; step < (seasons === 0 ? 1 : 2); step++) {
      await page.keyboard.press('Escape')
      await rest(page)
    }
    await expect.poll(() => page.evaluate(() => window.room.engine.pulled.awayId), 'The item never goes back.').toBe(null)
    await rest(page)
  } },
]

const ITEMS = [['a film', 0], ['a series', 5], ['a series in two cases', 30]] as const
for (const [name, seasons] of ITEMS) {
  test(`nothing goes through another thing while the light table comes to ${name} and goes home`, { tag: NIGHTLY }, async ({ page }) => {
    await useLargePosters(page)
    await openRoom(page, 'books=2000')
    for (const { name, run } of motionsOf(seasons)) await expectSolid(page, name, () => run(page))
  })

  test(`the light table keeps the budgets of its room in each motion, for ${name}`, { tag: NIGHTLY }, async ({ page }) => {
    await useLargePosters(page)
    await openRoom(page, 'books=2000')
    await installRecorder(page)
    const budgets = await budgetsOf(page)
    expectDeskInBudget(await visitDesk(page), budgets.textures)
    const texturesAfter = new Map<string, number>()
    for (const { name, run } of motionsOf(seasons)) {
      const { frames } = await record(page, () => run(page), rest)
      const { textures } = await page.evaluate(() => window.room.stats)
      expectFramesInBudgets(name, frames, budgets)
      texturesAfter.set(name, textures)
    }
    if (process.env['BUDGET_LOG']) console.log('textures after each motion', Object.fromEntries(texturesAfter))
    expectInBudget('texturesOpen', texturesAfter, budgets.texturesOpen)
  })
}

test('the reader leaves at each point of the way of the light table, and the room comes to rest', async ({ page }) => {
  await openRoom(page)
  for (const wait of [0, 300, 900, 1800, 3000]) {
    await openFilm(page, PRINTED)
    await film(page).getByRole('button', { name: 'Move the picture' }).click()
    await page.waitForTimeout(wait)
    // A press beside the open thing sends the table home, and then Escape shuts the can.
    await expect.poll(async () => {
      await page.keyboard.press('Escape')
      return page.evaluate(() => window.room.engine.pulled.awayId)
    }, { message: `after ${String(wait)} ms`, timeout: START_LIMIT }).toBe(null)
    await rest(page)
    await expect(page.locator('.light-room')).toHaveCount(0)
    expect(await page.evaluate(() => {
      const { extras, objects: { lift, lamp } } = window.room.engine
      return [extras.has('light-table'), lift.run.load, lift.run.isShut, lamp.isSteady]
    }), `after ${String(wait)} ms`).toEqual([false, null, true, true])
  }
})

test('with reduced motion, the light table is at its place at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openRoom(page)
  await openFilm(page, PRINTED)
  await callTable(page)
  await page.keyboard.press('Shift+-')
  await word(page, 'Keep it').click()
  await expectCard(page)
})

for (const language of ['en', 'test']) for (const [width, height] of [[1150, 650], [390, 844]] as const) {
  test(`all words of the light table are readable by day and at night, language ${language}, width ${String(width)}`, { tag: NIGHTLY }, async ({ page }, info) => {
    await page.setViewportSize({ width, height })
    await openRoom(page, language === 'test' ? 'language=test' : '')
    const check = async (name: string) => {
      await rest(page)
      await page.screenshot({ path: info.outputPath(`${name}.png`) })
      if (width > 820) expect.soft((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
      expect.soft(await findInkOnOtherPapers(page), name).toEqual([])
      // The words of the card are still on the page, and the card is in the can.
      const own = await tag(page).locator('button:enabled, p').allTextContents()
      expect.soft((await findPaleWords(page, name)).filter((pale) => own.some((text) => text && pale.includes(`"${text.slice(0, 30)}"`)))).toEqual([])
      const over = await tag(page).evaluate((paper) => {
        const all = paper.getBoundingClientRect()
        return [...paper.querySelectorAll('button, p')].filter((each) => {
          const box = each.getBoundingClientRect()
          return box.width > 0 && (box.left < all.left - 1 || box.right > all.right + 1 || box.top < all.top - 1 || box.bottom > all.bottom + 1)
        }).map(({ textContent }) => textContent)
      })
      expect.soft(over, `${name}: a word leaves the tag`).toEqual([])
    }
    for (const time of ['day', 'night'] as const) {
      if (time === 'night') {
        // On a phone, the lamp is out of the window now, so the keyboard goes there.
        await page.locator('[data-object="lamp"]').focus()
        await page.keyboard.press('Enter')
        await expect.poll(() => page.evaluate(() => window.room.isLampOn)).toBe(false)
        await rest(page)
      }
      await openSeriesCard(page)
      await page.locator('.light-word').click()
      await expect(page.locator('.light-window')).toBeFocused({ timeout: START_LIMIT })
      await check(`${time}, series`)
      const file = tag(page).locator('input[type=file]')
      if (await file.count() > 0) {
        await file.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from('no picture') })
        await expect(tag(page).getByRole('status')).not.toHaveText('')
        await check(`${time}, news`)
      }
      await page.keyboard.press('Escape')
      await expectNoTable(page)
      await page.keyboard.press('Escape')
      await rest(page)
      await page.keyboard.press('Escape')
      await expect.poll(() => page.evaluate(() => window.room.engine.pulled.awayId)).toBe(null)
      await rest(page)
    }
  })
}

const openSeriesCard = async (page: Page) => {
  await page.locator('.mirror [data-item]').filter({ hasText: 'The Turnip Commission' }).first().focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.series-page')).toHaveAttribute('data-ready', 'true', { timeout: START_LIMIT })
  await rest(page)
  await page.locator('.series-page .strip-head').click()
  await expect(page.locator('.series-card-page')).toHaveAttribute('data-ready', 'true', { timeout: START_LIMIT })
  await rest(page)
}

test('the light table and its words follow a new size of the window, and no control lies under another thing', async ({ page }, info) => {
  await openRoom(page)
  await openSeriesCard(page)
  await callTable(page)
  for (const [width, height] of [[1280, 800], [390, 844], [844, 390]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    await page.screenshot({ path: info.outputPath(`${String(width)}x${String(height)}.png`) })
    await expectFreeControls(page, 'the light table', 'Keep it', 'Front')
    const { place, paper } = await page.evaluate(() => {
      const { left, top, width } = window.room.engine.pulled.host?.planTable().tag ?? { left: 0, top: 0, width: 0 }
      const box = document.querySelector('.light-tag')?.getBoundingClientRect()
      return { place: [left, top, width], paper: [box?.left ?? 0, box?.top ?? 0, box?.width ?? 0] }
    })
    for (const [index, value] of place.entries()) expect(paper[index] ?? 0, `${String(width)}x${String(height)}`).toBeCloseTo(value, 0)
  }
  await word(page, 'Change nothing').click()
  await expectNoTable(page)
})
