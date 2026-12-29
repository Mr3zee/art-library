import { deflateSync, crc32 } from 'node:zlib'
import { expect } from '@playwright/test'
import { announced, askForPlace, callTrolley, catalogCard, deliveryCard, enter, ENGINE, expectOpen, FAILED_REQUESTS, isPlain, item, object, ON_CART, ON_SHELF, openBook, openDrawer, openPackingSlip, orderBooks, press, slip, slipWord, tab, test, word } from './story.ts'

/** A PNG of the given size with one color. */
function picture(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const rows = Buffer.alloc((width * 3 + 1) * height, 120)
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

test('a reader finds a book by its ISBN, and an unwanted one goes into the crate', { tag: ENGINE }, async ({ page, api }) => {
  await enter(page)
  await openDrawer(page)
  await page.keyboard.type('9780142410370')
  await word(page, ON_CART).click()
  await expect(announced(page)).toHaveText('On the wishlist wheel: Matilda')
  await expect(item(page, 'Matilda')).toContainText('Matilda by Roald Dahl')
  expect((await api.places())['cart']).toEqual(['Matilda'])
  // No paper offers a way back for some seconds.
  await expect(slip(page)).toHaveCount(0)
  await press(item(page, 'Matilda'), 'Space')
  await page.keyboard.press('Delete')
  await expect(announced(page)).toHaveText('Matilda is in the crate.')
  await expect.poll(() => api.crate()).toEqual(['Matilda'])
  await expect.poll(async () => (await api.places())['cart']).toEqual([])
})

test('a reader searches for an author and puts a book on a shelf, with its cover from the source', async ({ page, api }) => {
  const [shelf] = (await api.library()).shelves
  await enter(page)
  await openDrawer(page)
  await page.keyboard.type('dahl')
  const results = page.getByRole('list', { name: 'Found books' })
  await expect(results.getByRole('button')).toHaveCount(2)
  await results.getByRole('button', { name: /Fantastic/ }).click()
  await word(page, ON_SHELF).click()
  await word(page, shelf?.name ?? '').click()
  await expect(announced(page)).toContainText('Fantastic Mr. Fox')
  expect((await api.places())[shelf?.name ?? '']).toEqual(['Fantastic Mr. Fox'])
  const url = (await api.library()).editions[0]?.cover?.coverUrl ?? ''
  expect(url).toMatch(/^\/api\/v1\/covers\//)
  if (isPlain) {
    // The lists show no cover of a book on a shelf.
    expect((await page.request.get(url)).status()).toBe(200)
    return
  }
  // The browser gets the cover from the gateway, and the room draws it without a violation of the policy.
  const cover = page.waitForResponse((response) => response.url().includes('/api/v1/covers/'))
  await page.reload()
  expect((await cover).status()).toBe(200)
})

test('a book by hand has its own cover, and the server refuses a file that is no picture', { tag: ENGINE }, async ({ page, api, troubles }) => {
  troubles.allowed = FAILED_REQUESTS
  const [shelf] = (await api.library()).shelves
  await enter(page)
  await openDrawer(page)
  await tab(page, 'By hand').click()
  await catalogCard(page).getByLabel('Title', { exact: true }).fill('The Winter Garden')
  await catalogCard(page).getByLabel('Authors').fill('Anna Berg, Li Wu')
  const file = catalogCard(page).locator('input[type=file]')
  // It says that it is a picture, so only the server finds out.
  await file.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from('<script>alert(1)</script>') })
  await expect(catalogCard(page)).toContainText('The file is damaged or isn\'t a picture.')
  await file.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: picture(60, 90) })
  await expect(catalogCard(page).getByRole('img', { name: 'The cover on the card' })).toBeVisible()
  await word(page, 'Write it down').click()
  await word(page, ON_SHELF).click()
  await word(page, shelf?.name ?? '').click()
  await expect(item(page, 'The Winter Garden')).toContainText('The Winter Garden by Anna Berg, Li Wu')
  const [edition] = (await api.library()).editions
  expect(edition).toMatchObject({ title: 'The Winter Garden', authors: ['Anna Berg', 'Li Wu'] })
  // The server stores its own picture and not the bytes of the reader.
  const stored = await api.context.get(edition?.cover?.coverUrl ?? '')
  expect(stored.headers()['content-type']).toBe('image/jpeg')
})

test('a reader corrects a book that they added by hand, and the correction is there after a reload', { tag: ENGINE }, async ({ page, api }) => {
  const [shelf] = (await api.library()).shelves
  const name = shelf?.name ?? ''
  const id = await api.addBook('The Winter Gardn', name, 'Anna Berg')
  await enter(page)
  const book = await openBook(page, 'The Winter Gardn')
  await book.getByRole('button', { name: 'Correct the record' }).click()
  await expect(catalogCard(page).getByRole('heading', { name: 'Correct your card' })).toBeVisible()
  await catalogCard(page).getByLabel('Title', { exact: true }).fill('The Winter Garden')
  await word(page, 'Write it down').click()
  await expect(item(page, 'The Winter Garden')).toBeFocused()
  const { editions, items } = await api.library()
  expect(editions.map(({ title, authors }) => ({ title, authors }))).toEqual([{ title: 'The Winter Garden', authors: ['Anna Berg'] }])
  expect(items.map((each) => each.id)).toEqual([id])
  await page.reload()
  await expectOpen(page)
  await expect(item(page, 'The Winter Garden')).toHaveCount(1)
  await expect(item(page, 'The Winter Gardn')).toHaveCount(0)
})

test('the card says when no source has the book and when the sources are down', async ({ page, reader, troubles }) => {
  expect(reader.userName).toBeTruthy()
  troubles.allowed = FAILED_REQUESTS
  await enter(page)
  await openDrawer(page)
  await page.keyboard.type('9780471958697')
  await expect(catalogCard(page)).toContainText('No book with this ISBN was found.')
  await catalogCard(page).getByLabel('ISBN, title, or author').fill('9780306406157')
  await expect(catalogCard(page)).toContainText('The book catalogs don\'t answer now.')
})

test('the books of a list wait on the server, and each one goes where the reader puts it', async ({ page, api }) => {
  const shelf = (await api.library()).shelves[0]?.name ?? ''
  await enter(page)
  await orderBooks(page, ['9780142410370', '9780141439846', '9780140449112'])
  await expect(announced(page)).toHaveText('A delivery is ready.', { timeout: 60_000 })
  // The books have no place yet.
  await expect.poll(() => api.deliveries()).toEqual([{ ready: true, states: ['FOUND', 'FOUND', 'FOUND'] }])
  expect(Object.values(await api.places()).flat()).toEqual([])

  await page.reload()
  await expectOpen(page)
  await expect(deliveryCard(page)).toHaveAccessibleName('Delivery, 3 books. Unpack')
  await callTrolley(page)
  await askForPlace(page, 'Matilda')
  await slipWord(page, shelf).click()
  await expect.poll(async () => (await api.places())[shelf]).toEqual(['Matilda'])
  await openPackingSlip(page)
  await slipWord(page, 'All to the wheel').click()
  await expect(announced(page)).toHaveText('2 books are on the wishlist wheel.')
  await expect.poll(async () => (await api.places())['cart']?.sort()).toEqual(['Dracula', 'The Odyssey'])
  // The trolley stays for "Bring them back" until the reader sends it away. Nothing waits anymore, so the card goes with it.
  await openPackingSlip(page)
  await expect(slipWord(page, 'Bring them back')).toBeVisible()
  await slipWord(page, 'Later').click()
  await expect(deliveryCard(page)).toHaveCount(0)

  await page.reload()
  await expectOpen(page)
  for (const title of ['Matilda', 'Dracula', 'The Odyssey']) await expect(item(page, title)).toHaveCount(1)
  await expect(deliveryCard(page)).toHaveCount(0)
  expect((await api.places())[shelf]).toEqual(['Matilda'])
})

test('a book moves from the cart to a shelf and to another place, also after a reload', async ({ page, api }) => {
  const [shelf] = (await api.library()).shelves
  const name = shelf?.name ?? ''
  await api.addBook('First', name)
  await api.addBook('Second', name)
  await api.addBook('Third', null)
  await enter(page)
  // Space lifts the book, the arrows carry it, and Space puts it down.
  await press(item(page, 'Third'), 'Space')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Space')
  await expect.poll(async () => (await api.places())['cart']).toEqual([])
  expect((await api.places())[name]).toHaveLength(3)
  expect((await api.itemOf('Third')).status).toMatchObject({ status: 'NOT_STARTED' })

  // The arrow up goes to the nearest place above the cart, and it depends on the widths of the books.
  const last = (await api.places())[name] ?? []
  const [moved = '', next = ''] = last
  await press(item(page, moved), 'Space')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await expect.poll(async () => (await api.places())[name]).toEqual([next, moved, last[2]])
  const before = await api.places()
  await page.reload()
  await expect(page.locator('.mirror section').first().locator('[data-item]')).toHaveCount(3)
  const texts = await page.locator('.mirror section').first().locator('[data-item]').allInnerTexts()
  expect(texts.map((text) => text.split(' by ')[0])).toEqual(before[name])
})

test('a removed book waits in the crate, goes back to its place, and falls for good after two pulls', { tag: ENGINE }, async ({ page, api }) => {
  const name = (await api.library()).shelves[0]?.name ?? ''
  for (const title of ['Before', 'To give', 'After']) await api.addBook(title, name)
  const { id } = await api.itemOf('To give')
  await enter(page)
  const crated = (of = page) => object(of, `crate-book ${id}`)
  const give = async () => {
    await press(item(page, 'To give'), 'Space')
    await page.keyboard.press('Delete')
    await expect(announced(page)).toHaveText('To give is in the crate.')
    // The server has it out of the library at once, so a friend doesn't see it anymore.
    await expect.poll(async () => (await api.places())[name]).toEqual(['Before', 'After'])
    expect(await api.crate()).toEqual(['To give'])
    await expect(slip(page)).toHaveCount(0)
  }
  await give()
  await page.reload()
  await expectOpen(page)
  await expect(item(page, 'To give')).toHaveCount(0)
  await press(crated())
  const strip = page.locator('.crate-strip')
  await strip.getByRole('button', { name: `Put it back on ${name}` }).click()
  await expect.poll(async () => (await api.places())[name]).toEqual(['Before', 'To give', 'After'])
  expect(await api.crate()).toEqual([])
  await give()
  // Another tab has it in its crate too.
  const other = await page.context().newPage()
  await enter(other)
  await expect(crated(other)).toBeAttached()
  await press(object(page, 'crate-ring'))
  await expect(object(page, 'crate-ring')).toHaveText('Pull again to let 1 book fall. It is gone for good.')
  expect(await api.crate()).toEqual(['To give'])
  // The second pull works when the floor is open.
  await expect(async () => {
    await press(object(page, 'crate-ring'))
    await expect(announced(page)).toHaveText('1 book fell through the floor.', { timeout: 1000 })
  }).toPass()
  expect(await api.crate()).toEqual([])
  expect((await api.places())[name]).toEqual(['Before', 'After'])
  await other.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })
  await expect(crated(other)).toHaveCount(0)
})
