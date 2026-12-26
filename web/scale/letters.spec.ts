import { expect, type Page } from '@playwright/test'
import { BOOKS, labelOf, open, press, rest, START_LIMIT, test } from './room.ts'

/** The files with the letters of other scripts than Latin. */
const OTHER_SCRIPTS = /-(cyrillic|greek|vietnamese)/

/** Writes down the font files that the page asks for. */
function watchFonts(page: Page): string[] {
  const files: string[] = []
  page.on('request', (request) => {
    const name = /([^/]+)\.woff2/.exec(request.url())?.[1]
    if (name) files.push(name)
  })
  return files
}

/** Each font file of another script waits until the returned function runs. */
async function holdFonts(page: Page) {
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route(OTHER_SCRIPTS, async (route) => {
    await held
    await route.continue()
  })
  return () => { release() }
}

/** The picture with the names of all shelves. */
const labels = (page: Page) => page.evaluate(() => {
  const { sheet } = window.room.engine.objects.labels as unknown as { sheet: { texture: { image: HTMLCanvasElement } } }
  return sheet.texture.image.toDataURL()
})

const nameShelf = async (page: Page, name: string) => {
  await press(page, await labelOf(page, 'Classics'))
  await page.locator('.label-editor input').fill(name)
}

test('the fonts for the letters of other scripts load only for a library that has them', async ({ page }) => {
  const files = watchFonts(page)
  await open(page, 0, 0, { wings: 'BOOKS' })
  expect(files.filter((name) => OTHER_SCRIPTS.test(name))).toEqual([])
  expect(files.length).toBeGreaterThan(6)
  // The Greek letters of a new label load for all fonts, because the name can be on another paper later.
  await nameShelf(page, 'Ελληνικά')
  await expect.poll(() => new Set(files.filter((name) => name.includes('-greek-')).map((name) => name.split('-greek-')[0])).size).toBe(6)
  expect(files.filter((name) => name.includes('cyrillic'))).toEqual([])
})

test('the titles of a library come after the fonts for their letters', async ({ page }) => {
  const files = watchFonts(page)
  const release = await holdFonts(page)
  await page.goto(`/?books=${String(BOOKS)}&wings=BOOKS`)
  await expect.poll(() => files.filter((name) => name.includes('-cyrillic-')).length, { timeout: START_LIMIT }).toBeGreaterThanOrEqual(6)
  expect(await page.evaluate(() => 'room' in window && window.room.books.length > 0)).toBe(false)
  await expect(page.locator('#first')).toBeVisible()
  release()
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  expect(await page.evaluate(() => ['Special Elite', 'Josefin Sans Variable', 'Caveat Variable', 'Oswald Variable', 'Playfair Display Variable', 'EB Garamond Variable'].filter((name) => !document.fonts.check(`600 16px "${name}"`, 'Дом')))).toEqual([])
  await rest(page)
})

test('a label gets the letters of its font when the file comes late', async ({ page }) => {
  const release = await holdFonts(page)
  await open(page, 0, 0, { wings: 'BOOKS' })
  await nameShelf(page, 'Ελληνικά')
  await page.keyboard.press('Enter')
  await expect(page.locator('.label-editor')).toHaveCount(0)
  // The name is on its board with the letters of the system, because nobody waits longer for a slow file.
  await expect.poll(() => page.locator('[data-object^="label "]', { hasText: 'Ελληνικά' }).count(), { timeout: START_LIMIT }).toBe(1)
  await rest(page)
  const before = await labels(page)
  release()
  await expect.poll(() => labels(page)).not.toBe(before)
  await rest(page)
  const late = await labels(page)
  // The picture is the same as the one of a reader whose files are there from the start.
  await page.evaluate(() => {
    const { labels } = window.room.engine.objects
    labels.print((labels as unknown as { density: number }).density)
  })
  expect(await labels(page)).toBe(late)
})
