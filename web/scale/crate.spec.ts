import { expect, type Page } from '@playwright/test'
import { announced, expectStill, lift, objectOf, press, rest, someBook, test } from './room.ts'
import { expectSolid } from './watch.ts'
import { LEAST_SIZE } from './words.ts'

/** Opens the demo with books in the crate: `full`, or their number. */
async function openCrate(page: Page, crate: number | 'full', books = 2000, room = '') {
  await page.goto(`/?crate=${String(crate)}${books > 0 ? `&books=${String(books)}` : ''}${room && `&room=${room}`}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.some(({ mode }) => mode === 'crate'))
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

/** The books in the crate from the left to the right, with a point on the head of each one. */
const crated = (page: Page) =>
  page.evaluate(() => window.room.books.filter(({ mode }) => mode === 'crate').sort((a, b) => a.x - b.x).map(({ itemId, title, x, y, thickness, left, right, top }) => ({ itemId, title, thickness, foot: x, height: y, x: (left + right) / 2, y: top + 14 })))
const idsOf = async (page: Page) => (await crated(page)).map(({ itemId }) => itemId)
const stateOf = (page: Page) => page.evaluate(() => window.room.crate)
const group = (page: Page) => page.locator('[data-group="crate"]')
const strip = (page: Page) => page.locator('.crate-strip')
const ring = (page: Page) => page.locator('[data-object="crate-ring"]')
const countBooks = (page: Page) => page.locator('.mirror [data-item]').count()
/** A place over the crate where the hand lets a book go. */
const overCrate = (page: Page) =>
  page.evaluate(() => {
    const { engine } = window.room
    const { x, y } = engine.project(engine.room.crate.x, engine.room.floor + 150, 0)
    return { x, y }
  })
const at = <T>(values: readonly T[], index: number): T => {
  const value = values.at(index)
  if (value === undefined) throw new Error(`There is no value ${String(index)}.`)
  return value
}

test('the first pull at the ring only opens a gap, and the second one empties the crate', async ({ page }) => {
  await openCrate(page, 'full')
  const before = await crated(page)
  const books = await countBooks(page)
  expect(await stateOf(page)).toMatchObject({ tag: 'Full', isShut: true })
  await expectSolid(page, 'the first pull', () => press(page, 'crate-ring'))
  expect(await stateOf(page)).toMatchObject({ tag: `${String(before.length)} books will fall`, isGapOpen: true, angle: 0 })
  const sunk = await crated(page)
  sunk.forEach((book, index) => { expect(at(before, index).height - book.height).toBeCloseTo(25, 0) })
  await expect(ring(page)).toHaveText(`Pull again to let ${String(before.length)} books fall. They are gone for good.`)
  await expectSolid(page, 'Escape closes the floor', () => page.keyboard.press('Escape'))
  expect(await crated(page)).toEqual(before)
  expect(await stateOf(page)).toMatchObject({ tag: 'Full', isShut: true, ring: 0 })
  await press(page, 'crate-ring')
  await rest(page)
  await expectSolid(page, 'the second pull', () => press(page, 'crate-ring'))
  expect(await crated(page)).toEqual([])
  expect(await stateOf(page)).toMatchObject({ tag: 'Give away', isShut: true, isAtRest: true })
  await expect(group(page)).toHaveAttribute('aria-label', 'Crate for books to give away, empty')
  await expect(announced(page)).toHaveText(`${String(before.length)} books fell through the floor.`)
  expect(await countBooks(page)).toBe(books)
})

test('the crate of the films names its cans and its cases, and the letters on the tag are large enough', async ({ page }) => {
  await page.setViewportSize({ width: 1150, height: 650 })
  // The tag prints its texts one time, so the test reads the size of the letters when the browser writes them.
  await page.addInitScript(() => {
    const written: { line: string; size: number }[] = []
    Object.assign(window, { written })
    const fillText = Reflect.get(CanvasRenderingContext2D.prototype, 'fillText')
    CanvasRenderingContext2D.prototype.fillText = function (line, ...rest) {
      written.push({ line, size: Number(/([\d.]+)px/.exec(this.font)?.[1]) })
      fillText.call(this, line, ...rest)
    }
  })
  await openCrate(page, 3, 0, 'films')
  await expect(group(page)).toHaveAttribute('aria-label', 'Crate for cans and cases to give away, 2 cans and 1 case')
  await expectSolid(page, 'the first pull', () => press(page, 'crate-ring'))
  expect(await stateOf(page)).toMatchObject({ tag: '2 cans and 1 case will fall', isGapOpen: true })
  await expect(strip(page)).toContainText('2 cans and 1 case will fall.')
  await expect(ring(page)).toHaveText('Pull again to let 2 cans and 1 case fall. They are gone for good.')
  const lines = await page.evaluate(() => {
    const { engine } = window.room
    const { written } = window as unknown as { written: { line: string; size: number }[] }
    const { scale } = engine.project(engine.room.crate.x, engine.room.floor + 50, engine.objects.crate.hotspot.box.max.z)
    // Only the tag has these words, each on a line without the full stop of the strip.
    return written.filter(({ line }) => /^(\d+ (cans?|cases?)( and| will fall)?|and \d+ cases?|\d+ cases?|will fall|No space( for( this)?)?|(for )?this (can|case)|can|case)$/.test(line)).map(({ line, size }) => ({ line, size: size * scale }))
  })
  expect(lines.length).toBeGreaterThan(20)
  for (const word of [/can$/, /case$/]) expect(lines.filter(({ line }) => /^(for |this |can$|case$)/.test(line) && word.test(line))).not.toEqual([])
  expect(lines.filter(({ size }) => size < LEAST_SIZE)).toEqual([])
  await press(page, 'crate-ring')
  await rest(page)
  await expect(announced(page)).toHaveText('2 cans and 1 case fell through the floor.')
  expect(await stateOf(page)).toMatchObject({ tag: 'Give away', isShut: true })
})

test('the strip and the tag call a can a can, and a case a case', async ({ page }) => {
  await openCrate(page, 3, 0, 'films')
  const kindOf = (itemId: string) => page.evaluate((itemId) => (window.room.engine.field.bookOf(itemId)?.case ? 'case' : 'can'), itemId)
  const things = await Promise.all((await idsOf(page)).map(async (itemId) => ({ itemId, kind: await kindOf(itemId) })))
  expect(things.map(({ kind }) => kind).sort()).toEqual(['can', 'can', 'case'])
  const said: string[] = []
  for (const { itemId, kind } of things) {
    await group(page).locator(`[data-object="crate-book ${itemId}"]`).press('Enter')
    await rest(page)
    await strip(page).getByRole('button', { name: 'Let it fall' }).press('Enter')
    await rest(page)
    await expect(strip(page)).toContainText(new RegExp(`The ${kind} is gone for good\\.|Gone for good, with `))
    said.push(await strip(page).locator('small').innerText())
    expect(await stateOf(page)).toMatchObject({ tag: `1 ${kind} will fall` })
    await page.keyboard.press('Escape')
    await rest(page)
  }
  expect(said).toContain('The can is gone for good.')
  expect(said).toContain('The case is gone for good.')
  await openCrate(page, 'full', 0, 'films')
  for (const kind of ['can', 'case'] as const) {
    const thing = await page.evaluate((kind) => {
      const { engine, openings } = window.room
      const found = window.room.books.find(({ itemId, area, mode, top, bottom }) => area === 'bookcase' && mode === 'shelf' && top > openings.bookcase.top - 4 && bottom < openings.bookcase.bottom + 4 && Boolean(engine.field.bookOf(itemId)?.case) === (kind === 'case'))
      return found && { x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
    }, kind)
    if (!thing) throw new Error(`There is no ${kind} in the view.`)
    const { x, y } = await overCrate(page)
    await lift(page, thing)
    await page.mouse.move(x, y, { steps: 10 })
    await expect.poll(async () => (await stateOf(page)).tag).toBe(`No space for this ${kind}`)
    await page.mouse.up()
    await expect(announced(page)).toHaveText(new RegExp(`^(The crate is full\\. Empty it, or take a can or a case out|No space for this ${kind}\\. Take something out of the crate)\\.$`))
    await expect.poll(async () => (await stateOf(page)).tag).toMatch(/^(Full|Give away)$/)
    await rest(page)
  }
})

for (const room of ['books', 'films']) test(`the furniture cuts nothing that comes back from the crate: ${room}`, async ({ page }) => {
  await openCrate(page, 3, 0, room)
  for (const itemId of await idsOf(page)) {
    await group(page).locator(`[data-object="crate-book ${itemId}"]`).press('Enter')
    await rest(page)
    await page.evaluate((itemId) => {
      const seen = { frames: 0, cut: 0, isOver: false }
      Object.assign(window, { seen })
      const look = () => {
        const own = window.room.engine.field.visible.find(({ place }) => place.book.itemId === itemId)
        // In front of the furniture, the item is a whole thing.
        if (own?.mode === 'flight' && own.pose.z > 60) {
          seen.frames++
          if (own.cut !== 2) seen.cut++
        }
        if (!seen.isOver) requestAnimationFrame(look)
      }
      look()
    }, itemId)
    await strip(page).getByRole('button', { name: /^Put it back on / }).press('Enter')
    await rest(page)
    const { frames, cut } = await page.evaluate(() => {
      const { seen } = window as unknown as { seen: { frames: number; cut: number; isOver: boolean } }
      seen.isOver = true
      return seen
    })
    expect(frames, itemId).toBeGreaterThan(3)
    expect(cut, itemId).toBe(0)
  }
})

test('two quick clicks at the ring are only the first pull', async ({ page }) => {
  await openCrate(page, 3)
  const { x, y } = await objectOf(page, 'crate-ring')
  await page.mouse.dblclick(x, y)
  await rest(page)
  expect(await idsOf(page)).toHaveLength(3)
  expect(await stateOf(page)).toMatchObject({ isGapOpen: true })
})

test('the floor follows the hand at the ring, and a short pull closes it again', async ({ page }) => {
  await openCrate(page, 4)
  const before = await crated(page)
  const { x, y } = await objectOf(page, 'crate-ring')
  await expectSolid(page, 'a short pull', async () => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + 8, { steps: 4 })
    await page.waitForFunction(() => window.room.crate.depth > 3)
    await page.mouse.up()
  })
  expect(await crated(page)).toEqual(before)
  expect(await stateOf(page)).toMatchObject({ isShut: true, ring: 0, tag: 'Give away' })
  await expectSolid(page, 'a long pull', async () => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + 30, { steps: 6 })
    await page.mouse.up()
  })
  expect(await stateOf(page)).toMatchObject({ isGapOpen: true, tag: '4 books will fall' })
})

test('one book stands higher with its strip, and it falls alone', async ({ page }) => {
  await openCrate(page, 'full')
  const before = await crated(page)
  const book = at(before, 1)
  await expectSolid(page, 'the strip comes', () => page.mouse.click(book.x, book.y))
  await expect(strip(page)).toContainText(book.title.slice(0, 20))
  expect(at(await crated(page), 1).height - book.height).toBeCloseTo(60, 0)
  await strip(page).getByRole('button', { name: 'Let it fall' }).click()
  await rest(page)
  expect(await idsOf(page)).toHaveLength(before.length)
  await expect(strip(page)).toContainText(/gone for good/i)
  await expectSolid(page, 'the floor closes', () => strip(page).getByRole('button', { name: 'Close the floor' }).click())
  expect(await crated(page)).toEqual(before)
  await page.mouse.click(book.x, book.y)
  await rest(page)
  await strip(page).getByRole('button', { name: 'Let it fall' }).click()
  await rest(page)
  await expectSolid(page, 'one book falls', () => strip(page).getByRole('button', { name: 'Let it fall for good' }).click())
  await expect(strip(page)).toHaveCount(0)
  const after = await crated(page)
  expect(after.map(({ itemId }) => itemId)).toEqual(before.filter(({ itemId }) => itemId !== book.itemId).map(({ itemId }) => itemId))
  // The newer books close up to the right, and the older ones stay.
  expect(at(after, 0).foot).toBeGreaterThan(at(before, 0).foot + 1)
  expect(at(after, -1).foot).toBe(at(before, -1).foot)
  expect(await stateOf(page)).toMatchObject({ isShut: true, tag: 'Give away' })
})

/** Runs an action, and gives the size of the strip in the room, its width on the window, and its upper edge in each frame until rest. */
async function watchStrip(page: Page, action: () => Promise<void>) {
  await page.evaluate(() => {
    const watched = window as unknown as { seen: { size: number; width: number; top: number }[]; isWatching: boolean }
    watched.seen = []
    watched.isWatching = true
    const look = () => {
      const { papers, engine } = window.room
      const sheet = papers.find(({ name }) => name.includes('crate-strip'))?.sheet
      const paper = engine.papers.all.find(({ element }) => element.classList.contains('crate-strip'))
      if (sheet && paper) watched.seen.push({ size: paper.group.scale.x, width: sheet.right - sheet.left, top: sheet.top })
      if (watched.isWatching) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await action()
  await rest(page)
  return page.evaluate(() => {
    const watched = window as unknown as { seen: { size: number; width: number; top: number }[]; isWatching: boolean }
    watched.isWatching = false
    return watched.seen
  })
}

test('the strip comes from behind the books at its full size, and it goes back there', async ({ page }) => {
  await openCrate(page, 'full')
  const rim = await page.evaluate(() => {
    const { engine } = window.room
    return engine.project(engine.room.crate.x, engine.room.floor + 58, 0).y
  })
  const book = at(await crated(page), 1)
  const comes = await watchStrip(page, () => page.mouse.click(book.x, book.y))
  const goes = await watchStrip(page, () => page.keyboard.press('Escape'))
  await expect(strip(page)).toHaveCount(0)
  for (const [name, frames, hidden] of [['comes', comes, at(comes, 0)], ['goes', goes, at(goes, -1)]] as const) {
    const [widths, sizes] = [frames.map(({ width }) => width), frames.map(({ size }) => size)]
    if (process.env['BUDGET_LOG']) console.log(name, JSON.stringify(page.viewportSize()), frames.length, 'size', Math.min(...sizes).toFixed(4), Math.max(...sizes).toFixed(4), 'width', Math.min(...widths).toFixed(1), Math.max(...widths).toFixed(1), hidden.top.toFixed(1), 'rim', rim.toFixed(1), 'book', book.y.toFixed(1))
    expect(frames.length, name).toBeGreaterThan(5)
    expect(Math.min(...sizes) / Math.max(...sizes), `${name}: the size in the room`).toBeGreaterThan(0.95)
    expect(hidden.top, `${name}: the hidden end is below the heads of the books`).toBeGreaterThan(book.y)
  }
})

for (const room of ['books', 'films'] as const) {
  for (const [width, height] of [[1150, 650], [1440, 900], [1920, 1080], [390, 844]] as const) {
    test.describe(`${room} ${String(width)}x${String(height)}`, () => {
      test.use({ viewport: { width, height } })
      test(`the strip touches nothing at any place of its way, ${room}, ${String(width)}x${String(height)}`, async ({ page }) => {
        await openCrate(page, 'full', 0, room)
        /** Puts the strip at many places of its way. In a motion, the strip is past the lever in less than one frame. */
        const touched = () => page.evaluate(() => {
          const { engine } = window.room
          const paper = engine.papers.all.find(({ element }) => element.matches('.crate-strip'))
          if (!paper) throw new Error('There is no strip.')
          const way = Reflect.get(paper, 'way') as { jump: (value: number) => void }
          const put = (value: number) => {
            way.jump(value)
            paper.place()
          }
          // The points of the lever in the room. A paper is thinner than the smallest contact that the collision check counts.
          const lever: { x: number; y: number; z: number }[] = []
          engine.objects.lever.group.updateWorldMatrix(true, true)
          engine.objects.lever.group.traverseVisible((object) => {
            if (!('geometry' in object)) return
            const { geometry } = object as unknown as { geometry: { getAttribute: (name: string) => { count: number; getX: (index: number) => number; getY: (index: number) => number; getZ: (index: number) => number } } }
            const places = geometry.getAttribute('position')
            for (let index = 0; index < places.count; index++) {
              const point = object.position.clone().set(places.getX(index), places.getY(index), places.getZ(index)).applyMatrix4(object.matrixWorld)
              lever.push({ x: point.x, y: point.y, z: point.z })
            }
          })
          const lowest = Math.min(...lever.map(({ y }) => y))
          const low = lever.filter(({ y }) => y < lowest + 80)
          const { rect, unit } = Reflect.get(paper, 'spec') as { rect: { width: number; height: number }; unit: number }
          const [width, height] = [rect.width / 2 / unit, rect.height / 2 / unit]
          const contacts = new Map<string, string>()
          window.room.watchCollisions()
          let nearLever = 0
          for (let value = 0.3; value < 1; value += 0.001) {
            engine.inspect?.(0.001, () => { put(value) })
            paper.group.updateWorldMatrix(true, true)
            const inverse = paper.group.matrixWorld.clone().invert()
            // The next place is up to 4 mm away.
            const deep = 4 / paper.group.scale.x
            const cut = low.filter(({ x, y, z }) => {
              const point = paper.group.position.clone().set(x, y, z).applyMatrix4(inverse)
              return Math.abs(point.x) < width && Math.abs(point.y) < height && Math.abs(point.z) < deep
            })
            if (Math.abs(paper.depth - engine.room.lever.z) < 6) nearLever++
            if (cut.length > 0 && !contacts.has('lever')) contacts.set('lever', `${String(cut.length)} points of the lever are in the strip, at ${value.toFixed(3)} of its way`)
          }
          for (const { first, second, depth, place } of window.room.stopCollisions()?.collisions ?? []) if (`${first} ${second}`.includes('crate-strip')) contacts.set(first, `${first} | ${second}: ${depth.toFixed(1)} mm near ${place.join()}`)
          put(1)
          return { nearLever, contacts: [...contacts.values()] }
        })
        const objects = page.locator('[data-object^="crate-book"]')
        for (const index of [0, 1, (await objects.count()) - 1]) {
          await objects.nth(index).dispatchEvent('click')
          await rest(page)
          await expect(strip(page)).toHaveCount(1)
          const { nearLever, contacts } = await touched()
          expect(nearLever, 'The places are too far from each other to find the lever.').toBeGreaterThan(2)
          expect.soft(contacts, `book ${String(index)}`).toEqual([])
          await page.keyboard.press('Escape')
          await rest(page)
        }
        for (const books of ['full', 3] as const) {
          if (books !== 'full') {
            await openCrate(page, books, 0, room)
            // From the first view, the crate is far to the side, so a wrong way of the strip is the largest there. A phone doesn't show the crate in it.
            if (width < 1000) {
              await objects.first().dispatchEvent('click')
              await rest(page)
              await page.keyboard.press('Escape')
              await rest(page)
            }
          }
          await press(page, 'crate-ring')
          await rest(page)
          expect.soft((await touched()).contacts, `all books: ${String(books)}`).toEqual([])
        }
      })
    })
  }
}

test('the strip puts a book back on its shelf', async ({ page }) => {
  await openCrate(page, 5)
  const before = await crated(page)
  const book = at(before, 2)
  // The old shelf isn't in the view, so the shelves must go there.
  await page.evaluate(() => { window.room.scrollTo('bookcase', window.room.scroll.row * 12) })
  await page.mouse.click(book.x, book.y)
  await rest(page)
  await expectSolid(page, 'back to the shelf', () => strip(page).getByRole('button', { name: /^Put it back on / }).click())
  expect(await idsOf(page)).toHaveLength(4)
  await expect(page.locator(`.mirror [data-item="${book.itemId}"]`)).toHaveCount(1)
  const isInView = await page.evaluate((itemId) => {
    const { books, openings } = window.room
    const found = books.find((each) => each.itemId === itemId)
    return found !== undefined && found.top > openings[found.area].top - 4 && found.bottom < openings[found.area].bottom + 4
  }, book.itemId)
  expect(isInView).toBe(true)
  expect(await stateOf(page)).toMatchObject({ isAtRest: true })
})

test('the hand puts a book into the crate, takes it out, and lets it go beside the shelves', async ({ page }) => {
  await openCrate(page, 2)
  const book = await someBook(page)
  const { x, y } = await overCrate(page)
  await expectSolid(page, 'into the crate', async () => {
    await lift(page, book)
    await page.mouse.move(x, y, { steps: 10 })
    await rest(page)
    await page.mouse.up()
  })
  const inside = await crated(page)
  expect(at(inside, 0).itemId).toBe(book.itemId)
  expect(inside).toHaveLength(3)
  // Over the wall it has no place on a shelf, so it goes back into the crate.
  const old = at(inside, 1)
  await expectSolid(page, 'out of the crate and back', async () => {
    await lift(page, old)
    await page.mouse.move(old.x - 30, 60, { steps: 10 })
    await rest(page)
    await page.mouse.up()
  })
  expect(await crated(page)).toEqual(inside)
  const target = await someBook(page)
  await expectSolid(page, 'out of the crate to a shelf', async () => {
    await lift(page, old)
    await page.mouse.move(target.x, target.y, { steps: 10 })
    await rest(page)
    await page.mouse.up()
  })
  expect(await idsOf(page)).toEqual(inside.map(({ itemId }) => itemId).filter((itemId) => itemId !== old.itemId))
  await expect(page.locator(`.mirror [data-item="${old.itemId}"]`)).toHaveCount(1)
})

test('the widest and the highest book in the view go into the crate and fall through its floor', async ({ page }) => {
  await openCrate(page, 1)
  for (const size of ['widthMm', 'heightMm'] as const) {
    const book = await page.evaluate((size) => {
      const { books, engine, openings } = window.room
      const sizeOf = (itemId: string) => engine.field.bookOf(itemId)?.[size] ?? 0
      const [largest] = books.filter(({ area, mode, top, bottom, thickness }) => area === 'bookcase' && mode === 'shelf' && thickness > 12 && top > openings.bookcase.top - 4 && bottom < openings.bookcase.bottom + 4).sort((a, b) => sizeOf(b.itemId) - sizeOf(a.itemId))
      return largest && { itemId: largest.itemId, size: sizeOf(largest.itemId), x: (largest.left + largest.right) / 2, y: (largest.top + largest.bottom) / 2 }
    }, size)
    if (!book) throw new Error('There is no book.')
    expect(book.size, size).toBeGreaterThan(size === 'widthMm' ? 168 : 240)
    const { x, y } = await overCrate(page)
    await expectSolid(page, `into the crate: ${size}`, async () => {
      await lift(page, book)
      await page.mouse.move(x, y, { steps: 10 })
      await rest(page)
      await page.mouse.up()
    })
    expect(await idsOf(page)).toContain(book.itemId)
    await press(page, 'crate-ring')
    await rest(page)
    await expectSolid(page, `the fall: ${size}`, () => press(page, 'crate-ring'))
    expect(await crated(page)).toEqual([])
  }
})

test('a full crate refuses a book, and the book goes back to its shelf', async ({ page }) => {
  await openCrate(page, 'full')
  const before = await crated(page)
  const book = await someBook(page)
  const { x, y } = await overCrate(page)
  await expectSolid(page, 'the crate refuses', async () => {
    await lift(page, book)
    await page.mouse.move(x, y, { steps: 10 })
    await expect.poll(async () => (await stateOf(page)).tag).toBe('No space for this book')
    await page.mouse.up()
  })
  await expect(announced(page)).toHaveText('The crate is full. Empty it, or take a book out.')
  expect(await crated(page)).toEqual(before)
  await expect(page.locator(`.mirror [data-item="${book.itemId}"]`)).toHaveCount(1)
  await expect.poll(async () => (await stateOf(page)).tag).toBe('Full')
})

test('the keyboard finds the crate as one stop, and does everything there', async ({ page }) => {
  await openCrate(page, 3, 0)
  const buttons = group(page).getByRole('button')
  await expect(group(page)).toHaveAttribute('aria-label', 'Crate for books to give away, 3 books')
  await expect(buttons).toHaveCount(4)
  await expect(group(page).locator('button[tabindex="0"]')).toHaveCount(1)
  const before = await crated(page)
  await expectSolid(page, 'only keys', async () => {
    await page.locator('[data-object="lamp"]').focus()
    for (let presses = 0; presses < 80 && !(await group(page).evaluate((element) => element.contains(document.activeElement))); presses++) await page.keyboard.press('Tab')
    await expect(buttons.first()).toBeFocused()
    await expect(buttons.first()).toHaveText(new RegExp(`^${at(before, 0).title.slice(0, 12)}.* From .+\\.$`))
    await page.keyboard.press('ArrowRight')
    await expect(buttons.nth(1)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(strip(page).getByRole('button', { name: /^Put it back on / })).toBeFocused()
    await rest(page)
    await page.keyboard.press('Escape')
    await expect(buttons.nth(1)).toBeFocused()
    await rest(page)
    // The hand takes the book, and Escape puts it back.
    await page.keyboard.press('Space')
    await page.waitForFunction(() => window.room.books.some(({ mode }) => mode === 'hand'))
    await rest(page)
    await page.keyboard.press('Escape')
    await rest(page)
    expect(await idsOf(page)).toEqual(before.map(({ itemId }) => itemId))
    await expect(buttons.nth(1)).toBeFocused()
    await page.keyboard.press('End')
    await expect(ring(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(ring(page)).toHaveText('Pull again to let 3 books fall. They are gone for good.')
    await rest(page)
    await expect(ring(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(group(page)).toHaveAttribute('aria-label', 'Crate for books to give away, empty')
    await expect(ring(page)).toBeFocused()
  })
  expect(await crated(page)).toEqual([])
})

test('the crate shows no titles after the reader left, and the books come back with the reader', async ({ page }) => {
  await openCrate(page, 'full')
  const before = await idsOf(page)
  await press(page, 'crate-ring')
  await rest(page)
  await expectSolid(page, 'the reader leaves', async () => {
    await page.evaluate(() => {
      window.desk.endSession()
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect.poll(() => page.evaluate(() => window.desk.isAway && window.room.books.length === 0 && !window.desk.isMoving)).toBe(true)
  })
  expect(await stateOf(page)).toMatchObject({ isShut: true, tag: 'Give away' })
  await expectSolid(page, 'the reader is back', async () => {
    await page.getByLabel('Password', { exact: true }).fill('art-library-demo')
    await page.keyboard.press('Enter')
    await expect.poll(() => idsOf(page)).toEqual(before)
  })
  expect(await stateOf(page)).toMatchObject({ isAtRest: true, tag: 'Full' })
})

test('Delete puts a book of a shelf into the crate, and the focus goes to the next book', async ({ page }) => {
  await openCrate(page, 2, 0)
  const book = page.locator('.mirror [data-item]').first()
  const itemId = await book.getAttribute('data-item')
  const next = await page.locator('.mirror [data-item]').nth(1).getAttribute('data-item')
  await book.focus()
  await page.keyboard.press('Space')
  await rest(page)
  await page.keyboard.press('Delete')
  await rest(page)
  expect(await idsOf(page)).toContain(itemId)
  await expect(page.locator(`[data-item="${String(next)}"]`)).toBeFocused()
})

for (const [width, height] of [[1150, 650], [820, 600], [1440, 900]] as const) {
  test(`with a full crate, nothing covers the spare label and the tag, and nothing draws, ${String(width)} × ${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openCrate(page, 'full')
    expect(await page.evaluate(() => window.room.coversOf('spareLabel'))).toEqual([])
    expect(await page.evaluate(() => window.room.coversOf('crate'))).toEqual([])
    // `coversOf` doesn't see the books. A raised book goes 60 mm higher.
    const books = await page.evaluate(() => {
      const spare = window.room.object('spare')
      if (!spare) throw new Error('There is no spare label.')
      const raised = 60 * window.room.engine.project(0, 0, 0).scale
      return window.room.books.filter((book) => book.mode === 'crate' && book.top - raised < spare.bottom && book.left < spare.right && book.right > spare.left).map(({ title }) => title)
    })
    expect(books, 'The books cover the spare label.').toEqual([])
    await expectStill(page)
  })
}

test('beside a full crate, the duster, a label, and the shelves of the cart touch nothing', async ({ page }) => {
  await openCrate(page, 'full')
  const book = await someBook(page)
  const { x, y } = await overCrate(page)
  await expectSolid(page, 'the duster', async () => {
    await press(page, 'duster')
    await page.mouse.move(x, y, { steps: 12 })
    await page.mouse.move(book.x, book.y, { steps: 12 })
    await rest(page)
    await page.keyboard.press('Escape')
  })
  await expectSolid(page, 'a label', async () => {
    const name = await page.locator('[data-object^="label "]').first().getAttribute('data-object')
    const label = await objectOf(page, name ?? '')
    await page.mouse.move(label.x, label.y)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 14 })
    await page.mouse.move(x, y + 90, { steps: 8 })
    await rest(page)
    await page.mouse.move(label.x, label.y, { steps: 14 })
    await page.mouse.up()
  })
  await expectSolid(page, 'the cart', async () => {
    const { left, right, top } = await page.evaluate(() => window.room.openings.cart)
    await page.mouse.move((left + right) / 2, top + 60)
    for (const way of [300, 300, -400]) {
      await page.mouse.wheel(0, way)
      await page.waitForTimeout(80)
    }
  })
})
