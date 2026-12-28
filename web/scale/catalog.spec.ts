import { crc32, deflateSync } from 'node:zlib'
import { expect, type Page } from '@playwright/test'
import { Box3, BufferGeometry, Float32BufferAttribute, Mesh, Raycaster, Vector3, type InstancedMesh } from 'three'
import { LIST_FRAMES, within } from '../scripts/limits.ts'
import design from '../src/design/warm-study.design.json' with { type: 'json' }
import { findPaleWords, turnLampOff } from './contrast.ts'
import { expectFaster } from './measure.ts'
import { ALONE, announced, BOOKS, expectOnShelf, expectStill, findProblems, isbnOf, item, NIGHTLY, open, openBook, openWithoutScene, press, rest, START_LIMIT, test, WINDOWS } from './room.ts'

const MATILDA = '9780142410370'
const DRACULA = '9780141439846'
const ULYSSES = '9780141182803'
const DUNE = '9780441172719'
const UNKNOWN = '9780306406157'

const card = (page: Page) => page.locator('.catalog-card:not([inert])')
const cards = (page: Page) => page.locator('.catalog-card')
/** The guide behind the card. */
const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Kinds of cards' }).getByRole('button', { name })
const CART = 'On the wishlist wheel'
const SHELF = 'On a shelf, unread'
const SHELF_OF_LIST = 'On a shelf, as unread books'
const word = (page: Page, name: string) => card(page).getByRole('button', { name })
const line = (page: Page) => card(page).getByLabel('ISBN, title, or author')

async function openDrawer(page: Page, drawer = 2) {
  await press(page, `drawer-${String(drawer)}`)
  await expect(card(page)).toHaveAttribute('data-still', 'true')
}

/** Puts the card away with the drawer itself. */
async function closeDrawer(page: Page, drawer = 2) {
  await press(page, `drawer-${String(drawer)}`)
  await expect(cards(page)).toHaveCount(0)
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
      const { drawers, lift } = window.room.engine.objects
      const top = Math.max(drawers.spaceOf(0).top, lift?.place.counter.top ?? 0)
      const sorted = [...frames].sort((a, b) => a - b)
      return { count: seen.size, popped: [...seen.values()].filter(({ mode, y }) => mode !== 'flight' || y > top).length, flying, slow: sorted[Math.floor(sorted.length * 0.95)] ?? 0 }
    })
}

test('the new book comes also when the server answers after the card is away', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type(MATILDA)
  await expect(word(page, CART)).toBeVisible()
  // The answer of the demo data takes 120 ms. Now it takes longer than the way of the card.
  await page.evaluate(() => {
    const wait = window.setTimeout.bind(window)
    Object.assign(window, { setTimeout: (action: () => void, ms = 0) => wait(action, ms === 120 ? 2500 : ms) })
  })
  await word(page, CART).click()
  await expect(cards(page)).toHaveCount(0)
  await expect(announced(page)).toContainText('On the wishlist wheel: Matilda')
  await rest(page)
  await expect(page.locator('[data-object="drawer-2"]')).toHaveAttribute('aria-expanded', 'false')
})

test('an ISBN brings its book without Enter, and the book comes up with the lift', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await expect(line(page)).toBeFocused()
  await page.keyboard.type(MATILDA)
  await expect(card(page).getByRole('heading', { name: 'Matilda' })).toBeVisible()
  // One more Enter after the number puts the book nowhere.
  await page.keyboard.press('Enter')
  await expect(word(page, CART)).toBeVisible()
  const result = await watchNewBooks(page)
  await word(page, CART).click()
  await expect(announced(page)).toContainText('On the wishlist wheel: Matilda')
  await expect(cards(page)).toHaveCount(0)
  await rest(page)
  expect(await result()).toMatchObject({ count: 1, popped: 0 })
  await expect(item(page, 'Matilda')).toBeFocused()
  expect(await findProblems(page)).toEqual([])
  await expect(page.locator('[data-object="drawer-2"]')).toHaveAttribute('aria-expanded', 'false')
  await expectStill(page)
})

test('the card says when there is no book and when the catalogs do not answer', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type('978014241037')
  await expect(card(page).locator('.card-note')).toHaveAttribute('data-problem', 'false')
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
  await word(page, SHELF).focus()
  await page.keyboard.press('Enter')
  await expect(card(page).getByRole('button', { name: 'Other worlds' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(announced(page)).toContainText('On the shelf Other worlds: Dracula')
  await rest(page)
  await expect(item(page, 'Dracula')).toBeFocused()
  expect(await findProblems(page)).toEqual([])
})

test('Escape puts the card away, and the drawer keeps what is on it', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type('A lost book')
  await page.keyboard.press('Escape')
  await expect(cards(page)).toHaveCount(0)
  await expect(page.locator('[data-object="drawer-2"]')).toBeFocused()
  await openDrawer(page)
  await expect(line(page)).toHaveValue('A lost book')
  // A press on the same drawer closes it too.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-object="drawer-2"]')?.click()
  })
  await expect(cards(page)).toHaveCount(0)
})

test('a click on the room beside the card closes the drawer, and a click on a paper does not', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type('A lost book')
  await card(page).getByRole('heading', { name: 'New book' }).click()
  await expect(card(page)).toHaveCount(1)
  // The wall above the bookcase.
  await page.mouse.click(300, 20)
  await expect(cards(page)).toHaveCount(0)
  await expect(page.locator('[data-object="drawer-2"]')).toHaveAttribute('aria-expanded', 'false')
  await openDrawer(page)
  await expect(line(page)).toHaveValue('A lost book')
})

test('a book by hand has its own cover, and the card explains a wrong file', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await tab(page, 'By hand').click()
  await expect(card(page).getByLabel('Title', { exact: true })).toBeFocused()
  await word(page, 'Write it down').click()
  await expect(card(page).locator('.card-note')).toHaveAttribute('data-problem', 'true')
  await card(page).getByLabel('Title', { exact: true }).fill('The Winter Garden')
  await card(page).getByLabel('Authors').fill('Anna Berg, Li Wu')
  await expect(card(page)).toContainText('= Anna Berg and Li Wu')
  const file = card(page).locator('input[type=file]')
  await file.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no picture') })
  await expect(card(page)).toContainText('Only a JPEG, PNG, or WebP picture works here.')
  await file.setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(2 * 1024 * 1024 + 1) })
  await expect(card(page)).toContainText('This picture has 3 MB. The limit is 2.')
  await file.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: PICTURE })
  await expect(card(page).getByRole('img', { name: 'The cover on the card' })).toBeVisible()
  await word(page, 'Write it down').click()
  await expect(card(page).getByRole('heading', { name: 'The Winter Garden' })).toBeVisible()
  await expect(card(page).locator('.catalog-cover img')).toHaveAttribute('data-loaded', 'true')
  await word(page, SHELF).click()
  await card(page).getByRole('button', { name: 'Ideas' }).click()
  await expect(item(page, 'The Winter Garden')).toContainText('Anna Berg')
  await rest(page)
  await expect.poll(() => page.evaluate(() => window.room.books.find(({ title }) => title === 'The Winter Garden')?.hasPicture)).toBe(true)
})

/**
 * A photo as a phone makes it: larger than the server takes, lying on its side, and with a text in its metadata.
 * The upper half of the upright photo is red, and the lower half is noise.
 */
async function photoOfAPhone(page: Page, secret: string): Promise<Buffer> {
  const address = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 3000, height: 2400 })
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    const image = context.createImageData(3000, 2400)
    for (let index = 0; index < image.data.length; index += 4) {
      const isRed = (index / 4) % 3000 < 1500
      image.data.set(isRed ? [220, 20, 20, 255] : [Math.random() * 255, Math.random() * 255, Math.random() * 255, 255], index)
    }
    context.putImageData(image, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.95)
  })
  const jpeg = Buffer.from(address.slice(address.indexOf(',') + 1), 'base64')
  // Two fields of EXIF: the description, which has the secret text after the fields, and the orientation 6, which means a quarter turn to the right.
  const description = Buffer.from(`${secret}\0`)
  const fields = Buffer.alloc(38)
  fields.write('MM\0*', 'latin1')
  fields.writeUInt32BE(8, 4)
  fields.writeUInt16BE(2, 8)
  fields.writeUInt32BE(0x010e0002, 10)
  fields.writeUInt32BE(description.length, 14)
  fields.writeUInt32BE(fields.length, 18)
  fields.writeUInt32BE(0x01120003, 22)
  fields.writeUInt32BE(1, 26)
  fields.writeUInt16BE(6, 30)
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), fields, description])
  const head = Buffer.from([0xff, 0xe1, 0, 0])
  head.writeUInt16BE(exif.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), head, exif, jpeg.subarray(2)])
}

/** The numbers of all fields in the EXIF data of a JPEG, with the ones of the inner list of the camera (0x8769). */
function exifFields(jpeg: Buffer): number[] {
  const start = jpeg.indexOf('Exif\0\0', 0, 'latin1') + 6
  if (start < 6) return []
  const tiff = jpeg.subarray(start)
  const isLittle = tiff.toString('latin1', 0, 2) === 'II'
  const short = (at: number) => (isLittle ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at))
  const long = (at: number) => (isLittle ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at))
  const list = (at: number): number[] => Array.from({ length: short(at) }, (_, index) => at + 2 + index * 12)
    .flatMap((field) => [short(field), ...(short(field) === 0x8769 ? list(long(field + 8)) : [])])
  return list(long(4))
}

/** Safari writes its own EXIF data into each JPEG: the resolution, the orientation, the color space, and the size. Nothing of it comes from the photo. */
const HARMLESS_FIELDS = [0x0112, 0x011a, 0x011b, 0x0128, 0x0213, 0x8769, 0x9000, 0x9101, 0xa000, 0xa001, 0xa002, 0xa003, 0xa406]

test('a large photo from a phone gets small and upright before the upload, and its metadata stays on the device', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await tab(page, 'By hand').click()
  const photo = await photoOfAPhone(page, 'canary of the place')
  expect(photo.length).toBeGreaterThan(2 * 1024 * 1024)
  expect(photo.includes('canary of the place')).toBe(true)
  expect(exifFields(photo)).toEqual([0x010e, 0x0112])
  await card(page).locator('input[type=file]').setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photo })
  const picture = card(page).getByRole('img', { name: 'The cover on the card' })
  await expect(picture).toBeVisible()
  // The server in the memory of the page gives back the bytes of the upload.
  const sent = await picture.evaluate(async (image: HTMLImageElement) => {
    await image.decode()
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: 10, height: 10 })
    const context = canvas.getContext('2d')
    context?.drawImage(image, 0, 0, 10, 10)
    return { address: image.src, width: image.naturalWidth, height: image.naturalHeight, top: [...(context?.getImageData(5, 1, 1, 1).data ?? [])] }
  })
  expect(sent.address).toMatch(/^data:image\/jpeg;base64,/)
  const bytes = Buffer.from(sent.address.slice(sent.address.indexOf(',') + 1), 'base64')
  expect(bytes.length).toBeLessThanOrEqual(2 * 1024 * 1024)
  expect(bytes.includes('canary')).toBe(false)
  expect(exifFields(bytes).filter((field) => !HARMLESS_FIELDS.includes(field))).toEqual([])
  expect([sent.width, sent.height]).toEqual([1600, 2000])
  expect(sent.top[0]).toBeGreaterThan(180)
  expect(sent.top[1]).toBeLessThan(60)
})

/** Adds a book by hand to the shelf Ideas, and opens it. */
async function openOwnBook(page: Page, title: string) {
  await openDrawer(page)
  await tab(page, 'By hand').click()
  await card(page).getByLabel('Title', { exact: true }).fill(title)
  await card(page).getByLabel('Authors').fill('Anna Berg')
  await word(page, 'Write it down').click()
  await word(page, SHELF).click()
  await card(page).getByRole('button', { name: 'Ideas' }).click()
  await expect(item(page, title)).toBeFocused()
  await rest(page)
  return openBook(page, title)
}

test('the title page of a book by hand brings its card back, and the spine has the new title', async ({ page }) => {
  await open(page, 0)
  const book = await openOwnBook(page, 'The Winter Gardn')
  await book.getByRole('button', { name: 'Correct the record' }).click()
  await expect(page.locator('.page')).toHaveCount(0)
  await expect(card(page).getByRole('heading', { name: 'Correct your card' })).toBeVisible()
  await expect(card(page).getByLabel('Authors')).toHaveValue(/^Anna Berg/)
  const title = card(page).getByLabel('Title', { exact: true })
  await expect(title).toHaveValue('The Winter Gardn')
  await expect(title).toBeFocused()
  await title.fill('')
  await word(page, 'Write it down').click()
  await expect(card(page).locator('.card-note')).toHaveAttribute('data-problem', 'true')
  await title.fill('The Winter Garden')
  await word(page, 'Turn it over').click()
  await card(page).getByLabel('Pages').fill('321')
  await word(page, 'Write it down').click()
  await expect(cards(page)).toHaveCount(0)
  await expect(item(page, 'The Winter Garden')).toBeFocused()
  await rest(page)
  await expect(page.locator('[data-item]', { hasText: 'The Winter Gardn' })).toHaveCount(0)
  await expect(await openBook(page, 'The Winter Garden')).toContainText('The Winter Garden')
  await expectStill(page)
})

test('a book that is saved from the other side of its card shows its places first', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await tab(page, 'By hand').click()
  await card(page).getByLabel('Title', { exact: true }).fill('The Winter Garden')
  await word(page, 'Turn it over').click()
  await card(page).getByLabel('Pages').fill('321')
  await word(page, 'Write it down').click()
  await expect(word(page, CART)).toBeVisible()
  await expect(card(page).getByRole('heading', { name: 'The Winter Garden' })).toBeVisible()
})

test('a correction that the reader leaves changes nothing, and the title page of another book has no such word', async ({ page }) => {
  await open(page, 0)
  const book = await openOwnBook(page, 'Quiet Rooms')
  await book.getByRole('button', { name: 'Correct the record' }).click()
  await card(page).getByLabel('Title', { exact: true }).fill('Loud Rooms')
  await word(page, 'Leave it').click()
  await expect(cards(page)).toHaveCount(0)
  await expect(item(page, 'Quiet Rooms')).toBeFocused()
  await rest(page)
  const other = await openBook(page, 'Dune')
  await expect(other.getByRole('button', { name: 'Correct the record' })).toHaveCount(0)
})

test('without WebGL, the drawer opens again after its card, and a book gets its card and its correction', async ({ page }) => {
  await openWithoutScene(page)
  // The plain page has one button for all drawers, because they have the same cards.
  const drawer = page.locator('[data-object^="drawer"]')
  await expect(drawer).toHaveCount(1)
  const title = card(page).getByLabel('Title', { exact: true })
  await drawer.click()
  await expect(line(page)).toBeVisible()
  await drawer.click()
  await expect(cards(page)).toHaveCount(0)
  await drawer.click()
  await tab(page, 'By hand').click()
  await title.fill('Plain Paper')
  await word(page, 'Write it down').click()
  await word(page, CART).click()
  await item(page, 'Plain Paper').click()
  await page.getByRole('dialog', { name: 'Plain Paper' }).getByRole('button', { name: 'Correct the record' }).click()
  await expect(title).toHaveValue('Plain Paper')
  await title.fill('Plainer Paper')
  await word(page, 'Write it down').click()
  await expect(item(page, 'Plainer Paper')).toBeAttached()
  await expect(cards(page)).toHaveCount(0)
  await drawer.click()
  await expect(card(page)).toBeVisible()
})

test.describe('with the real clock', () => {
  // The cover comes over the network in real time, and the book waits for it in the time of the page. Both must be the same.
  test.use({ clock: 'real' })
  test('a new book waits in the lift for its cover, so it comes up with it', async ({ page }) => {
    await page.route('https://covers.openlibrary.org/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300))
      await route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PICTURE })
    })
    await open(page, 0)
    await openDrawer(page)
    await page.keyboard.type(MATILDA)
    await expect(word(page, CART)).toBeVisible()
    // Each frame of the new book, from the first one on.
    await page.evaluate(() => {
      const known = new Set(window.room.boards.keys())
      const covers: boolean[] = []
      Object.assign(window, { covers })
      const look = () => {
        for (const { itemId, hasPicture } of window.room.books) if (!known.has(itemId)) covers.push(hasPicture)
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    await word(page, CART).click()
    await expectOnShelf(page, 'Matilda')
    const covers = await page.evaluate(() => Reflect.get(window, 'covers') as boolean[])
    expect(covers.length).toBeGreaterThan(10)
    expect(covers.filter((hasPicture) => !hasPicture), 'frames without the cover').toEqual([])
  })
})

test('the card shows where the library has the book', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type(DUNE)
  await expect(card(page)).toContainText('This book is on the shelf Other worlds.')
  await expect(word(page, CART)).toHaveCount(0)
  await word(page, 'Show it to me').click()
  await expect(cards(page)).toHaveCount(0)
  await expect(item(page, 'Dune')).toBeFocused()
})

test('the card comes back when the library does not save the book', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.keyboard.type(MATILDA)
  await expect(word(page, CART)).toBeVisible()
  await page.evaluate(() => {
    window.room.failNextChange()
  })
  await word(page, CART).click()
  await expect(card(page).locator('.card-note[data-problem="true"]')).toBeVisible()
  await expect(card(page)).toHaveAttribute('data-still', 'true')
  await word(page, CART).click()
  await expect(item(page, 'Matilda')).toBeAttached()
  await expect(cards(page)).toHaveCount(0)
})

test('a list brings its books, and the lines without a book wait for a correction', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await tab(page, 'A list').click()
  const lines = card(page).getByRole('textbox')
  await expect(lines).toBeFocused()
  await lines.fill([MATILDA, UNKNOWN, ULYSSES, 'a title', DUNE].join('\n'))
  await expect(card(page)).toContainText('5 lines.')
  const result = await watchNewBooks(page)
  await word(page, CART).click()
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
  await word(page, 'Another list').click()
  await expect(card(page).getByRole('textbox')).toBeFocused()
  await closeDrawer(page)
  await expectStill(page)
})

test('a list goes on without its card, and the user can stop it', async ({ page }) => {
  await open(page, 300)
  await openDrawer(page)
  await tab(page, 'A list').click()
  await card(page).getByRole('textbox').fill(Array.from({ length: 60 }, (_, index) => isbnOf(index)).join('\n'))
  await word(page, CART).click()
  await expect(card(page)).toContainText('of 60 books are in')
  await closeDrawer(page)
  const count = () => page.evaluate(() => window.room.boards.size)
  const before = await count()
  await expect.poll(count).toBeGreaterThan(before + 3)
  await openDrawer(page)
  await word(page, 'Stop here').click()
  await expect(word(page, 'Go on')).toBeVisible()
  await rest(page)
  const stopped = await count()
  // Nothing comes while the user does something else.
  await closeDrawer(page)
  await openDrawer(page)
  await rest(page)
  expect(await count()).toBe(stopped)
  await word(page, 'Go on').click()
  await expect(card(page)).toContainText('60 books are in.', { timeout: within(60_000, LIST_FRAMES) })
})

/** Brings a list of 200 books into a large library, and returns what `watchNewBooks` saw. */
async function bringManyBooks(page: Page) {
  await open(page)
  await openDrawer(page)
  await tab(page, 'A list').click()
  await card(page).getByRole('textbox').fill(Array.from({ length: 200 }, (_, index) => isbnOf(index)).join('\n'))
  await word(page, SHELF_OF_LIST).click()
  const result = await watchNewBooks(page)
  await card(page).getByRole('button', { name: 'Shelf 3', exact: true }).click()
  await expect(card(page)).toContainText('200 books are in.', { timeout: within(120_000, LIST_FRAMES) })
  await rest(page)
  return result()
}

test('200 books at once fly into a large library, and none of them pops in', { tag: NIGHTLY }, async ({ page }) => {
  const { count, popped, flying } = await bringManyBooks(page)
  expect(count).toBe(200)
  expect(popped).toBe(0)
  expect(flying).toBeLessThan(60)
  expect(await page.evaluate(() => window.room.boards.size)).toBe(BOOKS + BOOKS * 3 / 40 + 200)
  expect(await findProblems(page)).toEqual([])
  await expectStill(page)
})

test('200 books at once stay smooth in a large library', { tag: [NIGHTLY, ALONE] }, async ({ page }) => {
  const { slow } = await bringManyBooks(page)
  expectFaster('a slow frame', slow, 50)
})

test('the shelves go to the place of a new book, but a list does not pull them away from the user', async ({ page }) => {
  await open(page)
  await openDrawer(page)
  await page.keyboard.type(isbnOf(3))
  await word(page, SHELF).click()
  await card(page).getByRole('button', { name: 'Shelf 12', exact: true }).click()
  await expect(announced(page)).toContainText('On the shelf Shelf 12: ')
  await rest(page)
  /** The stop of the travel. The shelves themselves settle for a while. */
  const scroll = () => page.evaluate(() => window.room.engine.travels.bookcase.target)
  expect(await scroll()).toBeGreaterThan(0)
  expect(await findProblems(page)).toEqual([])
  await openDrawer(page)
  await tab(page, 'A list').click()
  await card(page).getByRole('textbox').fill(Array.from({ length: 40 }, (_, index) => isbnOf(index + 10)).join('\n'))
  await word(page, SHELF_OF_LIST).click()
  const before = await scroll()
  await card(page).getByRole('button', { name: 'Shelf 20', exact: true }).click()
  await expect(card(page)).toContainText(/[1-9]\d* of 40 books are in/)
  // The shelves go to the first book of the list.
  await expect.poll(scroll).not.toBe(before)
  const followed = await scroll()
  await page.keyboard.press('PageUp')
  await expect.poll(scroll).toBeLessThan(followed)
  const place = await scroll()
  await expect(card(page)).toContainText('40 books are in.', { timeout: within(60_000, LIST_FRAMES) })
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
        // The words are on their paper. The tabs of the guide and the strips of the found cards have a box of their own.
        const isTogether = name.includes('results') || name.includes('guide') || (Math.abs(sheet.left - text.left) < 3 && Math.abs(sheet.top - text.top) < 3)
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
    await tab(page, 'By hand').click()
    await word(page, 'Write it down').click()
    await rest(page)
    problems.push(...(await findPaleWords(page, `${light}, by hand`)))
    await word(page, 'Tear it up').click()
    await tab(page, 'A list').click()
    await card(page).getByRole('textbox').fill(UNKNOWN)
    await word(page, CART).click()
    await expect(word(page, 'Look again')).toBeVisible()
    await rest(page)
    problems.push(...(await findPaleWords(page, `${light}, list`)))
    await word(page, 'Tear it up').click()
    await closeDrawer(page)
    await rest(page)
    // The first drawer is the farthest from the lamp.
    await openDrawer(page, 0)
    await tab(page, 'A list').click()
    await card(page).getByRole('textbox').fill(UNKNOWN)
    await rest(page)
    problems.push(...(await findPaleWords(page, `${light}, first drawer`)))
    await card(page).getByRole('textbox').fill('')
    await tab(page, 'One book').click()
    await rest(page)
    await closeDrawer(page, 0)
    await rest(page)
  }
  expect(problems).toEqual([])
})

/** The controls of the card that aren't completely on it, or that something else covers. A book can pass in front of them. */
const lostWords = () => {
  const card = document.querySelector('.catalog-card:not([inert])')
  if (!card) return ['There is no card.']
  const paper = card.getBoundingClientRect()
  const isBehindBook = !!card.querySelector<HTMLElement>('.catalog-text')?.style.clipPath
  return [...card.querySelectorAll('button, input:not([type=file]), textarea')].flatMap((control) => {
    // The names of the shelves scroll on the card.
    if (control.closest('.card-shelves, .targets')) return []
    const { left, right, top, bottom, width, height } = control.getBoundingClientRect()
    const name = (control.getAttribute('aria-label') ?? control.textContent).slice(0, 30)
    const isInside = left >= paper.left - 1 && right <= paper.right + 1 && top >= paper.top - 1 && bottom <= paper.bottom + 1
    const target = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
    return isInside && width > 0 && height > 0 && (isBehindBook || (target && control.contains(target))) && (control.tagName !== 'BUTTON' || control.scrollWidth <= control.clientWidth + 1) ? [] : [name]
  })
}
const findLostWords = (page: Page) => page.evaluate(lostWords)

const LONG = 'The Extraordinary and Entirely True History of an Unreasonably Long Title '

for (const [width, height] of [[1150, 650], [820, 600]] as const) {
  test(`a long text pushes no word off the card in a window of ${String(width)} x ${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, 0)
    await openDrawer(page)
    await page.getByRole('button', { name: /by hand/i }).first().click()
    await card(page).getByLabel('Title', { exact: true }).fill(LONG.repeat(7).slice(0, 500))
    await card(page).getByLabel('Authors').fill(Array.from({ length: 24 }, (_, index) => `Author Number ${String(index)}`).join(', '))
    await rest(page)
    expect(await findLostWords(page)).toEqual([])
    await card(page).getByRole('button', { name: /write it down/i }).click()
    await expect(card(page).getByRole('button', { name: /on a shelf/i })).toBeVisible()
    await rest(page)
    expect(await findLostWords(page)).toEqual([])
    await card(page).getByRole('button', { name: /on the (wishlist )?wheel/i }).click()
    await expect(announced(page)).toContainText(/On the wishlist wheel: /)
  })
}

test('the pen stays on the line that the user takes at once', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  // The user is on the second line before the next frame of the card.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const line = [...document.querySelectorAll<HTMLElement>('.catalog-card:not([inert]) label')].find((label) => label.textContent === 'Authors')?.querySelector('input')
      line?.focus()
      if (line && document.activeElement === line) observer.disconnect()
    })
    observer.observe(document.body, { subtree: true, childList: true, attributes: true })
  })
  await page.getByRole('button', { name: /by hand/i }).first().click()
  await expect(card(page).getByLabel('Authors')).toBeFocused()
  await rest(page)
  await expect(card(page).getByLabel('Authors')).toBeFocused()
})

test('the words of a list on its way stay on the card with each title', async ({ page }) => {
  await open(page, 300)
  await openDrawer(page)
  await page.getByRole('button', { name: /a list/i }).first().click()
  await card(page).getByRole('textbox').fill(Array.from({ length: 40 }, (_, index) => isbnOf(index)).join('\n'))
  await card(page).getByRole('button', { name: /on the (wishlist )?wheel/i }).click()
  const stop = card(page).getByRole('button', { name: /stop here/i })
  await expect(stop).toBeVisible()
  await expect(card(page)).toHaveAttribute('data-still', 'true')
  // The page itself looks at each frame, so a slow computer misses no title.
  const { lost, titles } = await page.evaluate(async (look) => {
    const lost = new Set<string>()
    const titles = new Set<string>()
    const stop = () => document.querySelector('.catalog-card:not([inert]) [aria-label^="Stop here"]')
    while (stop()) {
      for (const name of look()) lost.add(name)
      titles.add(document.querySelector('.catalog-card:not([inert]) .card-line')?.textContent ?? '')
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    return { lost: [...lost], titles: titles.size }
  }, await page.evaluateHandle<typeof lostWords>(`(${lostWords.toString()})`))
  expect(titles).toBeGreaterThan(20)
  // The card turns over at the end, and it has no words to press then.
  expect(lost.filter((name) => name !== 'There is no card.')).toEqual([])
})

test('1,000 lines without a book stay on their cards', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await page.getByRole('button', { name: /a list/i }).first().click()
  await card(page).getByRole('textbox').fill(Array.from({ length: 1000 }, (_, index) => `not an ISBN ${String(index)} ${LONG}`).join('\n'))
  await card(page).getByRole('button', { name: /on the (wishlist )?wheel/i }).click()
  await expect(card(page).getByRole('button', { name: /look again/i })).toBeVisible()
  await rest(page)
  expect(await findLostWords(page)).toEqual([])
  await word(page, 'Next card, 1 of 334').click()
  await expect(card(page).getByRole('textbox').first()).toHaveValue(/not an ISBN 3 /)
  expect(await findLostWords(page)).toEqual([])
})

test('the card stands on its open drawer, also when its book goes to a shelf far away', async ({ page }) => {
  await open(page)
  await openDrawer(page)
  const stand = () =>
    page.evaluate(() => {
      const box = document.querySelector('.catalog-card:not([inert])')?.getBoundingClientRect()
      const drawer = window.room.object('drawer-2')
      if (!box || !drawer) return null
      return { gap: Math.round(drawer.top - box.bottom), isOver: box.left < drawer.x && box.right > drawer.x, scroll: window.room.engine.travels.bookcase.target }
    })
  const before = await stand()
  expect(before?.isOver).toBe(true)
  expect(Math.abs(before?.gap ?? 99)).toBeLessThan(14)
  await page.keyboard.type(isbnOf(3))
  await word(page, SHELF).click()
  await expect(card(page).getByRole('button', { name: 'Shelf 12', exact: true })).toBeVisible()
  await rest(page)
  // Nothing in the room moved for the choice.
  expect(await stand()).toEqual(before)
})

test('no way to close the card forgets a text, and Escape first turns the card back', async ({ page }) => {
  await open(page, 0)
  await openDrawer(page)
  await tab(page, 'By hand').click()
  await card(page).getByLabel('Title', { exact: true }).fill('A lost book')
  await word(page, 'Turn it over').click()
  await card(page).getByLabel('Subtitle').fill('Found again')
  await page.keyboard.press('Escape')
  await expect(card(page).getByLabel('Title', { exact: true })).toHaveValue('A lost book')
  await page.keyboard.press('Escape')
  await expect(cards(page)).toHaveCount(0)
  await openDrawer(page)
  await expect(card(page).getByLabel('Title', { exact: true })).toHaveValue('A lost book')
  await tab(page, 'A list').click()
  await card(page).getByRole('textbox').fill(`${MATILDA}\n${DRACULA}`)
  // The wall above the bookcase.
  await page.mouse.click(300, 20)
  await expect(cards(page)).toHaveCount(0)
  await openDrawer(page)
  await expect(card(page).getByRole('textbox')).toHaveValue(`${MATILDA}\n${DRACULA}`)
  await closeDrawer(page)
  await openDrawer(page)
  await expect(card(page).getByRole('textbox')).toHaveValue(`${MATILDA}\n${DRACULA}`)
  await tab(page, 'By hand').click()
  await word(page, 'Turn it over').click()
  await expect(card(page).getByLabel('Subtitle')).toHaveValue('Found again')
})

/** The longest time for 40 books that come one after the other. Each one needs `motion.emerge`. */
const LIST_MS = 40 * design.tokens['motion.emerge']

test('one book comes while a list is on its way, and one more after lines without a book', async ({ page }) => {
  await open(page, 300)
  await openDrawer(page)
  await tab(page, 'A list').click()
  await card(page).getByRole('textbox').fill(['no number', ...Array.from({ length: 40 }, (_, index) => isbnOf(index))].join('\n'))
  await word(page, CART).click()
  await expect(card(page)).toContainText(/[1-9]\d* of 41 books are in/)
  await tab(page, 'One book').click()
  await line(page).fill(isbnOf(200))
  await word(page, CART).click()
  await expect(announced(page)).toContainText('On the wishlist wheel: ')
  await expect(cards(page)).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.room.isMoving), { timeout: within(LIST_MS, LIST_FRAMES) }).toBe(false)
  await openDrawer(page)
  await expect(card(page)).toContainText('40 books are in.', { timeout: within(LIST_MS, LIST_FRAMES) })
  await word(page, 'Write the card by hand for line 1').click()
  await expect(card(page).getByLabel('Title', { exact: true })).toBeVisible()
  await word(page, 'Tear it up').click()
  await tab(page, 'One book').click()
  await line(page).fill(isbnOf(201))
  await word(page, CART).click()
  await expect(announced(page)).toContainText('On the wishlist wheel: ')
  await rest(page)
  expect(await findProblems(page)).toEqual([])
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

/** The height of the free part of a label in the picture "One drawer, shut" of the element catalog, in pixels. */
const LABEL_IN_CATALOG = { books: 85, films: 149 }

for (const room of ['books', 'films'] as const) test(`the letters are in the middle of the label of each drawer: ${room}`, async ({ page }) => {
  await page.goto(`/?room=${room}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  if (room === 'books') expect(await page.evaluate(() => window.room.engine.objects.drawers.count)).toBe(6)
  const labels = await page.evaluate(() => {
    const drawers = window.room.engine.objects.drawers
    const sheet = Reflect.get(drawers, 'sheet') as { texture: { image: HTMLCanvasElement }; rectOf: (index: number) => readonly [number, number, number, number] }
    const { image } = sheet.texture
    const context = image.getContext('2d')
    if (!context) throw new Error('No canvas')
    return Array.from({ length: drawers.count }, (_, index) => {
      const [x, y, w, h] = sheet.rectOf(index)
      const [left, top, width, height] = [x * image.width, (1 - y - h) * image.height, w * image.width, h * image.height] as const
      const [firstColumn, firstRow, columns, rows] = [Math.floor(left), Math.floor(top), Math.ceil(width), Math.ceil(height)]
      const { data } = context.getImageData(firstColumn, firstRow, columns, rows)
      const at = (column: number, row: number) => [0, 1, 2].map((part) => data[(row * columns + column) * 4 + part] ?? 0)
      const ground = at(3, 3)
      // How much of each pixel is ink, seen from the strongest one. So a soft edge gives its place between two pixels.
      const inks = Array.from({ length: columns * rows }, (_, pixel) => Math.hypot(...at(pixel % columns, Math.floor(pixel / columns)).map((value, part) => value - (ground[part] ?? 0))))
      const strongest = Math.max(...inks)
      const line = (count: number, isIn: (pixel: number, index: number) => boolean) => {
        const shares = Array.from({ length: count }, (_, index) => Math.max(...inks.filter((_, pixel) => isIn(pixel, index))) / strongest)
        const [first, last] = [shares.findIndex((share) => share > 0.1), shares.findLastIndex((share) => share > 0.1)]
        return { from: first + 1 - (shares[first] ?? 0), to: last + (shares[last] ?? 0) }
      }
      const across = line(columns, (pixel, index) => pixel % columns === index)
      const down = line(rows, (pixel, index) => Math.floor(pixel / columns) === index)
      return {
        across: ((across.from + across.to) / 2 + firstColumn - left) / width - 0.5,
        up: ((down.from + down.to) / 2 + firstRow - top) / height - 0.5,
        share: (down.to - down.from) / height,
        top: (down.from + firstRow - top) / height,
        bottom: (down.to + firstRow - top) / height,
      }
    })
  })
  expect(labels.length).toBeGreaterThan(1)
  // On a failure, the message has the numbers of the drawer in parts of its label.
  for (const [index, { across, up, share }] of labels.entries()) {
    expect(share, `drawer ${String(index)} has letters`).toBeGreaterThan(0.2)
    expect(Math.abs(across), `drawer ${String(index)}, from left to right`).toBeLessThan(0.02)
    expect(Math.abs(up), `drawer ${String(index)}, from top to bottom`).toBeLessThan(0.02)
  }
  // The reader looks at the drawers from above, and the frame stands in front of the paper. So the part of the paper that shows comes from the lines of sight.
  const { eye, brass, paper, places } = await page.evaluate(() => {
    const { engine } = window.room
    const { drawers } = engine.objects
    const meshes = Reflect.get(drawers, 'meshes') as InstancedMesh[]
    const [frame, label] = [meshes[1], meshes.at(-1)]
    if (!frame || !label) throw new Error('The drawers have no frame or no label.')
    const cornersOf = ({ geometry }: InstancedMesh) => {
      const position = geometry.getAttribute('position')
      return Array.from(geometry.index?.array ?? Array.from({ length: position.count }, (_, index) => index)).flatMap((index) => [position.getX(index), position.getY(index), position.getZ(index)])
    }
    const { camera } = engine.rig
    camera.updateWorldMatrix(true, false)
    label.updateWorldMatrix(true, false)
    return {
      eye: camera.matrixWorld.elements.slice(12, 15),
      brass: cornersOf(frame),
      paper: cornersOf(label),
      places: Array.from({ length: drawers.count }, (_, index) => [0, 1, 2].map((axis) => (label.matrixWorld.elements[12 + axis] ?? 0) + (label.instanceMatrix.array[index * 16 + 12 + axis] ?? 0))),
    }
  })
  const frame = new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(brass, 3)))
  const { min, max } = new Box3().setFromArray(paper)
  const middle = new Vector3().addVectors(min, max).divideScalar(2)
  for (const [index, place] of places.entries()) {
    const from = new Vector3().fromArray(eye).sub(new Vector3().fromArray(place))
    const isFree = (y: number) => {
      const way = new Vector3(middle.x, y, middle.z).sub(from)
      return new Raycaster(from, way.clone().normalize(), 0, way.length() - 0.001).intersectObject(frame).length === 0
    }
    expect(isFree(middle.y), `drawer ${String(index)}, the middle of its label shows`).toBe(true)
    const endOf = (end: number) => {
      let [free, covered] = [middle.y, end]
      for (let step = 0; step < 24; step++) {
        const y = (free + covered) / 2
        if (isFree(y)) free = y
        else covered = y
      }
      return free
    }
    const [top, bottom] = [endOf(max.y), endOf(min.y)]
    const ink = labels[index] ?? { top: 0, bottom: 0 }
    const pixels = LABEL_IN_CATALOG[room] / (top - bottom)
    const above = (top - (max.y - ink.top * (max.y - min.y))) * pixels
    const below = (max.y - ink.bottom * (max.y - min.y) - bottom) * pixels
    expect(Math.abs(above - below), `drawer ${String(index)}, ${above.toFixed(1)} pixels free above the letters and ${below.toFixed(1)} below`).toBeLessThan(1)
  }
})
