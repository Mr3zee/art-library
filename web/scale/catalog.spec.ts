import { crc32, deflateSync } from 'node:zlib'
import { expect, type Page } from '@playwright/test'
import { findPaleWords, turnLampOff } from './contrast.ts'
import { announced, BOOKS, expectStill, findProblems, item, NIGHTLY, open, press, rest, slip, test, WINDOWS } from './room.ts'

const MATILDA = '9780142410370'
const DRACULA = '9780141439846'
const ULYSSES = '9780141182803'
const DUNE = '9780441172719'
const UNKNOWN = '9780306406157'

const card = (page: Page) => page.locator('.catalog-card')
const word = (page: Page, name: string) => card(page).getByRole('button', { name })
const line = (page: Page) => card(page).getByLabel('ISBN, title, or author')

/** An ISBN of a book that only the lookup of a large library finds. */
function isbnOf(number: number) {
  const digits = `9798${String(number).padStart(8, '0')}`
  const sum = Array.from(digits).reduce((all, digit, index) => all + Number(digit) * (index % 2 === 0 ? 1 : 3), 0)
  return `${digits}${String((10 - (sum % 10)) % 10)}`
}

async function openDrawer(page: Page, drawer = 2) {
  await press(page, `drawer-${String(drawer)}`)
  await expect(card(page)).toHaveAttribute('data-still', 'true')
}

/** Writes down where each new book is in the first frame in which the room has it, and how many of them fly together. */
async function watchNewBooks(page: Page) {
  await page.evaluate(() => {
    const known = new Set(window.room.boards.keys())
    const seen = new Map<string, { mode: string; x: number; y: number }>()
    const watch = { seen, flying: 0, frames: [] as number[] }
    Object.assign(window, { watch })
    let last = performance.now()
    const look = () => {
      const now = performance.now()
      watch.frames.push(now - last)
      last = now
      const fresh = window.room.books.filter(({ itemId }) => !known.has(itemId))
      for (const { itemId, mode, x, y } of fresh) if (!seen.has(itemId)) seen.set(itemId, { mode, x, y })
      watch.flying = Math.max(watch.flying, fresh.filter(({ mode }) => mode === 'flight').length)
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  return () =>
    page.evaluate(() => {
      const { seen, flying, frames } = (window as unknown as { watch: { seen: Map<string, { mode: string; x: number; y: number }>; flying: number; frames: number[] } }).watch
      const { top } = window.room.engine.objects.drawers.spaceOf(0)
      const sorted = [...frames].sort((a, b) => a - b)
      return { count: seen.size, popped: [...seen.values()].filter(({ mode, y }) => mode !== 'flight' || y > top).length, flying, slow: sorted[Math.floor(sorted.length * 0.95)] ?? 0 }
    })
}

test('an ISBN brings its book without Enter, and the book comes out of the drawer', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await expect(line(page)).toBeFocused()
  await page.keyboard.type(MATILDA)
  await expect(card(page).getByRole('heading', { name: 'Matilda' })).toBeVisible()
  // One more Enter after the number puts the book nowhere.
  await page.keyboard.press('Enter')
  await expect(word(page, 'Put it on the cart')).toBeVisible()
  const result = await watchNewBooks(page)
  await word(page, 'Put it on the cart').click()
  await expect(slip(page)).toContainText('Matilda is on the wishlist cart.')
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  expect(await result()).toMatchObject({ count: 1, popped: 0 })
  await expect(item(page, 'Matilda')).toBeFocused()
  expect(await findProblems(page)).toEqual([])
  await expect(page.locator('[data-object="drawer-2"]')).toHaveAttribute('aria-expanded', 'false')
  await expectStill(page)
})

test('the slip puts a new book back into the drawer', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type(MATILDA)
  await word(page, 'Put it on the cart').click()
  await expect(item(page, 'Matilda')).toBeAttached()
  await rest(page)
  await slip(page).getByRole('button', { name: 'Take it back' }).click()
  await expect(item(page, 'Matilda')).toHaveCount(0)
  await expect(announced(page)).toHaveText('The book is back in the drawer.')
  expect(await page.evaluate(() => window.room.books.find(({ title }) => title === 'Matilda')?.mode)).toBe('flight')
  await rest(page)
  expect(await page.evaluate(() => window.room.books.some(({ title }) => title === 'Matilda'))).toBe(false)
  await expect(slip(page)).toHaveCount(0)
})

test('the slip of a new book goes away after 8 seconds', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type(MATILDA)
  await word(page, 'Put it on the cart').click()
  await expect(slip(page)).toBeVisible()
  await page.waitForTimeout(6500)
  await expect(slip(page)).toBeVisible()
  await expect(slip(page)).toHaveCount(0, { timeout: 4000 })
  await expect(item(page, 'Matilda')).toBeAttached()
})

test('the card says when there is no book and when the catalogs do not answer', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type('978014241037')
  await expect(card(page).locator('.catalog-note')).toHaveAttribute('data-problem', 'false')
  await line(page).fill(UNKNOWN)
  await expect(card(page)).toContainText('No book with this ISBN was found.')
  await expect(word(page, 'Write the card by hand')).toBeVisible()
  await page.evaluate(() => {
    window.room.failNextLookup()
  })
  await line(page).fill(MATILDA)
  await expect(card(page)).toContainText("The book catalogs don't answer now.")
  await word(page, 'Look again').click()
  await expect(card(page).getByRole('heading', { name: 'Matilda' })).toBeVisible()
})

test('a search gives cards, and the keyboard alone puts a book on a shelf', async ({ page }) => {
  await open(page, 0)
  await page.locator('[data-object="drawer-1"]').focus()
  await page.keyboard.press('Enter')
  await expect(line(page)).toBeFocused()
  await page.keyboard.type('the')
  const results = page.getByRole('list', { name: 'Found books' })
  await expect(results.getByRole('button')).toHaveCount(4)
  const first = await results.innerText()
  await page.getByRole('button', { name: 'More cards' }).click()
  await expect(results).not.toHaveText(first)
  await line(page).fill('Stoker')
  await expect(results.getByRole('button')).toHaveCount(1)
  await results.getByRole('button').focus()
  await page.keyboard.press('Enter')
  await expect(card(page).getByRole('heading', { name: 'Dracula' })).toBeVisible()
  await word(page, 'Put it on a shelf').focus()
  await page.keyboard.press('Enter')
  await expect(card(page).getByRole('button', { name: 'Other worlds' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(slip(page)).toContainText('Dracula is on the shelf Other worlds.')
  await rest(page)
  await expect(item(page, 'Dracula')).toBeFocused()
  expect(await findProblems(page)).toEqual([])
})

test('Escape puts the card away, and the drawer keeps what is on it', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type('A lost book')
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
  await expect(page.locator('[data-object="drawer-2"]')).toBeFocused()
  await openDrawer(page)
  await expect(line(page)).toHaveValue('A lost book')
  // A press on the same drawer closes it too.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-object="drawer-2"]')?.click()
  })
  await expect(card(page)).toHaveCount(0)
})

test('a click on the room beside the card closes the drawer, and a click on a paper does not', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type('A lost book')
  await card(page).getByRole('heading', { name: 'New book' }).click()
  await expect(card(page)).toHaveCount(1)
  // The wall above the bookcase.
  await page.mouse.click(300, 20)
  await expect(card(page)).toHaveCount(0)
  await expect(page.locator('[data-object="drawer-2"]')).toHaveAttribute('aria-expanded', 'false')
  await openDrawer(page)
  await expect(line(page)).toHaveValue('A lost book')
})

test('a book by hand has its own cover, and the card explains a wrong file', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await word(page, 'Write it by hand').click()
  await expect(card(page).getByLabel('Title', { exact: true })).toBeFocused()
  await word(page, 'Write it down').click()
  await expect(card(page).locator('.catalog-note')).toHaveAttribute('data-problem', 'true')
  await card(page).getByLabel('Title', { exact: true }).fill('The Winter Garden')
  await card(page).getByLabel('Authors').fill('Anna Berg, Li Wu')
  await expect(card(page)).toContainText('= Anna Berg and Li Wu')
  const file = card(page).locator('input[type=file]')
  await file.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no picture') })
  await expect(card(page)).toContainText("The file isn't a picture that works here.")
  await file.setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(2 * 1024 * 1024 + 1) })
  await expect(card(page)).toContainText('The picture is larger than 2 MiB.')
  await file.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: PICTURE })
  await expect(card(page).getByRole('img', { name: 'The cover on the card' })).toBeVisible()
  await word(page, 'Write it down').click()
  await expect(card(page).getByRole('heading', { name: 'The Winter Garden' })).toBeVisible()
  await expect(card(page).locator('.catalog-cover img')).toHaveAttribute('data-loaded', 'true')
  await word(page, 'Put it on a shelf').click()
  await card(page).getByRole('button', { name: 'Ideas' }).click()
  await expect(item(page, 'The Winter Garden')).toContainText('Anna Berg')
  await rest(page)
  await expect.poll(() => page.evaluate(() => window.room.books.find(({ title }) => title === 'The Winter Garden')?.hasCover)).toBe(true)
})

test('the card shows where the library has the book', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type(DUNE)
  await expect(card(page)).toContainText('This book is on the shelf Other worlds.')
  await expect(word(page, 'Put it on the cart')).toHaveCount(0)
  await word(page, 'Show it to me').click()
  await expect(card(page)).toHaveCount(0)
  await expect(item(page, 'Dune')).toBeFocused()
})

test('the card comes back when the library does not save the book', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type(MATILDA)
  await expect(word(page, 'Put it on the cart')).toBeVisible()
  await page.evaluate(() => {
    window.room.failNextChange()
  })
  await word(page, 'Put it on the cart').click()
  await expect(card(page).locator('.catalog-note[data-problem="true"]')).toBeVisible()
  await expect(card(page)).toHaveAttribute('data-still', 'true')
  await word(page, 'Put it on the cart').click()
  await expect(item(page, 'Matilda')).toBeAttached()
  await expect(card(page)).toHaveCount(0)
})

test('a list brings its books, and the lines without a book wait for a correction', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await word(page, 'Bring a list').click()
  const lines = card(page).getByRole('textbox')
  await expect(lines).toBeFocused()
  await lines.fill([MATILDA, UNKNOWN, ULYSSES, 'a title', DUNE].join('\n'))
  await expect(card(page)).toContainText('5 lines.')
  const result = await watchNewBooks(page)
  await word(page, 'Put them on the cart').click()
  await expect(card(page)).toContainText('of 5 books are in')
  await expect(page.locator('.catalog-pile')).toBeAttached()
  await expect(card(page)).toContainText('2 books are in. 1 book is here already.')
  const failed = card(page).getByRole('list', { name: 'Lines without a book' }).getByRole('textbox')
  await expect(failed).toHaveCount(2)
  await rest(page)
  expect(await result()).toMatchObject({ count: 2, popped: 0 })
  await failed.nth(0).fill(DRACULA)
  await failed.nth(1).fill('')
  await word(page, 'Look again').click()
  await expect(card(page)).toContainText('1 book is in.')
  await expect(failed).toHaveCount(0)
  await expect(item(page, 'Dracula')).toBeAttached()
  await word(page, 'Take another one').click()
  await expect(line(page)).toBeFocused()
  await word(page, 'Put away').click()
  await expectStill(page)
})

test('a list goes on without its card, and the user can stop it', async ({ page }) => {
  await open(page, 300)
  await openDrawer(page)
  await word(page, 'Bring a list').click()
  await card(page).getByRole('textbox').fill(Array.from({ length: 60 }, (_, index) => isbnOf(index)).join('\n'))
  await word(page, 'Put them on the cart').click()
  await expect(card(page)).toContainText('of 60 books are in')
  await word(page, 'Put away').click()
  await expect(card(page)).toHaveCount(0)
  const count = () => page.evaluate(() => window.room.boards.size)
  const before = await count()
  await expect.poll(count).toBeGreaterThan(before + 3)
  await openDrawer(page)
  await word(page, 'Stop here').click()
  await expect(word(page, 'Go on')).toBeVisible()
  await rest(page)
  const stopped = await count()
  await page.waitForTimeout(2500)
  expect(await count()).toBe(stopped)
  await word(page, 'Go on').click()
  await expect(card(page)).toContainText('60 books are in.', { timeout: 60_000 })
})

test('200 books at once stay smooth in a large library, and none of them pops in', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  await openDrawer(page)
  await word(page, 'Bring a list').click()
  await card(page).getByRole('textbox').fill(Array.from({ length: 200 }, (_, index) => isbnOf(index)).join('\n'))
  await word(page, 'Put them on a shelf').click()
  const result = await watchNewBooks(page)
  await card(page).getByRole('button', { name: 'Shelf 3', exact: true }).click()
  await expect(card(page)).toContainText('200 books are in.', { timeout: 120_000 })
  await rest(page)
  const { count, popped, flying, slow } = await result()
  expect(count).toBe(200)
  expect(popped).toBe(0)
  expect(flying).toBeLessThan(60)
  expect(slow).toBeLessThan(50)
  expect(await page.evaluate(() => window.room.boards.size)).toBe(BOOKS + BOOKS * 3 / 40 + 200)
  expect(await findProblems(page)).toEqual([])
  await expectStill(page)
})

test('the shelves go to the place of a new book, but a list does not pull them away from the user', async ({ page }) => {
  await open(page)
  await openDrawer(page)
  await page.keyboard.type(isbnOf(3))
  await word(page, 'Put it on a shelf').click()
  await card(page).getByRole('button', { name: 'Shelf 12', exact: true }).click()
  await expect(slip(page)).toContainText('is on the shelf Shelf 12.')
  await rest(page)
  /** The stop of the travel. The shelves themselves settle for a while. */
  const scroll = () => page.evaluate(() => window.room.engine.travels.bookcase.target)
  expect(await scroll()).toBeGreaterThan(0)
  expect(await findProblems(page)).toEqual([])
  await openDrawer(page)
  await word(page, 'Bring a list').click()
  await card(page).getByRole('textbox').fill(Array.from({ length: 40 }, (_, index) => isbnOf(index + 10)).join('\n'))
  await word(page, 'Put them on a shelf').click()
  await card(page).getByRole('button', { name: 'Shelf 20', exact: true }).click()
  await expect(card(page)).toContainText(/[1-9]\d* of 40 books are in/)
  await page.keyboard.press('PageUp')
  await page.waitForTimeout(1200)
  const place = await scroll()
  await page.waitForTimeout(3000)
  expect(await scroll()).toBe(place)
})

test('the card stays in the window, and a resize makes no pictures', async ({ page }) => {
  await open(page)
  // The first drawer is at the side of the window.
  await openDrawer(page, 0)
  await page.keyboard.type('the')
  await expect(page.locator('.catalog-results li')).toHaveCount(4)
  await expectStill(page)
  const pictures = () => page.evaluate(() => window.room.stats.textures)
  const before = await pictures()
  for (const [width, height] of [...WINDOWS, [820, 600]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const outside = await page.evaluate(() =>
      window.room.papers.flatMap(({ name, sheet, text }) => {
        const isInside = sheet.left >= -1 && sheet.top >= -1 && sheet.right <= window.innerWidth + 1 && sheet.bottom <= window.innerHeight + 1
        // The words are on their paper.
        const isTogether = name.includes('results') || (Math.abs(sheet.left - text.left) < 3 && Math.abs(sheet.top - text.top) < 3)
        return isInside && isTogether ? [] : [name]
      }),
    )
    expect(outside, `${String(width)} x ${String(height)}`).toEqual([])
    const sizes = await card(page).locator('.catalog-text').evaluate((text) => [text.scrollHeight - text.clientHeight, text.scrollWidth - text.clientWidth])
    expect(sizes).toEqual([0, 0])
  }
  expect(await pictures()).toBe(before)
  await expectStill(page)
})

test('the words on the card are easy to read, also at night', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const problems: string[] = []
  for (const light of ['day', 'night']) {
    if (light === 'night') await turnLampOff(page)
    await openDrawer(page)
    await line(page).fill('dahl')
    await expect(page.locator('.catalog-results li')).toHaveCount(2)
    await rest(page)
    problems.push(...(await findPaleWords(page, `${light}, search`)))
    await line(page).fill('')
    await word(page, 'Write it by hand').click()
    await word(page, 'Write it down').click()
    await rest(page)
    problems.push(...(await findPaleWords(page, `${light}, by hand`)))
    await word(page, 'Leave it').click()
    await word(page, 'Bring a list').click()
    await card(page).getByRole('textbox').fill(UNKNOWN)
    await word(page, 'Put them on the cart').click()
    await expect(word(page, 'Look again')).toBeVisible()
    await rest(page)
    problems.push(...(await findPaleWords(page, `${light}, list`)))
    await word(page, 'Let it go').click()
    await word(page, 'Put away').click()
    await rest(page)
  }
  expect(problems).toEqual([])
})

/** A blue picture. The room ignores a cover with only a few pixels, because some sources send one when they have none. */
const PICTURE = (() => {
  const [width, height] = [40, 60]
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    check.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, check])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const rows = Buffer.concat(Array.from({ length: height }, () => Buffer.concat([Buffer.alloc(1), Buffer.alloc(width * 3, Buffer.from([40, 80, 160]))])))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
})()
