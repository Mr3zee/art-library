import { expect, type Page } from '@playwright/test'
import { crossedLine, crossOut, expectDry, writeLine } from './card.ts'
import { announced, expectStill, lift, objectOf, open, openBook, press, rest, someBook, test } from './room.ts'
import { goHome, openHome, visit } from './visits.ts'
import { expectSolid } from './watch.ts'

/** Real changes of the library through the crate. `crate.spec.ts` is about the object itself. */

async function openCrate(page: Page, crate: number | 'full', books = 0, options = '') {
  await page.goto(`/?crate=${String(crate)}${books > 0 ? `&books=${String(books)}` : ''}${options}`)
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
  await page.waitForTimeout(300)
  // The tag says when a book has no space. These books have it.
  expect(await page.evaluate(() => window.room.crate.tag)).toBe('Give away')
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

test('a book of the crate shows its crossed-out lines, and nobody can bring them back or rub them out there', async ({ page }) => {
  await open(page, 0)
  const title = 'Neuromancer'
  const review = 'The first line of this review is long enough for the card, and the last word is only in the complete text: zebra.'
  const onShelf = await openBook(page, title)
  await writeLine(onShelf, 'May 2021', 9, review)
  await crossOut(onShelf, 'May 2021')
  await onShelf.getByRole('button', { name: /private note/i }).first().click()
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
  await onShelf.getByRole('textbox', { name: 'Private note' }).fill('Bob has it.')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
  await onShelf.getByRole('button', { name: /private note/i }).first().click()
  await onShelf.getByRole('button', { name: 'Cross out the private note' }).click()
  await expectDry(crossedLine(onShelf, 'private note'))
  for (let presses = 0; presses < 4 && (await onShelf.count()) > 0; presses++) {
    await page.keyboard.press('Escape')
    await rest(page)
  }
  await page.locator('.mirror [data-item]', { hasText: title }).focus()
  await page.keyboard.press('Space')
  await rest(page)
  await page.keyboard.press('Delete')
  await rest(page)
  const itemId = first(await idsOf(page))
  await expect(crateBook(page, itemId)).toContainText('2 crossed-out lines')

  await expectSolid(page, 'the book with crossed-out lines comes out of the crate and goes back', async () => {
    await crateBook(page, itemId).focus()
    await page.keyboard.press('Enter')
    await strip(page).getByRole('button', { name: 'Open it' }).click()
    const book = page.getByRole('dialog', { name: `${title}, in the crate “Give away”` })
    await expect(book).toHaveAttribute('data-ready', 'true')
    const line = crossedLine(book, 'read of May 2021')
    await expect(book.locator('.crossed p')).toHaveCount(0)
    await line.click()
    await expect(book.locator('.crossed p')).toHaveText(review)
    await expect(book.getByRole('button', { name: /Write it again|Rub it out/ })).toHaveCount(0)
    await rest(page)
    // Escape closes the line first, and the book stays.
    await page.keyboard.press('Escape')
    await expect(line).toHaveAttribute('aria-expanded', 'false')
    await expect(book).toHaveAttribute('data-ready', 'true')
    await book.getByRole('button', { name: 'Private note' }).click()
    await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
    await crossedLine(book, 'private note').click()
    await expect(book.locator('.note-sheet .crossed p')).toHaveText('Bob has it.')
    await expect(book.getByRole('button', { name: /Write it again|Rub it out/ })).toHaveCount(0)
    for (let presses = 0; presses < 4 && (await book.count()) > 0; presses++) {
      await page.keyboard.press('Escape')
      await rest(page)
    }
  })
  expect(await idsOf(page)).toEqual([itemId])
  await expectStill(page)
})

test('the strip goes away and the floor closes when the address book comes', async ({ page }) => {
  await openCrate(page, 2, 0, '&friends=1')
  const before = await idsOf(page)
  await press(page, 'crate-ring')
  await rest(page)
  expect(await page.evaluate(() => window.room.crate.isShut)).toBe(false)
  await crateBook(page, first(before)).focus()
  await page.keyboard.press('Enter')
  await expect(strip(page)).toHaveCount(1)
  await expectSolid(page, 'the address book comes in front of the crate', async () => {
    await page.locator('[data-object="friends"]').focus()
    await page.keyboard.press('Enter')
    await rest(page)
  })
  await expect(page.getByRole('group', { name: 'Address book' })).toHaveCount(1)
  await expect(strip(page)).toHaveCount(0)
  expect(await page.evaluate(() => window.room.crate.isShut)).toBe(true)
  expect(await idsOf(page)).toEqual(before)
  await expectStill(page)
})

test('only the keys: remove a book, look at it, take it back, remove it again, and empty the crate', async ({ page, browserName }) => {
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
    // Tab alone doesn't stop at buttons in Safari. Option and Tab together do it.
    for (let presses = 0; presses < 4 && !(await word.evaluate((element) => element === document.activeElement)); presses++) await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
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
  await expect(strip(page)).toContainText('The crate changed on another device.')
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

test('a fall that the server doesn’t save: the books stay, and the strip says it', async ({ page }) => {
  await openCrate(page, 3)
  const before = await idsOf(page)
  await press(page, 'crate-ring')
  await rest(page)
  await page.evaluate(() => { window.room.failNextChange() })
  await expectSolid(page, 'the second pull', () => press(page, 'crate-ring'))
  expect(await idsOf(page)).toEqual(before)
  expect(await page.evaluate(() => window.room.crate)).toMatchObject({ isShut: true, ring: 0 })
  await expect(announced(page)).toContainText('3 books are still in the crate.')
  await expect(page.locator('[data-object="note"]')).toHaveCount(0)
  await strip(page).getByRole('button', { name: 'Put away' }).click()
  await expect(strip(page)).toHaveCount(0)
})

test('a failed removal brings the book back, and the strip at the crate says it', async ({ page }) => {
  await open(page, 0)
  const book = await someBook(page)
  const row = await rowOf(page, book.itemId)
  await page.evaluate(() => { window.room.failNextChange() })
  await expectSolid(page, 'the book comes back', () => giveByHand(page, book))
  expect(await rowOf(page, book.itemId)).toEqual(row)
  expect(await idsOf(page)).toEqual([])
  // The reader looks at the crate then, and not at the wall over the bookcase.
  const [paper, crate] = [await strip(page).boundingBox(), await page.locator('[data-object="crate-ring"]').boundingBox()]
  if (!paper || !crate) throw new Error('There is no strip or no crate.')
  expect(paper.y + paper.height).toBeLessThan(crate.y)
  expect(Math.abs(paper.x + paper.width / 2 - crate.x - crate.width / 2)).toBeLessThan(paper.width)
  await expect(page.locator('[data-object="note"]')).toHaveCount(0)
})

test('a book goes into the last free space of a crate, and it touches no other one', async ({ page }) => {
  await openCrate(page, 'full')
  const before = await crated(page)
  const book = first(before)
  await crateBook(page, book.itemId).press('Enter')
  await strip(page).getByRole('button', { name: /^Put it back on / }).click()
  await rest(page)
  expect(await idsOf(page)).toHaveLength(before.length - 1)
  const from = await page.evaluate((itemId) => {
    const { engine } = window.room
    engine.reveal(itemId)
    return itemId
  }, book.itemId)
  await rest(page)
  const place = await page.evaluate((itemId) => window.room.books.find((each) => each.itemId === itemId), from)
  if (!place) throw new Error('The book is not in the view.')
  await expectSolid(page, 'the book goes back into the crate', () => giveByHand(page, { x: (place.left + place.right) / 2, y: (place.top + place.bottom) / 2 }))
  expect((await idsOf(page)).toSorted()).toEqual(before.map(({ itemId }) => itemId).toSorted())
})

test('the card of the catalog leads to a book that lies in the crate', async ({ page }) => {
  await open(page, 0)
  await page.locator('.mirror [data-item]', { hasText: /^Dune by/ }).focus()
  await page.keyboard.press(' ')
  await page.keyboard.press('Delete')
  await rest(page)
  const itemId = first(await idsOf(page))
  await press(page, 'drawer-2')
  const card = page.locator('.catalog-card:not([inert])')
  await expect(card).toHaveAttribute('data-still', 'true')
  await page.keyboard.type('9780441172719')
  await expect(card).toContainText('This book is in the crate.')
  await card.getByRole('button', { name: 'Show it to me' }).click()
  await expect(page.locator('.catalog-card')).toHaveCount(0)
  await expect(strip(page)).toContainText('Dune')
  await expect(crateBook(page, itemId)).toHaveAttribute('aria-expanded', 'true')
})

test('a friend’s room has no crate and no trapdoor, and at home the books are still in the crate', async ({ page }) => {
  await openHome(page, 'crate=3')
  const before = await crated(page)
  expect(before).toHaveLength(3)
  await press(page, 'crate-ring')
  await rest(page)
  // The own books leave with the own room. None of them falls through the floor on the way.
  await page.evaluate((ids) => {
    const moved = new Set<string>()
    Object.assign(window, { moved })
    const look = () => {
      for (const { itemId, mode } of window.room.books) if (mode === 'flight' && ids.includes(itemId)) moved.add(itemId)
      requestAnimationFrame(look)
    }
    look()
  }, before.map(({ itemId }) => itemId))
  await visit(page, 'mila', 'Mila Stern, mila@a.example')
  expect(await page.evaluate(() => [...(Reflect.get(window, 'moved') as Set<string>)])).toEqual([])
  expect(await crated(page)).toEqual([])
  await expect(group(page)).toHaveCount(0)
  await expect(strip(page)).toHaveCount(0)
  const floors = () => page.evaluate(() => {
    const seen: boolean[] = []
    window.room.engine.objects.lever.group.parent?.traverse((object) => { if (object.name === 'floor') seen.push(object.visible) })
    return seen
  })
  expect(await floors()).toEqual([false, true])
  await goHome(page)
  expect(await floors()).toEqual([true, false])
  expect(await crated(page)).toEqual(before)
  expect(await page.evaluate(() => window.room.crate)).toMatchObject({ isShut: true, ring: 0 })
})

test('in the test language, the strip and the tag of the crate have space for their words', async ({ page }) => {
  await openCrate(page, 5, 0, '&language=test')
  const look = async (name: string) => {
    await rest(page)
    if (process.env['PICTURES']) await page.screenshot({ path: `${process.env['PICTURES']}/crate-${name}.png` })
    const problems = await page.evaluate(() => {
      const paper = document.querySelector('.crate-strip')
      const text = paper?.querySelector('.slip-text')
      if (!paper || !text) return ['There is no strip.']
      const area = paper.getBoundingClientRect()
      return [...text.querySelectorAll<HTMLElement>('p, small, button')].flatMap((each) => {
        const { left, right, bottom } = each.getBoundingClientRect()
        const isCut = each.scrollWidth > each.clientWidth + 1 || each.scrollHeight > each.clientHeight + 3
        const isOut = left < area.left || right > area.right || bottom > area.bottom
        const isPlain = each.matches('small, button') && !/^\[.*\]$/s.test(each.textContent)
        return isCut || isOut || isPlain ? [`"${each.textContent}" ${isCut ? 'is cut' : isOut ? 'leaves the paper' : 'is not from the catalog'}.`] : []
      })
    })
    expect.soft(problems, name).toEqual([])
  }
  const [book] = await crated(page)
  if (!book) throw new Error('The crate is empty.')
  const words = strip(page).getByRole('button')
  await crateBook(page, book.itemId).press('Enter')
  await look('book')
  await words.nth(2).click()
  await look('floor-under-one')
  await words.nth(1).click()
  await press(page, 'crate-ring')
  await look('floor')
  await page.keyboard.press('Escape')
})

test.describe('on a slow computer', () => {
  test.use({ clock: 'real' })
  test('a click on the ring counts when a long frame comes between the press and the release', async ({ page }) => {
    await openCrate(page, 4)
    const ring = await objectOf(page, 'crate-ring')
    await page.mouse.move(ring.x, ring.y)
    await page.evaluate(({ x, y }) => {
      const canvas = document.querySelector('canvas')
      // Both events have almost the same time, because the hand was quick.
      const [down, up] = ['pointerdown', 'pointerup'].map((type) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y }))
      if (!canvas || !down || !up) throw new Error('There is no canvas.')
      canvas.dispatchEvent(down)
      const start = performance.now()
      while (performance.now() - start < 600);
      canvas.dispatchEvent(up)
    }, ring)
    await expect(strip(page)).toContainText('4 books will fall.')
  })
})
