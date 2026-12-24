import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, type Locator, type Page } from '@playwright/test'
import { within } from '../scripts/limits.ts'
import { labelOf, lift, objectOf, open, openBook, pointOf, press, rest, slip, slowFrames, someBook, test, wheel } from './room.ts'

/** A small library, and one with 2,000 books. */
const LIBRARIES = [0, 2000] as const

/** Runs an action, looks at each frame of it, and fails when a thing passes through another one. */
async function expectSolid(page: Page, name: string, action: () => Promise<void>) {
  await page.evaluate(() => { window.room.watchCollisions() })
  await action()
  await rest(page)
  const report = await page.evaluate(() => window.room.stopCollisions())
  if (!report) throw new Error('The check did not run.')
  const { project, title } = test.info()
  const lines = report.collisions.map(({ first, second, depth, at, samples, kind, phases, place }) => `${name}: ${first} | ${second}: ${depth.toFixed(1)} mm at ${at.toFixed(2)} s, ${String(samples)} samples${kind === 'neighbor' ? ', neighbor' : ''} (${phases}) near ${place.join()}`)
  const folder = process.env['COLLISION_PICTURES'] ?? test.info().outputPath('collisions')
  if (report.picture) {
    mkdirSync(folder, { recursive: true })
    writeFileSync(`${folder}/${`${project.name} ${title} ${name}`.replace(/[^a-z0-9]+/gi, '-').slice(0, 120)}.jpg`, Buffer.from(report.picture.split(',')[1] ?? '', 'base64'))
  }
  if (process.env['COLLISION_LOG']) console.log(`${project.name} | ${title} | ${name} | ${String(report.collisions.length)} pairs, ${String(report.samples)} samples, ${report.meanMs.toFixed(2)} ms\n${lines.slice(0, 12).join('\n')}`)
  expect.soft(lines.slice(0, 30), name).toEqual([])
}

interface Spot { title: string; x: number; y: number; board: number }

/** A book in the middle of the visible part of a board. */
const middleBook = async (page: Page, bay: number, offset = 0): Promise<Spot> => {
  const spot = await page.evaluate(([bay, offset]) => {
    const { bays } = window.room.engine.room
    const { bookcase } = window.room.scroll
    const board = Math.round(bookcase / window.room.scroll.row) + offset
    const side = bays[bay]
    const row = window.room.books.filter((each) => each.area === 'bookcase' && each.board === board && side && each.x >= side.left - 1 && each.x < side.right && each.left > 4 && each.right < innerWidth - 4).sort((a, b) => a.x - b.x)
    const middle = row.slice(Math.floor(row.length / 3)).find((each) => each.thickness > 14)
    return middle ? { title: middle.title, board, x: (middle.left + middle.right) / 2, y: (middle.top + middle.bottom) / 2 } : null
  }, [bay, offset] as const)
  if (!spot) throw new Error('There is no book.')
  return spot
}

/** Waits until the book in the hand came to the pointer. */
const inPlace = (page: Page) =>
  page.evaluate(async () => {
    const start = performance.now()
    for (let last = Infinity; performance.now() - start < 20_000; ) {
      const held = window.room.books.find(({ mode }) => mode === 'hand')
      const now = held ? held.x + held.y + held.z : Infinity
      if (Math.abs(now - last) < 0.5) return
      last = now
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    throw new Error('The book in the hand never stops.')
  })

/** Presses a button, and the second one while the first press still moves something. The page does both, so a slow computer isn't too late. */
const pressTwice = async (first: Locator, second: Locator) => {
  const other = await second.elementHandle()
  await first.evaluate(async (button: HTMLElement, other) => {
    button.click()
    const start = performance.now()
    while (!window.room.isMoving) {
      if (performance.now() - start > 20_000) throw new Error('The first press moves nothing.')
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    ;(other as HTMLElement).click()
  }, other)
}

/** Waits until a book is on its way. */
const inFlight = (page: Page) => page.waitForFunction(() => window.room.books.some(({ mode }) => mode === 'flight'))

/** Each book in the crate goes when its own time is over. */
const emptyCrate = (page: Page) => expect.poll(() => page.evaluate(() => window.room.books.filter(({ mode }) => mode !== 'shelf').length), { timeout: within(30_000, 60) }).toBe(0)

const resize = async (page: Page, width: number, height: number) => {
  await page.setViewportSize({ width, height })
  await page.waitForFunction((width) => window.innerWidth === width, width)
}

const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 14) => {
  await lift(page, from)
  await page.mouse.move(to.x, to.y, { steps })
  await inPlace(page)
  await page.mouse.up()
}

const giveAway = async (page: Page, from: { x: number; y: number }) => {
  const crate = await objectOf(page, 'crate')
  await drag(page, from, { x: crate.x, y: crate.y - 60 }, 8)
}

/** The next book of a board that a hand can give away: thin enough for a crate with others. */
const thinBook = (page: Page) =>
  page.evaluate(() => {
    const found = window.room.books.filter((each) => each.area === 'bookcase' && each.mode === 'shelf' && !each.isAway && each.thickness > 13 && each.thickness < 24 && each.top > 0 && each.bottom < window.innerHeight)
      .sort((a, b) => a.board - b.board || a.x - b.x)[4]
    if (!found) throw new Error('There is no thin book.')
    return { x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
  })

/** Lays the duster on the shelf of a book and presses one of its tags. */
const tidyUp = async (page: Page, book: { x: number; y: number }, sort: number) => {
  await press(page, 'duster')
  await page.mouse.move(book.x, book.y, { steps: 4 })
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForFunction((name) => window.room.object(name) !== null, `tag-${String(sort)}`)
  await rest(page)
  await press(page, `tag-${String(sort)}`)
}

// Not `ALONE`: the check reads the pose of each drawn frame, so a slow machine gives fewer samples and no false contacts.
for (const books of LIBRARIES) {
  const size = books === 0 ? 'a small library' : `${String(books)} books`

  test(`1: a book comes out of a full row and goes back, ${size}`, async ({ page }) => {
    await open(page, books)
    for (const bay of [0, 1]) {
      const book = await middleBook(page, bay)
      await expectSolid(page, `open bay ${String(bay)}`, async () => { await openBook(page, book.title) })
      await expectSolid(page, `close bay ${String(bay)}`, async () => {
        await page.mouse.click(20, 325)
        await expect(page.getByRole('dialog')).toHaveCount(0)
      })
    }
    const book = await middleBook(page, 1)
    await expectSolid(page, 'turn back on the way', async () => {
      await page.mouse.click(book.x, book.y)
      await page.waitForFunction(() => (window.room.engine.pulled.solids.parts[0]?.object.matrixWorld.elements[14] ?? 0) > 60)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  })

  test(`2: a book moves by hand, ${size}`, async ({ page }) => {
    await open(page, books)
    const first = await middleBook(page, 0)
    const second = await middleBook(page, 1)
    await expectSolid(page, 'to the full shelf', () => drag(page, first, second))
    const third = await middleBook(page, 1)
    const fourth = await middleBook(page, 0)
    await expectSolid(page, 'to the other shelf', () => drag(page, third, { x: fourth.x + 30, y: fourth.y }))
    await expectSolid(page, 'along the row', async () => {
      const from = await middleBook(page, 1)
      await lift(page, from)
      for (const x of [130, -100, 90, 0]) {
        await page.mouse.move(from.x + x, from.y + 6, { steps: 9 })
        await inPlace(page)
      }
      await page.mouse.up()
    })
    await expectSolid(page, 'back to its place', async () => {
      await lift(page, await middleBook(page, 0))
      await page.mouse.move(700, 25, { steps: 12 })
      await inPlace(page)
      await page.mouse.up()
    })
    const cart = await someBook(page, 'cart')
    await expectSolid(page, 'from the cart', async () => { await drag(page, cart, await middleBook(page, 1)) })
    await expectSolid(page, 'to the cart', async () => {
      const { x, y } = await pointOf(page, cart.title)
      await drag(page, { x, y }, await someBook(page, 'cart'))
    })
    await page.evaluate(() => { window.room.failNextChange() })
    await expectSolid(page, 'a rejected drop', async () => { await drag(page, await middleBook(page, 0), await middleBook(page, 1)) })
  })

  test(`3: the duster sorts a shelf, ${size}`, async ({ page }) => {
    await open(page, books)
    for (const bay of [0, 1]) {
      for (const [sort, name] of ['author', 'title', 'date', 'rating', 'color'].entries()) {
        await expectSolid(page, `by ${name} bay ${String(bay)}`, async () => { await tidyUp(page, await middleBook(page, bay), sort) })
      }
    }
  })

  test(`4: the crate takes books and gives one back, ${size}`, async ({ page }) => {
    await open(page, books)
    await expectSolid(page, 'one book', async () => { await giveAway(page, await middleBook(page, 1)) })
    await expectSolid(page, 'the time passes', () => emptyCrate(page))
    await expectSolid(page, 'five books', async () => {
      for (let count = 0; count < 5; count++) await giveAway(page, await thinBook(page))
    })
    await expectSolid(page, 'one comes back', () => press(page, 'crate'))
    await expectSolid(page, 'the others go', () => emptyCrate(page))
  })

  test(`5: the papers of the open book, ${size}`, async ({ page }) => {
    await open(page, books)
    for (const [width, height] of [[1150, 650], [820, 600]] as const) {
      await resize(page, width, height)
      await rest(page)
      const at = `${String(width)}x${String(height)}`
      const book = await openBook(page, (await middleBook(page, 0)).title)
      await expectSolid(page, `the form and the stamp ${at}`, async () => {
        await book.getByRole('button', { name: 'Write a line' }).click()
        await page.keyboard.type('2020')
        await rest(page)
        await pressTwice(book.getByRole('button', { name: '8 of 10', exact: true }), book.getByRole('button', { name: '3 of 10', exact: true }))
        await rest(page)
        await book.getByRole('button', { name: 'Write it down' }).click()
        await rest(page)
      })
      await expectSolid(page, `the ribbon card ${at}`, async () => {
        await book.getByRole('button', { name: /^(Status|No ribbon)/ }).click()
        await rest(page)
        await page.getByRole('button', { name: 'Postponed', exact: true }).click()
        await rest(page)
        if ((await page.locator('.ribbon-card').count()) > 0) await page.getByRole('button', { name: 'Put away' }).click()
      })
      await expectSolid(page, `the slip beside the book ${at}`, async () => {
        await book.getByRole('button', { name: /^Change the line of/ }).first().click()
        await book.getByRole('button', { name: 'Cross out' }).click()
        // The slip stays for 8 seconds only.
        await expect(slip(page)).toHaveAttribute('data-still', 'true')
        await slip(page).getByRole('button', { name: 'Take it back' }).click()
      })
      await expectSolid(page, `the book closes with a form ${at}`, async () => {
        await book.getByRole('button', { name: 'Write a line' }).click()
        await rest(page)
        for (let count = 0; count < 3 && (await page.getByRole('dialog').count()) > 0; count++) await page.keyboard.press('Escape')
        await expect(page.getByRole('dialog')).toHaveCount(0)
      })
      await expectSolid(page, `the label ${at}`, async () => {
        const name = await page.evaluate(() => window.room.engine.plan.sections[0]?.row.name ?? '')
        await press(page, await labelOf(page, name))
        await rest(page)
        await page.keyboard.press('Escape')
      })
    }
  })

  test(`6: the lever, the duster, the lamp, and the window, ${size}`, async ({ page }) => {
    await open(page, books)
    if (books > 0) {
      await expectSolid(page, 'the shelves travel under a book in the hand', async () => {
        const from = await middleBook(page, 1)
        await lift(page, from)
        await page.mouse.move(from.x, 330, { steps: 6 })
        for (let step = 0; step < 6; step++) {
          const before = await page.evaluate(() => window.room.scroll.bookcase)
          await wheel(page, 550)
          await page.waitForFunction((before) => window.room.scroll.bookcase - before > 200, before)
        }
        await page.mouse.up()
      })
      await expectSolid(page, 'the shelves travel over all books', async () => {
        await page.keyboard.press('PageDown')
        await rest(page)
        await page.evaluate(() => { window.room.engine.travels.bookcase.stepBy(200) })
        await rest(page)
        await page.evaluate(() => { window.room.engine.travels.bookcase.stepBy(-400) })
      })
    }
    await expectSolid(page, 'the duster in the hand goes along a shelf', async () => {
      const { x, y } = await middleBook(page, 0)
      await press(page, 'duster')
      await page.mouse.move(x - 60, y, { steps: 10 })
      await page.mouse.move(x + 500, y, { steps: 20 })
      await rest(page)
      await page.keyboard.press('Escape')
    })
    await expectSolid(page, 'the lamp', async () => {
      await press(page, 'lamp')
      await rest(page)
      await press(page, 'lamp')
    })
    await expectSolid(page, 'a new size of the window during a flight', async () => {
      await drag(page, await middleBook(page, 0), await middleBook(page, 1))
      await resize(page, 900, 600)
      await resize(page, 1150, 650)
    })
  })

  test(`7: a second action starts during the first one, ${size}`, async ({ page }) => {
    await open(page, books)
    await expectSolid(page, 'a book is taken on its way back', async () => {
      const from = await middleBook(page, 1)
      await lift(page, from)
      await page.mouse.move(700, 60, { steps: 8 })
      await page.mouse.up()
      await inFlight(page)
      const other = await page.evaluate((title) => {
        const found = window.room.books.find((each) => each.area === 'bookcase' && each.mode === 'shelf' && each.title !== title && each.thickness > 14)
        return found && { x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
      }, from.title)
      if (!other) throw new Error('There is no other book.')
      await drag(page, other, { x: from.x, y: from.y }, 6)
    })
    await expectSolid(page, 'the crate takes a book during a shift of the row', async () => {
      await drag(page, await middleBook(page, 0), await middleBook(page, 1), 6)
      await giveAway(page, await middleBook(page, 0))
    })
    await expectSolid(page, 'the duster sorts while a book goes back', async () => {
      const book = await middleBook(page, 1)
      await openBook(page, book.title)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: within(5000, 40) })
      await tidyUp(page, book, 1)
    })
    await expectSolid(page, 'a book opens during a tidy-up', async () => {
      const book = await middleBook(page, 1)
      await tidyUp(page, book, 4)
      await inFlight(page)
      const other = await middleBook(page, 0)
      await page.mouse.click(other.x, other.y)
      await expect(page.getByRole('dialog')).toHaveAttribute('data-ready', 'true')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  })
}

/** Gives a book of the first bay to the crate, `delay` milliseconds after the hand lets the book before it go. The page does it, so each machine starts it at the same time. */
const giveAfterDrop = (page: Page, delay: number) =>
  page.evaluate((delay) => {
    const send = (type: string, x: number, y: number) =>
      document.querySelector('canvas')?.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1 }))
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    const frames = async (count: number) => { for (let index = 0; index < count; index++) await nextFrame() }
    const give = async () => {
      const start = performance.now()
      while (performance.now() - start < delay) await nextFrame()
      const { bays } = window.room.engine.room
      const board = Math.round(window.room.scroll.bookcase / window.room.scroll.row)
      const row = window.room.books.filter((each) => each.area === 'bookcase' && each.mode === 'shelf' && each.board === board && each.x < (bays[0]?.right ?? 0) && each.left > 4).sort((a, b) => a.x - b.x)
      const book = row.slice(Math.floor(row.length / 3)).find((each) => each.thickness > 14)
      const crate = window.room.object('crate')
      if (!book || !crate) throw new Error('There is no book or no crate.')
      const [x, y] = [(book.left + book.right) / 2, (book.top + book.bottom) / 2]
      send('pointerdown', x, y)
      for (let step = 1; step <= 8; step++) {
        send('pointermove', x + ((crate.x - x) * step) / 8, y + ((crate.y - 60 - y) * step) / 8)
        await nextFrame()
      }
      await frames(40)
      const isHeld = window.room.books.some(({ mode }) => mode === 'hand')
      send('pointerup', crate.x, crate.y - 60)
      return isHeld
    }
    Object.assign(window, { given: new Promise((resolve) => { window.addEventListener('pointerup', () => { resolve(give()) }, { once: true }) }) })
  }, delay)

for (const seconds of [0.2, 0.4, 0.6]) {
  test(`the crate takes a book ${String(seconds)} s after another one opened the doors of a new shelf`, async ({ page }) => {
    await open(page, 0)
    // The shelf on the right becomes full, so the next book needs one more board, and the doors there open.
    for (let count = 0; count < 2; count++) {
      await drag(page, await middleBook(page, 0), await middleBook(page, 1), 6)
      await rest(page)
    }
    const ends = () => page.evaluate(() => window.room.engine.plan.ends.join())
    const before = await ends()
    await expectSolid(page, 'the crate takes a book while the doors open', async () => {
      await giveAfterDrop(page, seconds * 1000)
      await drag(page, await middleBook(page, 0), await middleBook(page, 1), 6)
      await expect.poll(ends, 'No doors opened.').not.toBe(before)
      expect(await page.evaluate(() => (window as unknown as { given: Promise<boolean> }).given)).toBe(true)
    })
  })
}

test.describe('with slow frames', () => {
  // The fast clock would hide them.
  test.use({ clock: 'real' })

  test('the doors of a new shelf are gone before its book comes, also on a slow computer', async ({ page }) => {
    await open(page, 0)
    await slowFrames(page, 60)
    const doors = await page.evaluate(() => window.room.engine.plan.ends.join())
    // The shelf on the right becomes full and gets one more board, and one of its books goes down to it.
    for (let count = 1; count <= 3; count++) {
      await expectSolid(page, `book ${String(count)}`, async () => { await drag(page, await middleBook(page, 0), await middleBook(page, 1), 6) })
    }
    expect(await page.evaluate(() => window.room.engine.plan.ends.join()), 'No doors opened.').not.toBe(doors)
  })
})
