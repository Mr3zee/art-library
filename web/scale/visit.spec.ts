import { expect, type Page } from '@playwright/test'
import { findPaleWords, readSheet, turnLampOff } from './contrast.ts'
import { expectReady, findProblems, objectOf, openBook, pass, places, pointOf, press, rest, someBook, test } from './room.ts'
import { doorAt, goHome, goTo, heading, isHome, openHome, openWithHeldAnswers, refused, releaseAnswer, visit } from './visits.ts'
import { LEAST_SIZE, readSizes } from './words.ts'

/** The books of Mila. The friend hides the third one. */
const HIDDEN = 'The Little Prince'

/** All words of the mirror and of the papers. */
const wordsOf = (page: Page) => page.evaluate(() => document.querySelector('main')?.textContent ?? '')
/** The mirror with all its texts and attributes. */
const mirrorOf = (page: Page) => page.evaluate(() => document.querySelector('.mirror')?.outerHTML)
const libraryOf = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.mirror [data-row]')].map((row) => `${row.getAttribute('aria-label') ?? ''}: ${[...row.querySelectorAll('[data-item]')].map((book) => book.getAttribute('data-item')).join()}`))

test('a friend\'s room has the books of the friend, and nothing that changes them', async ({ page }) => {
  await openHome(page)
  await visit(page, 'mila', 'Mila Stern, mila@a.example')
  const objects = await page.evaluate(() => [...document.querySelectorAll('.mirror [data-object]')].map((each) => each.getAttribute('data-object')))
  expect(objects).toEqual(['lever', 'crank', 'lamp', 'bell', 'door-handle'])
  const books = page.locator('.mirror [data-item]')
  await expect(books).toHaveCount(7)
  for (const text of await books.allTextContents()) expect(text).toContain(', in the library of Mila Stern')
  expect(await findProblems(page)).toEqual([])
  // The things of the own room aren't in the scene.
  expect(await page.evaluate(() => {
    const { deskBell, duster, spareLabel, oldLabels, crate, note } = window.room.engine.objects
    return [deskBell, duster, spareLabel, oldLabels, crate, note].filter(({ group }) => group.parent !== null).length
  })).toBe(0)
  await expect(page.locator('.slip, .label-editor, .page, .catalog-card')).toHaveCount(0)
})

test('a friend\'s book opens, and no key and no drag changes the library', async ({ page }) => {
  await openHome(page)
  await visit(page, 'mila', 'Mila Stern, mila@a.example')
  const before = await libraryOf(page)
  const shown = await places(page)
  const { title } = await someBook(page)
  const book = await openBook(page, title)
  await expect(book).toContainText(`A note about ${title}.`)
  await expect(book.locator('input, textarea, select, [contenteditable], .page-free, .page-line-edit, .page-ribbon, .note-layer')).toHaveCount(0)
  await expect(book.getByRole('button')).toHaveText(['Put back'])
  for (const key of ['Enter', ' ', 'Delete', 'Backspace', 'a', '7', 'm', 'ArrowRight', 'Tab']) await page.keyboard.press(key)
  if (await page.locator('.page').count() > 0) await page.keyboard.press('Escape')
  await expect(page.locator('.page')).toHaveCount(0)
  await rest(page)
  await expect(heading(page, 'Mila Stern')).toBeAttached()

  // The keyboard lifts a book. Each key puts it back or does nothing.
  for (const key of ['Delete', 'Backspace', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Enter', ' ']) {
    await page.locator('.mirror [data-item]').first().focus()
    await page.keyboard.press(' ')
    await page.keyboard.press(key)
    await rest(page)
    if (await page.evaluate(() => window.room.books.some(({ mode }) => mode === 'hand'))) await page.keyboard.press('Escape')
    await rest(page)
  }
  // The pointer carries a book to another board, over the cart, and to the place of the crate.
  const { bookcase, cart } = await page.evaluate(() => window.room.openings)
  const targets = [
    { x: bookcase.left + (bookcase.right - bookcase.left) * 0.3, y: bookcase.top + 90 },
    { x: (cart.left + cart.right) / 2, y: (cart.top + cart.bottom) / 2 },
    { x: (bookcase.right + cart.left) / 2, y: bookcase.bottom + 10 },
  ]
  for (const target of targets) {
    const from = await pointOf(page, title)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(target.x, target.y, { steps: 6 })
    await page.mouse.up()
    await rest(page)
  }
  expect(await libraryOf(page)).toEqual(before)
  expect(await places(page)).toEqual(shown)
  await goHome(page)
})

test('nothing in a friend\'s room says that a book is hidden, that a line is crossed out, or that a private note exists', async ({ page }) => {
  await openHome(page)
  await visit(page, 'mila', 'Mila Stern, mila@a.example')
  const open = async () => {
    const words = await wordsOf(page)
    expect(words).not.toContain(HIDDEN)
    expect(words).not.toMatch(/hidden|private|only you|crossed|written? again|rub it out|2019/i)
  }
  await open()
  for (const { title } of await page.evaluate(() => window.room.books.map(({ title }) => ({ title })))) {
    expect(title).not.toBe(HIDDEN)
    await openBook(page, title)
    await open()
    expect(await page.evaluate(() => window.room.engine.pulled.note.group.children.length)).toBe(0)
    // Each book on Mila's shelf has a crossed-out read, opinion, and note (P-125).
    await expect(page.locator('.crossed, .crossed-fold, [data-crossed]')).toHaveCount(0)
    expect(await page.locator('.page-card .page-line').count()).toBeLessThan(2)
    await page.keyboard.press('Escape')
    await expect(page.locator('.page')).toHaveCount(0)
    await rest(page)
  }
  // The books stand next to each other, so no gap says that one is missing. The last one leans and needs space for its foot.
  const row = await page.evaluate(() => window.room.books.filter(({ area }) => area === 'bookcase').sort((a, b) => a.x - b.x).map(({ x, thickness, lean }) => ({ x, thickness, lean })))
  const gaps = row.flatMap(({ x, lean }, index) => {
    const last = row[index - 1]
    return last && lean === 0 ? [x - last.x - last.thickness] : []
  })
  expect(gaps.length).toBeGreaterThan(2)
  expect(Math.max(...gaps)).toBeLessThan(3)
})

test('the door opens as far as the library is loaded, and an early entry never moves a book', async ({ page }) => {
  await openWithHeldAnswers(page)
  await goTo(page, 'bea')
  // The door is shut before the first books come.
  await expect.poll(() => doorAt(page), { timeout: 30_000 }).toBe(0)
  await releaseAnswer(page)
  await expect(page.locator('[data-object="door-gap"]')).toBeAttached({ timeout: 30_000 })
  const seen: number[] = []
  const share = () => page.evaluate(() => {
    const [now = '0', all = '1'] = /([\d,]+) of ([\d,]+) books/.exec(document.querySelector('.mirror [role="status"]')?.textContent ?? '')?.slice(1).map((each) => each.replaceAll(',', '')) ?? []
    return Number(now) / Number(all)
  })
  for (let number = 0; number < 2; number++) {
    await expect.poll(async () => Math.abs(await doorAt(page) - await share())).toBeLessThan(0.002)
    seen.push(await share())
    const books = await page.locator('.mirror [data-item]').count()
    await releaseAnswer(page)
    await expect.poll(() => page.locator('.mirror [data-item]').count()).toBeGreaterThan(books)
  }
  expect(seen[0]).toBeGreaterThan(0.05)
  expect(seen[1]).toBeGreaterThan(Number(seen[0]))
  await press(page, 'door-gap')
  await expect.poll(() => doorAt(page)).toBe(1)
  // The reader can use the room now. The later pages don't move a book that is there. A page waits until the doors in front of its boards can turn.
  const standing = async () => {
    await expect.poll(() => page.evaluate(() => window.room.engine.hasWaitingChange)).toBe(false)
    return page.evaluate(() => Object.fromEntries(window.room.engine.field.places.map(({ book, area, board, x }) => [book.itemId, `${area} ${String(board)} ${x.toFixed(1)}`])))
  }
  let before = await standing()
  await page.evaluate(() => { window.room.watchCollisions() })
  while (await page.locator('.mirror [role="status"]').innerText() !== '') {
    const text = await page.locator('.mirror [role="status"]').innerText()
    await releaseAnswer(page)
    await expect(page.locator('.mirror [role="status"]')).not.toHaveText(text)
    const after = await standing()
    expect(Object.entries(before).filter(([id, place]) => after[id] !== place)).toEqual([])
    before = after
  }
  expect(Object.keys(before)).toHaveLength(2105)
  await rest(page)
  expect(await page.evaluate(() => window.room.stopCollisions()?.collisions.map(({ first, second, depth, phases }) => `${first} | ${second}: ${depth.toFixed(1)} mm (${phases})`))).toEqual([])
  expect(await findProblems(page)).toEqual([])
})

const REFUSALS = [
  { friend: 'lee', text: 'Nobody answers.', canTryAgain: true },
  { friend: 'max', text: 'This library is too large for a visit.', canTryAgain: false },
  { friend: 'ivo', text: 'This library is changing at the moment.', canTryAgain: true },
  { friend: 'uma', text: 'The lock of this library is being checked.', canTryAgain: true },
  { friend: 'zoe', text: '', canTryAgain: false },
  { friend: 'sam', text: '', canTryAgain: false },
  { friend: 'pia', text: '', canTryAgain: false },
]

test('the door stays shut and has the reason when a visit isn\'t possible', async ({ page }) => {
  test.slow()
  await openHome(page)
  const reasons = new Set<string>()
  for (const { friend, text, canTryAgain } of REFUSALS) {
    await goTo(page, friend)
    const note = page.getByRole('group', { name: 'Note on the door' })
    const reason = await refused(page)
    expect(reason).toContain(text)
    reasons.add(reason)
    await expect(note.getByRole('button', { name: 'Knock again' })).toHaveCount(Number(canTryAgain))
    await expect(note.getByRole('button').first(), friend).toBeFocused()
    expect(await findPaleWords(page, friend)).toEqual([])
    if (friend === 'lee') {
      // The answer comes after 120 ms, so a slow computer never sees the note without its reason. The page itself looks at each change.
      const isAsking = page.evaluate(() => new Promise<void>((resolve) => {
        const observer = new MutationObserver(() => {
          if (document.querySelector('.door-note [role="alert"]')) return
          observer.disconnect()
          resolve()
        })
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['role'] })
      }))
      await Promise.all([isAsking, note.getByRole('button', { name: 'Knock again' }).click()])
      await expect(note.getByRole('alert')).toContainText(text, { timeout: 30_000 })
      await rest(page)
    }
    await note.getByRole('button', { name: 'Take the card back' }).click()
    await isHome(page)
  }
  expect(reasons.size).toBe(REFUSALS.length)
})

test('at home, the room is as the reader left it', async ({ page }) => {
  await openHome(page, 'books=600')
  await page.evaluate(() => { window.room.engine.travels.bookcase.stepBy(3) })
  await rest(page)
  const { itemId } = await someBook(page)
  await page.locator(`.mirror [data-item="${itemId}"]`).focus()
  await rest(page)
  const state = async () => ({ mirror: await mirrorOf(page), places: await places(page), scroll: await page.evaluate(() => window.room.scroll), lamp: await page.evaluate(() => window.room.isLampOn), focus: await page.evaluate(() => document.activeElement?.getAttribute('data-item')) })
  const before = await state()
  expect(before.scroll.bookcase).toBeGreaterThan(0)
  await visit(page, 'mila', 'Mila Stern')
  await openBook(page, (await someBook(page)).title)
  // One key closes one thing: first the book, then the door.
  await page.keyboard.press('Escape')
  await expect(page.locator('.page')).toHaveCount(0)
  await goHome(page)
  expect(await state()).toEqual(before)
})

test('a book in the hand is in the hand again after a visit', async ({ page }) => {
  await openHome(page)
  await page.locator('.mirror [data-item]').nth(4).focus()
  await page.keyboard.press(' ')
  const held = () => page.evaluate(() => window.room.books.filter(({ mode }) => mode === 'hand').map(({ itemId, x, y }) => `${itemId} ${x.toFixed(0)} ${y.toFixed(0)}`))
  await rest(page)
  const before = await held()
  expect(before).toHaveLength(1)
  await visit(page, 'mila', 'Mila Stern')
  expect(await held()).toEqual([])
  await goHome(page)
  expect(await held()).toEqual(before)
})

test('after a visit nothing of the friend is left', async ({ page }) => {
  await openHome(page)
  // The first visit builds the door, and it stays. The first open book builds the parts for all books.
  await visit(page, 'mila', 'Mila Stern')
  await openBook(page, (await someBook(page)).title)
  await page.keyboard.press('Escape')
  await expect(page.locator('.page')).toHaveCount(0)
  await goHome(page)
  const ownCovers = await page.evaluate(() => window.room.engine.covers.urls)
  const own = await page.evaluate(() => ({ textures: window.room.stats.textures, geometries: window.room.stats.geometries }))
  await visit(page, 'mila', 'Mila Stern')
  const ids = await page.evaluate(() => window.room.books.map(({ itemId }) => itemId))
  const covers = await page.evaluate(() => window.room.engine.covers.urls)
  const { title } = await someBook(page)
  await openBook(page, title)
  await page.keyboard.press('Escape')
  await expect(page.locator('.page')).toHaveCount(0)
  await goHome(page)
  const theirCovers = covers.filter((url) => !ownCovers.includes(url))
  expect(theirCovers.length).toBeGreaterThan(0)
  const left = await page.evaluate(([ids, theirCovers]) => {
    const { engine } = window.room
    const isTheirs = (id: string) => ids.includes(id)
    return {
      dom: ids.filter((id) => document.documentElement.outerHTML.includes(id)),
      books: engine.field.places.filter(({ book }) => isTheirs(book.itemId)).length,
      texts: engine.atlas.books.filter(({ itemId }) => isTheirs(itemId)).length,
      covers: engine.covers.urls.filter((url) => theirCovers.includes(url)),
      ink: window.room.hasPagePicture,
      extras: [...engine.extras.keys()].sort(),
    }
  }, [ids, theirCovers] as const)
  // The brass key belongs to the own desk, because the reader of the demo is an administrator. The figures of the rooms and their shutter are of this desk too.
  expect(left).toEqual({ dom: [], books: 0, texts: 0, covers: [], ink: false, extras: ['door', 'keeper', 'rooms', 'shutter'] })
  expect(await wordsOf(page)).not.toMatch(/Mila|mila@/)
  await expect.poll(() => page.evaluate(() => ({ textures: window.room.stats.textures, geometries: window.room.stats.geometries }))).toEqual(own)
})

test('a friend\'s room draws no frame while nothing moves', async ({ page }) => {
  await openHome(page)
  await visit(page, 'mila', 'Mila Stern')
  const frames = await page.evaluate(() => window.room.frames)
  await pass(page, 10_000)
  expect(await page.evaluate(() => window.room.frames)).toBe(frames)
})

test('nothing goes through another thing during a complete visit', async ({ page }) => {
  test.slow()
  // All boards of the own bookcase have books, and the one of the friend has doors at these places.
  await openHome(page, 'books=600')
  const watch = async (name: string, action: () => Promise<unknown>) => {
    await page.evaluate(() => { window.room.watchCollisions() })
    await action()
    await rest(page)
    const report = await page.evaluate(() => window.room.stopCollisions())
    expect(report?.samples, name).toBeGreaterThan(20)
    expect.soft(report?.collisions.map(({ first, second, depth, phases, place }) => `${first} | ${second}: ${depth.toFixed(1)} mm (${phases}) near ${place.join()}`), name).toEqual([])
  }
  await page.locator('.mirror [data-item]').nth(4).focus()
  await page.keyboard.press(' ')
  await rest(page)
  await watch('to the friend, with a book in the hand and a pull of the lamp', async () => {
    await press(page, 'lamp')
    await visit(page, 'kim', 'Kim')
  })
  await watch('a book opens and goes back', async () => {
    await openBook(page, (await someBook(page)).title)
    await page.keyboard.press('Escape')
    await expect(page.locator('.page')).toHaveCount(0)
  })
  await watch('home', () => goHome(page))
  await page.keyboard.press('Escape')
  await rest(page)
  await watch('a refused visit', async () => {
    await goTo(page, 'lee')
    await refused(page)
    await page.getByRole('button', { name: 'Take the card back' }).click()
    await isHome(page)
  })
})

test('a pull of the door edge goes home, and the end of the friendship closes the room', async ({ page }) => {
  await openHome(page)
  await visit(page, 'mila', 'Mila Stern')
  const { x, y } = await objectOf(page, 'door-handle')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 40, y, { steps: 4 })
  await expect.poll(() => doorAt(page)).toBeLessThan(0.99)
  // The hand lets it go too early, so the door goes back to the edge.
  await page.mouse.up()
  await expect.poll(() => doorAt(page)).toBe(1)
  await expect(heading(page, 'Mila Stern')).toBeAttached()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 300, y, { steps: 8 })
  await page.mouse.up()
  await isHome(page)
  expect(await wordsOf(page)).not.toContain('Mila')

  await visit(page, 'kim', 'Kim')
  await openBook(page, (await someBook(page)).title)
  await page.evaluate(() => {
    window.room.endFriendship('kim@b.example')
    window.dispatchEvent(new Event('focus'))
  })
  await refused(page)
  expect(await doorAt(page)).toBe(0)
  await expect(page.locator('.page')).toHaveCount(0)
  await page.getByRole('button', { name: 'Take the card back' }).click()
  await isHome(page)
})

test('at night, all words in a friend\'s room are readable', async ({ page }) => {
  await openHome(page)
  await turnLampOff(page)
  await visit(page, 'mila', 'Mila Stern')
  expect(await page.evaluate(() => window.room.isLampOn)).toBe(false)
  const book = await openBook(page, (await someBook(page)).title)
  await expectReady(page, book)
  expect(await findPaleWords(page, 'the open book')).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.locator('.page')).toHaveCount(0)
  await goHome(page)
  await goTo(page, 'lee')
  await refused(page)
  expect(await findPaleWords(page, 'the door')).toEqual([])
})

/** The front of the card with the name of the friend: its place on the window, and its smallest letters in CSS pixels. */
const nameCard = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const card = engine.extras.get('name card')
  if (!card || !('plan' in card)) throw new Error('There is no card.')
  const { width, height, name, address, statusY } = card.plan as { width: number; height: number; name: { size: number }; address: { size: number }; statusY: number | null }
  const { x, y, z } = card.group.position
  const upper = engine.project(x - width / 2, y + height, z)
  const lower = engine.project(x + width / 2, y, z)
  return {
    clip: { x: upper.x + 6, y: upper.y + 4, width: lower.x - upper.x - 12, height: lower.y - upper.y - 8 },
    hasStatus: statusY !== null,
    least: Math.min(name.size, address.size) * upper.scale,
  }
})

for (const [width, height] of [[1150, 650], [820, 600]] as const) {
  test.describe(`at ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 2 })
    test(`all words of a visit are large and dark enough by day and at night, ${String(width)}x${String(height)}`, async ({ page }) => {
      await openHome(page)
      for (const light of ['day', 'night']) {
        if (light === 'night') {
          // In a small window, the lamp is beside the view.
          await page.setViewportSize({ width: 1150, height: 650 })
          await rest(page)
          await turnLampOff(page)
          await page.setViewportSize({ width, height })
          await rest(page)
        }
        const small: string[] = []
        const look = async (name: string) => {
          const words = await readSizes(page)
          expect(words.length, name).toBeGreaterThan(0)
          for (const { text, size } of words) if (size < LEAST_SIZE - 0.05) small.push(`${name}: "${text}" has ${size.toFixed(1)} px`)
          expect.soft(await findPaleWords(page, `${name}, ${light}`)).toEqual([])
        }
        await goTo(page, 'lee')
        await refused(page)
        await look('the shut door')
        await goHome(page)
        await visit(page, 'mila', 'Mila Stern')
        const { clip, least } = await nameCard(page)
        expect(clip.y).toBeGreaterThan(0)
        expect.soft(least, 'the name card').toBeGreaterThanOrEqual(LEAST_SIZE)
        const { contrast } = await readSheet(page, clip)
        if (process.env['CONTRAST_LOG']) console.log(`name card, ${light}: ${contrast.toFixed(1)}, ${least.toFixed(1)} px`)
        expect.soft(contrast, `the name card, ${light}`).toBeGreaterThan(4.5)
        await expectReady(page, await openBook(page, (await someBook(page)).title))
        await look('the open book')
        await page.keyboard.press('Escape')
        await expect(page.locator('.page')).toHaveCount(0)
        await rest(page)
        await goHome(page)
        expect.soft(small).toEqual([])
      }
    })
  })
}

test('the rows of a large library come into the mirror in parts, and at home the same book has the focus', async ({ page }) => {
  await openHome(page, 'books=2000')
  const books = page.locator('.mirror [data-item]')
  const own = await books.count()
  const last = page.locator(`.mirror [data-item="${(await someBook(page)).itemId}"]`)
  await last.focus()
  await page.evaluate(() => {
    const parts: number[][] = []
    // React makes all changes of one commit together, so one call has the rows of one part.
    new MutationObserver((changes) => {
      const rows = changes.flatMap(({ addedNodes }) => [...addedNodes]).flatMap((node) => (node instanceof Element ? [...(node.matches('[data-row]') ? [node] : node.querySelectorAll('[data-row]'))] : []))
      if (rows.length > 0) parts.push(rows.map((row) => row.querySelectorAll('[data-item]').length))
    }).observe(document.querySelector('main') ?? document.body, { childList: true, subtree: true })
    Object.assign(window, { parts })
  })
  await visit(page, 'bea', 'Bea')
  await expect(books).toHaveCount(2105)
  await goHome(page)
  await expect(books).toHaveCount(own)
  await expect(last).toBeFocused()
  const parts = await page.evaluate(() => (window as unknown as { parts: number[][] }).parts)
  expect(parts.length).toBeGreaterThan(2)
  // A part has at most 100 books, or one row.
  for (const rows of parts) if (rows.length > 1) expect(rows.reduce((sum, count) => sum + count, 0)).toBeLessThanOrEqual(100)
})

test('the pages of a large library never draw all titles again in one frame', async ({ page }) => {
  // The own library is small, so the friend needs another texture. Each page arrives on its own, and the fourth one fills more boards than the first.
  await openHome(page, 'delay=900')
  await page.evaluate(() => {
    const { atlas } = window.room.engine
    const work = { complete: 0, textures: 0, arrangements: 0 }
    const [paint, prepare] = [atlas.paint.bind(atlas), atlas.prepare.bind(atlas)]
    atlas.paint = (seconds) => {
      if (seconds === Infinity) work.complete++
      return paint(seconds)
    }
    atlas.prepare = (...values) => {
      const isNew = prepare(...values)
      work.arrangements++
      if (isNew) work.textures++
      return isNew
    }
    Object.assign(window, { work })
  })
  await visit(page, 'bea', 'Bea')
  const { complete, textures, arrangements } = await page.evaluate(() => (window as unknown as { work: { complete: number; textures: number; arrangements: number } }).work)
  expect(arrangements).toBeGreaterThan(3)
  expect(complete).toBe(0)
  expect(textures).toBe(1)
})

test('behind the shut door, the labels and the doors of the shelves start at their places', async ({ page }) => {
  await openHome(page, 'books=600')
  await page.evaluate(() => {
    const { engine } = window.room
    const moving: string[] = []
    let isNew = false
    const [change, arrange] = [engine.changeLibrary.bind(engine), engine.arrange.bind(engine)]
    let last = 0
    engine.changeLibrary = (isFriend, number, isGrowing) => {
      if (number !== last) isNew = true
      last = number
      change(isFriend, number, isGrowing)
    }
    engine.arrange = (view) => {
      arrange(view)
      if (!isNew) return
      isNew = false
      const { labels, doors } = engine.objects
      moving.push(`labels ${String(labels.isInWay || labels.isWaiting)}, doors ${String(doors.isInWay)}`)
    }
    Object.assign(window, { moving })
  })
  await visit(page, 'kim', 'Kim')
  await goHome(page)
  expect(await page.evaluate(() => (window as unknown as { moving: string[] }).moving)).toEqual(Array(2).fill('labels false, doors false'))
})

test('Backspace never leaves the page during a visit', async ({ page }) => {
  // The browser has a page to go back to.
  await page.goto('/?books=10')
  await openHome(page)
  const url = page.url()
  const press = async () => {
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur() })
    await page.keyboard.press('Backspace')
    await rest(page)
    expect(page.url()).toBe(url)
  }
  await goTo(page, 'lee')
  await refused(page)
  await press()
  await expect(page.getByRole('group', { name: 'Note on the door' })).toBeAttached()
  await goHome(page)
  await visit(page, 'mila', 'Mila Stern')
  await press()
  await openBook(page, (await someBook(page)).title)
  await press()
  await expect(heading(page, 'Mila Stern')).toBeAttached()
})

test('a closed book of a friend has the focus, and the visit leaves no focus behind', async ({ page }) => {
  await openHome(page)
  const own = page.locator(`.mirror [data-item="${(await someBook(page)).itemId}"]`)
  await own.focus()
  await visit(page, 'mila', 'Mila Stern')
  const { itemId, title } = await someBook(page)
  await openBook(page, title)
  await page.keyboard.press('Escape')
  await expect(page.locator('.page')).toHaveCount(0)
  await rest(page)
  await expect(page.locator(`.mirror [data-item="${itemId}"]`)).toBeFocused()
  // The reader leaves while the book is still on its way back.
  await openBook(page, title)
  await page.keyboard.press('Escape')
  await expect(page.locator('.page')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await isHome(page)
  await expect(own).toBeFocused()
  // Nothing takes the focus from a button that the reader goes to now.
  await page.locator('.mirror [data-object="lamp"]').focus()
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(page.locator('.mirror [data-object="lamp"]')).toBeFocused()
})
