import { expect, type Locator, type Page } from '@playwright/test'
import { BOOKS, labelOf, open, openBook, press, rest, restTexts, START_LIMIT, test } from './room.ts'
import { goHome, visit } from './visits.ts'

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

/** Each of these font files waits until the returned function runs. */
async function holdFonts(page: Page, files = OTHER_SCRIPTS) {
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route(files, async (route) => {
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

/** The prints (PNG) of the two folded cards on the bookcase: "Front desk" at the bell, and the name of a friend in a visit. */
const foldedCards = (page: Page) => page.evaluate(() => {
  const { bellCard, nameCard } = window.room.engine.materials
  return [bellCard, nameCard].map(({ map }) => (map?.image as HTMLCanvasElement | undefined)?.toDataURL() ?? '')
})

test('the folded cards at the bell and in a visit get the letters of their font when all files come late', async ({ page }) => {
  const release = await holdFonts(page, /\.woff2/)
  const start = async () => {
    await page.goto('/?friends=1', { waitUntil: 'commit' })
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await rest(page)
    await visit(page, 'mila', 'Mila Stern')
    await rest(page)
  }
  await start()
  const early = await foldedCards(page)
  // The files come during the visit, so the card at the bell gets its letters while the reader is away.
  release()
  await expect.poll(async () => (await foldedCards(page))[1] === early[1], 'The name card keeps the letters of the system.').toBe(false)
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  const lateName = (await foldedCards(page))[1]
  await goHome(page)
  await rest(page)
  const lateBell = (await foldedCards(page))[0]
  // The prints are the same as the ones of a reader whose files are there from the start.
  await start()
  const [usualBell, usualName] = await foldedCards(page)
  for (const [name, before, late, usual] of [['bell', early[0], lateBell, usualBell], ['name', early[1], lateName, usualName]] as const) {
    expect(await differ(page, before, usual), `The card "${name}" had the letters of the system first.`).toBeGreaterThan(0.002)
    expect(await differ(page, late, usual), `The card "${name}" has other letters than usual.`).toBeLessThan(0.0002)
  }
})

/**
 * Two letters of each script, one after the other, and then two more at once, as a paste brings them. The fonts have files for some scripts, no letters
 * for other ones, and a file that is there already for the second letter.
 */
const WRITTEN = {
  Latin: ['q', 'z', 'ab'],
  'Latin with marks': ['ő', 'Ł', 'şŻ'],
  Cyrillic: ['Ж', 'щ', 'Юф'],
  Hebrew: ['ס', 'פ', 'רי'],
  Chinese: ['字', '典', '書店'],
  emoji: ['😀', '❤️', '📚✒️'],
}

const FIELDS: { thing: string; open: (page: Page) => Promise<Locator> }[] = [
  {
    thing: 'the name of a shelf',
    open: async (page) => {
      await press(page, await labelOf(page, 'Classics'))
      return page.locator('.label-editor input')
    },
  },
  {
    thing: 'a private note',
    open: async (page) => {
      const book = await openBook(page, 'Neuromancer')
      await book.getByRole('button', { name: 'Private note', exact: true }).click()
      return book.getByRole('textbox', { name: 'Private note' })
    },
  },
  {
    thing: 'a line of the card',
    open: async (page) => {
      const book = await openBook(page, 'Neuromancer')
      await book.getByRole('button', { name: 'Write a line' }).click()
      return book.getByRole('textbox', { name: 'Review' })
    },
  },
]

for (const { thing, open: openField } of FIELDS) {
  test(`the field for ${thing} keeps each letter of each script`, async ({ page }) => {
    await open(page, 0, 0, { wings: 'BOOKS' })
    const field = await openField(page)
    await field.focus()
    await rest(page)
    const kept: Record<string, string[]> = {}
    const expected: Record<string, string[]> = {}
    for (const [script, parts] of Object.entries(WRITTEN)) {
      await field.fill('')
      kept[script] = []
      for (const part of parts) {
        await page.keyboard.insertText(part)
        await page.evaluate(() => document.fonts.ready)
        kept[script].push(await field.inputValue())
      }
      expected[script] = parts.map((_, index) => parts.slice(0, index + 1).join(''))
    }
    expect(kept).toEqual(expected)
  })

  test(`the field for ${thing} keeps a word that an input method composes`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only the test tools of Chromium can compose a word.')
    await open(page, 0, 0, { wings: 'BOOKS' })
    const field = await openField(page)
    await field.fill('')
    await rest(page)
    const session = await page.context().newCDPSession(page)
    const kept: Record<string, string[]> = {}
    const words = { Japanese: ['に', 'にほ', 'にほん', '日本'], Chinese: ['n', 'ni', 'ni h', '你好'] }
    for (const [language, steps] of Object.entries(words)) {
      await field.fill('')
      kept[language] = []
      for (const text of steps.slice(0, -1)) {
        await session.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
        await page.evaluate(() => document.fonts.ready)
        kept[language].push(await field.inputValue())
      }
      // The reader chooses the word, and it takes the place of the composed letters.
      await session.send('Input.insertText', { text: steps.at(-1) ?? '' })
      await page.evaluate(() => document.fonts.ready)
      kept[language].push(await field.inputValue())
    }
    expect(kept).toEqual(words)
  })
}

/** The picture with the names on the tags of the ring, and the size of its pixels. The tags have the material `oldLabel`. */
const oldNames = (page: Page) => page.evaluate(() => {
  const { oldLabels, spareLabel } = window.room.engine.objects as unknown as { oldLabels: { materials: { oldLabel: { map: { image: HTMLCanvasElement } } } }; spareLabel: { density: number } }
  const { image } = oldLabels.materials.oldLabel.map
  return { picture: image.toDataURL(), density: spareLabel.density }
})

test('the old labels in front of the reader get the letters of their font when the file comes late, and they stay sharp', async ({ page }) => {
  const release = await holdFonts(page)
  await open(page, 0, 0, { wings: 'BOOKS' })
  await nameShelf(page, 'Ελληνικά')
  await page.keyboard.press('Enter')
  await expect(page.locator('.label-editor')).toHaveCount(0)
  await expect.poll(() => page.locator('[data-object^="label "]', { hasText: 'Ελληνικά' }).count(), { timeout: START_LIMIT }).toBe(1)
  await rest(page)
  const far = (await oldNames(page)).density
  await press(page, await labelOf(page, 'Ελληνικά'))
  await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
  await page.locator('.targets').getByRole('button').first().press('Enter')
  await expect(page.locator('.label-editor')).toHaveCount(0)
  await rest(page)
  await press(page, 'old-labels')
  await rest(page)
  const before = await oldNames(page)
  expect(before.density).toBeGreaterThan(far)
  release()
  await expect.poll(async () => (await oldNames(page)).picture).not.toBe(before.picture)
  await rest(page)
  const late = await oldNames(page)
  expect(late.density).toBe(before.density)
  // The picture is the same as the one of a reader whose files are there from the start.
  await page.evaluate((density) => { window.room.engine.objects.spareLabel.print(density) }, late.density)
  expect((await oldNames(page)).picture).toBe(late.picture)
})

test('the wheel of the rating stamp gets the letters of its font when the file comes late', async ({ page }) => {
  const wheel = () => page.evaluate(() => (window.room.engine.stamp as unknown as { wheel: { canvas: HTMLCanvasElement } }).wheel.canvas.toDataURL())
  const write = async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Write a line' }).click()
    await rest(page)
    return wheel()
  }
  const release = await holdFonts(page, /\.woff2/)
  await openItem(page, 'books', false)
  const before = await write()
  release()
  await expect.poll(wheel).not.toBe(before)
  await rest(page)
  await page.evaluate(() => document.fonts.ready)
  const late = await wheel()
  await openItem(page, 'books', false)
  expect(await write()).toBe(late)
})

/** The pictures (PNG) of the texts that the 3D scene has now: the print of an item on its board, and the paper that is open. */
const readPictures = (page: Page, itemId: string): Promise<Record<string, string>> => page.evaluate((itemId) => {
  const { atlas, renderer, field, pulled } = window.room.engine
  const book = field.bookOf(itemId)
  const cell = book && atlas.find(book)
  if (!cell) throw new Error('The item has no print on its board.')
  const { target } = atlas as unknown as { target: Parameters<typeof renderer.readRenderTargetPixels>[0] }
  const [left, top, width, height] = cell.rect
  const size = [Math.floor(width * atlas.size.width), Math.floor(height * atlas.size.height)] as const
  const pixels = new Uint8Array(size[0] * size[1] * 4)
  renderer.readRenderTargetPixels(target, Math.round(left * atlas.size.width), Math.round(top * atlas.size.height), ...size, pixels)
  interface Drawn { canvas: HTMLCanvasElement | null }
  interface Hand { text: { ink: Drawn } }
  const { text, hand, can, case: open } = pulled as unknown as Partial<Hand> & { hand?: Hand; can?: { print: Drawn | null }; case?: { picture: Drawn | null; cans: Drawn } }
  const isSeries = !!book.case
  const pictures = { ...(!isSeries && { page: (text ?? hand?.text)?.ink, leader: can?.print }), ...(isSeries && { strip: open?.picture, cans: open?.cans }) }
  const board = Object.assign(document.createElement('canvas'), { width: size[0], height: size[1] })
  board.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels), ...size), 0, 0)
  return {
    board: board.toDataURL(),
    ...Object.fromEntries(Object.entries(pictures).flatMap(([name, drawn]) => (drawn?.canvas ? [[name, drawn.canvas.toDataURL()]] : []))),
  }
}, itemId)

/**
 * The share of the pixels with another ink. A browser can draw the edges of the same letters a little paler at another place of its canvas, and the
 * letters of another font have pixels without any ink there.
 */
const differ = (page: Page, one = '', two = '') => page.evaluate(async (urls) => {
  const [first, second] = await Promise.all(urls.map(async (url) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    const context = canvas.getContext('2d')
    context?.drawImage(image, 0, 0)
    return context?.getImageData(0, 0, image.width, image.height)
  }))
  if (!first || !second || first.width !== second.width || first.height !== second.height) return 1
  let count = 0
  for (let at = 0; at < first.data.length; at += 4) if ([0, 1, 2, 3].some((part) => Math.abs((first.data[at + part] ?? 0) - (second.data[at + part] ?? 0)) > 60)) count++
  return count / (first.width * first.height)
}, [one, two])

/** Opens the room and the first item of this sort. @returns its ID */
async function openItem(page: Page, room: string, isSeries: boolean): Promise<string> {
  // Firefox ends the load of the page only after its fonts.
  await page.goto(`/?room=${room}`, { waitUntil: 'commit' })
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await rest(page)
  await restTexts(page)
  const [itemId, ownerId] = await page.evaluate((isSeries) => {
    const { field } = window.room.engine
    const found = window.room.books.filter(({ mode, area }) => mode === 'shelf' && area === 'bookcase').map(({ itemId }) => field.bookOf(itemId)).find((book) => book && !!book.case === isSeries && (!isSeries || (book.case?.seasons ?? 0) > 1))
    if (!found) throw new Error('The room has no such item.')
    return [found.itemId, found.ownerId]
  }, isSeries)
  await page.locator(`.mirror [data-item="${ownerId}"]`).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.page[data-ready="true"]').first()).toBeVisible({ timeout: START_LIMIT })
  await rest(page)
  await restTexts(page)
  return itemId
}

for (const { room, isSeries, thing, papers } of [
  { room: 'books', isSeries: false, thing: 'book', papers: ['board', 'page'] },
  { room: 'films', isSeries: false, thing: 'film', papers: ['board', 'page', 'leader'] },
  { room: 'films', isSeries: true, thing: 'series', papers: ['board', 'strip', 'cans'] },
]) {
  test(`a ${thing} on its board and in front of the reader gets the letters of its fonts when all files come late`, async ({ page }) => {
    const release = await holdFonts(page, /\.woff2/)
    const itemId = await openItem(page, room, isSeries)
    const before = await readPictures(page, itemId)
    expect(Object.keys(before)).toEqual(papers)
    release()
    // Nothing else happens in the room: the file is the only reason for a new picture.
    for (const paper of papers) await expect.poll(async () => (await readPictures(page, itemId))[paper] === before[paper], `The paper "${paper}" keeps the letters of the system.`).toBe(false)
    // The italic letters of the authors can be the last file. With the narrower letters a card can have no more lines, so its words "More below" fade
    // away, and the page gets its last picture 220 ms after that.
    await page.evaluate(async () => {
      const wait = (time: number) => new Promise<void>((resolve) => { setTimeout(resolve, time) })
      await document.fonts.ready
      await wait(100)
      await Promise.allSettled(document.getAnimations().filter(({ effect }) => Number.isFinite(Number(effect?.getComputedTiming().endTime))).map(({ finished }) => finished))
      await wait(400)
    })
    await rest(page)
    await restTexts(page)
    const late = await readPictures(page, itemId)
    // The pictures are the same as the ones of a reader whose files are there from the start.
    expect(await openItem(page, room, isSeries)).toBe(itemId)
    const usual = await readPictures(page, itemId)
    for (const paper of papers) {
      expect(await differ(page, before[paper], usual[paper]), `The paper "${paper}" had the letters of the system first.`).toBeGreaterThan(0.002)
      expect(await differ(page, late[paper], usual[paper]), `The paper "${paper}" has other letters than usual.`).toBeLessThan(0.0002)
    }
  })
}
