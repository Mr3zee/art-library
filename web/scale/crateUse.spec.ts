import { expect, type Page } from '@playwright/test'
import { announced, expectStill, lift, open, press, rest, someBook, test } from './room.ts'
import { expectSolid } from './watch.ts'

/** Real changes of the library through the crate. `crate.spec.ts` is about the object itself. */

async function openCrate(page: Page, crate: number | 'full', books = 0) {
  await page.goto(`/?crate=${String(crate)}${books > 0 ? `&books=${String(books)}` : ''}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.some(({ mode }) => mode === 'crate'))
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

const crated = (page: Page) => page.evaluate(() => window.room.books.filter(({ mode }) => mode === 'crate').sort((a, b) => a.x - b.x).map(({ itemId, title, x, left, right, top }) => ({ itemId, title, foot: x, x: (left + right) / 2, y: top + 14 })))
const idsOf = async (page: Page) => (await crated(page)).map(({ itemId }) => itemId)
const group = (page: Page) => page.locator('[data-group="crate"]')
const strip = (page: Page) => page.locator('.crate-strip')
const bookOf = (page: Page, itemId: string) => page.locator(`.mirror [data-item="${itemId}"]`)
const crateBook = (page: Page, itemId: string) => page.locator(`[data-object="crate-book ${itemId}"]`)
const overCrate = (page: Page) =>
  page.evaluate(() => {
    const { engine } = window.room
    const { x, y } = engine.project(engine.room.crate.x, engine.room.floor + 150, 0)
    return { x, y }
  })
/** The books of the row of a book, in their order. */
const rowOf = (page: Page, itemId: string) => bookOf(page, itemId).evaluate((element) => [...(element.closest('[role="list"], ul, ol')?.querySelectorAll('[data-item]') ?? [])].map((each) => each.getAttribute('data-item')))
const first = <T>(values: readonly T[]): T => {
  const [value] = values
  if (value === undefined) throw new Error('There is no value.')
  return value
}
async function giveByHand(page: Page, book: { x: number; y: number }) {
  const { x, y } = await overCrate(page)
  await lift(page, book)
  await page.mouse.move(x, y, { steps: 10 })
  await page.mouse.up()
}

test('a removed book stays in the crate without a slip, and it goes back to its old place', async ({ page }) => {
  await open(page, 0)
  const book = await someBook(page)
  const row = await rowOf(page, book.itemId)
  await expectSolid(page, 'the book goes into the crate', () => giveByHand(page, book))
  expect(await idsOf(page)).toEqual([book.itemId])
  await expect(bookOf(page, book.itemId)).toHaveCount(0)
  await expect(announced(page)).toHaveText(`${book.title} is in the crate.`)
  // The old slip had 8 seconds.
  await page.waitForTimeout(10_000)
  await expect(page.locator('.slip')).toHaveCount(0)
  expect(await idsOf(page)).toEqual([book.itemId])
  const [there] = await crated(page)
  if (!there) throw new Error('The crate is empty.')
  await expectSolid(page, 'the book goes back', async () => {
    await page.mouse.click(there.x, there.y)
    await strip(page).getByRole('button', { name: /^Put it back on / }).click()
  })
  expect(await rowOf(page, book.itemId)).toEqual(row)
  expect(await idsOf(page)).toEqual([])
})

test('the hand takes a book out of the crate, past the cart, to another place', async ({ page }) => {
  await openCrate(page, 4)
  const book = first(await crated(page))
  const goal = await someBook(page)
  const cart = await page.evaluate(() => window.room.openings.cart)
  await expectSolid(page, 'the book goes past the cart to the shelf', async () => {
    await page.mouse.move(book.x, book.y)
    await page.mouse.down()
    await page.mouse.move(book.x, book.y - 60, { steps: 8 })
    await page.mouse.move((cart.left + cart.right) / 2, (cart.top + cart.bottom) / 2, { steps: 12 })
    await page.mouse.move(goal.x, goal.y, { steps: 14 })
    await page.mouse.up()
  })
  await expect(bookOf(page, book.itemId)).toHaveCount(1)
  expect(await rowOf(page, goal.itemId)).toContain(book.itemId)
  expect(await idsOf(page)).not.toContain(book.itemId)
})

test('an open book of the crate shows everything, and nothing can change it', async ({ page }) => {
  await openCrate(page, 4)
  const before = await idsOf(page)
  for (const { itemId, title } of (await crated(page)).toReversed()) {
    // The words of the mirror say what the reader finds in the book.
    const words = await crateBook(page, itemId).textContent() ?? ''
    const reads = Number(/(\d+) reads?/.exec(words)?.[1] ?? 0) + Number(words.includes('an opinion'))
    const hasNote = words.includes('a private note')
    await expectSolid(page, `${title} comes out of the crate and goes back`, async () => {
      await crateBook(page, itemId).focus()
      await page.keyboard.press('Enter')
      await strip(page).getByRole('button', { name: 'Open it' }).click()
      const book = page.getByRole('dialog', { name: `${title}, in the crate “Give away”` })
      await expect(book).toHaveAttribute('data-ready', 'true')
      await expect(book.getByRole('list', { name: 'Reads' }).locator('li:not(.visually-hidden)')).toHaveCount(reads)
      await expect(book.locator('.page-sign')).toHaveText('Give away')
      await expect(book.locator('input, textarea, [contenteditable]')).toHaveCount(0)
      const controls = await book.getByRole('button').evaluateAll((buttons) => buttons.filter((button) => !(button as HTMLButtonElement).disabled).map((button) => button.textContent.trim()))
      expect(controls.filter((word) => !['Private note', 'Put back', 'Next lines', 'First lines'].includes(word))).toEqual([])
      if (hasNote) {
        await book.getByRole('button', { name: /^Open the private note/ }).click()
        await expect(book.locator('.note-text')).not.toBeEmpty()
        await rest(page)
        await page.keyboard.press('Escape')
      }
      await rest(page)
      await page.keyboard.press('Escape')
    })
    await expect(page.locator('.page')).toHaveCount(0)
    await expect(crateBook(page, itemId)).toBeFocused()
    expect(await idsOf(page)).toEqual(before)
  }
  await expectStill(page)
})

test('only the keys: remove a book, look at it, take it back, remove it again, and empty the crate', async ({ page }) => {
  await open(page, 0)
  const book = page.locator('.mirror [data-item]').nth(2)
  const itemId = await book.getAttribute('data-item') ?? ''
  const row = await rowOf(page, itemId)
  const remove = async () => {
    await bookOf(page, itemId).focus()
    await page.keyboard.press('Space')
    await rest(page)
    await page.keyboard.press('Delete')
    await rest(page)
    expect(await idsOf(page)).toEqual([itemId])
  }
  const choose = async (name: RegExp) => {
    await crateBook(page, itemId).focus()
    await page.keyboard.press('Enter')
    const word = strip(page).getByRole('button', { name })
    for (let presses = 0; presses < 4 && !(await word.evaluate((element) => element === document.activeElement)); presses++) await page.keyboard.press('Tab')
    await expect(word).toBeFocused()
    await page.keyboard.press('Enter')
  }
  await expectSolid(page, 'the whole way with keys', async () => {
    await remove()
    await choose(/^Open it$/)
    await expect(page.locator('.page')).toHaveAttribute('data-ready', 'true')
    await page.keyboard.press('Escape')
    await expect(page.locator('.page')).toHaveCount(0)
    await rest(page)
    await choose(/^Put it back on /)
    await rest(page)
    expect(await rowOf(page, itemId)).toEqual(row)
    await expect(bookOf(page, itemId)).toBeFocused()
    await remove()
    await page.locator('[data-object="crate-ring"]').focus()
    await page.keyboard.press('Enter')
    await rest(page)
    await page.keyboard.press('Enter')
    await expect(group(page)).toHaveAttribute('aria-label', 'Crate for books to give away, empty')
  })
  expect(await idsOf(page)).toEqual([])
  await expect(bookOf(page, itemId)).toHaveCount(0)
})

test('a book whose shelf is gone stays higher, and the reader carries it to a shelf', async ({ page }) => {
  await openCrate(page, 1)
  const itemId = first(await idsOf(page))
  await page.evaluate((itemId) => window.room.changeElsewhere('DELETE_SHELF', itemId), itemId)
  await expect(crateBook(page, itemId)).toHaveText(/Its shelf is gone/)
  await rest(page)
  await crateBook(page, itemId).focus()
  await page.keyboard.press('Enter')
  await expect(strip(page)).toContainText('Its shelf is gone')
  await expect(strip(page).getByRole('button', { name: /^Put it back/ })).toHaveCount(0)
  const goal = await someBook(page)
  await expectSolid(page, 'the reader chooses a shelf', async () => {
    await strip(page).getByRole('button', { name: 'Carry it to a shelf' }).click()
    await rest(page)
    await page.mouse.click(goal.x, goal.y)
  })
  expect(await rowOf(page, goal.itemId)).toContain(itemId)
  expect(await idsOf(page)).toEqual([])
})

test('the crate changed on another device: the floor closes, and the strip says why', async ({ page }) => {
  await openCrate(page, 3)
  const [gone, ...rests] = await idsOf(page)
  if (gone === undefined) throw new Error('The crate is empty.')
  await press(page, 'crate-ring')
  await rest(page)
  await page.evaluate((itemId) => window.room.changeElsewhere('TAKE_BACK', itemId, false), gone)
  await expectSolid(page, 'the second pull', () => press(page, 'crate-ring'))
  expect(await idsOf(page)).toEqual(rests)
  await expect(bookOf(page, gone)).toHaveCount(1)
  expect(await page.evaluate(() => window.room.crate)).toMatchObject({ isShut: true, ring: 0 })
  await expect(strip(page)).toContainText('The books in the crate changed on another device.')
  await strip(page).getByRole('button', { name: 'Put away' }).click()
  await expect(strip(page)).toHaveCount(0)
  await expectStill(page)
})

test('the crate looks as on the server after a change on another device', async ({ page }) => {
  await openCrate(page, 2)
  const book = page.locator('.mirror [data-item]').first()
  const itemId = await book.getAttribute('data-item') ?? ''
  await expectSolid(page, 'a book comes, and all fall', async () => {
    await page.evaluate((itemId) => window.room.changeElsewhere('PUT', itemId), itemId)
    await expect.poll(() => idsOf(page)).toContain(itemId)
    await rest(page)
    await page.evaluate(() => window.room.changeElsewhere('EMPTY'))
    await expect.poll(() => idsOf(page)).toEqual([])
  })
})

test('a fall that the server doesn’t save: the books stay, and the note says it', async ({ page }) => {
  await openCrate(page, 3)
  const before = await idsOf(page)
  await press(page, 'crate-ring')
  await rest(page)
  await page.evaluate(() => { window.room.failNextChange() })
  await expectSolid(page, 'the second pull', () => press(page, 'crate-ring'))
  expect(await idsOf(page)).toEqual(before)
  expect(await page.evaluate(() => window.room.crate)).toMatchObject({ isShut: true, ring: 0 })
  await expect(announced(page)).toContainText('The books are still in the crate.')
  await press(page, 'note')
  await rest(page)
  await expect(page.locator('[data-object="note"]')).toHaveCount(0)
})

test('the shelves refuse nothing that the crate has space for: a failed removal brings the book back', async ({ page }) => {
  await open(page, 0)
  const book = await someBook(page)
  const row = await rowOf(page, book.itemId)
  await page.evaluate(() => { window.room.failNextChange() })
  await expectSolid(page, 'the book comes back', () => giveByHand(page, book))
  expect(await rowOf(page, book.itemId)).toEqual(row)
  expect(await idsOf(page)).toEqual([])
  await expect(page.locator('[data-object="note"]')).toHaveCount(1)
})
