import { expect } from '@playwright/test'
import { within } from '../scripts/limits.ts'
import { ALONE, BOOKS, CART_BOOKS, expectStill, findProblems, IS_FULL, lift, NIGHTLY, open, places, rest, someBook, test, WINDOWS } from './room.ts'

/** For a frame that also draws the shadows. A frame without them has about a half. */
const MAX_DRAW_CALLS = 130
const MAX_TRIANGLES = 1_500_000
const MAX_TEXT_BYTES = 120_000_000

test('all books stand on their boards, at each scroll position', async ({ page }) => {
  await open(page)
  const seen = new Set<string>()
  const labeled = new Set<string>()
  for (const area of ['bookcase', 'cart'] as const) {
    // Two boards are visible at the same time, and one more at each end is ready.
    for (let board = 0; ; board += IS_FULL ? 2 : 4) {
      const isLast = await page.evaluate(
        ([area, board]) => {
          const { scroll } = window.room
          const limit = area === 'cart' ? scroll.cartLimit : scroll.bookcaseLimit
          window.room.scrollTo(area, board * scroll.row)
          return board * scroll.row >= limit
        },
        [area, board] as const,
      )
      await page.waitForFunction(() => window.room.books.every((book) => book.hasText))
      expect(await findProblems(page), `${area}, board ${String(board)}`).toEqual([])
      const { ids, labels } = await page.evaluate(() => {
        const { books, labels, openings } = window.room
        const { top, bottom } = openings.bookcase
        return {
          ids: books.map((book) => book.itemId),
          labels: labels.filter((label) => label.top > top - 2 && label.bottom < bottom + 40).map((label) => label.key.split(' ')[0] ?? ''),
        }
      })
      for (const id of ids) seen.add(id)
      for (const label of labels) labeled.add(label)
      if (isLast) break
    }
  }
  expect(seen.size).toBe(BOOKS + CART_BOOKS)
  if (IS_FULL) expect(labeled.size).toBe(await page.locator('.mirror section').count() - 1)
})

test.describe('with enough pixels to compare', () => {
  // With the density of the other tests in the CI, one pixel is wider than the edge of a board.
  if (process.env['CI']) test.use({ deviceScaleFactor: 0.5 })

  test('no book of a hidden board is in front of the furniture, also while the books move', async ({ page }) => {
    // The books move already before the test can ask for them.
    await page.addInitScript(() => {
      const seen = { books: 0, pixels: 0, count: 0, before: new Map<string, number>() }
      Object.assign(window, { seen })
      const look = () => {
        // The test draws the frame two times more and compares the pixels, so it doesn't do this for each one.
        if ('room' in window && seen.count++ % 5 === 0) {
          const { books, pixels } = window.room.comparePixels(seen.before)
          seen.books = Math.max(seen.books, books)
          seen.pixels = Math.max(seen.pixels, pixels)
        }
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    await open(page)
    const seen = () => page.evaluate(() => {
      const { books, pixels } = Reflect.get(window, 'seen') as { books: number; pixels: number }
      return { books, pixels }
    })
    expect((await seen()).pixels).toBe(0)
    // The long shelf has more boards than the view.
    await page.locator('[data-object="duster"]').focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('menu', { name: 'Sort the shelf The long shelf' })).toBeVisible()
    await rest(page)
    await page.evaluate(() => {
      Object.assign(Reflect.get(window, 'seen') as object, { before: window.room.boards })
    })
    await page.keyboard.press('Enter')
    await expect(page.locator('[aria-live]')).toContainText('The long shelf is tidy.')
    await rest(page)
    const { books, pixels } = await seen()
    expect(books).toBeGreaterThan(0)
    expect(pixels).toBe(0)
    expect(await findProblems(page)).toEqual([])
  })
})

test('a new size of the window moves only the camera', async ({ page }) => {
  await open(page)
  const before = await places(page)
  const builds = await page.evaluate(() => window.room.stats.builds)
  await page.evaluate(() => {
    const context = window.room.engine.renderer.getContext() as WebGL2RenderingContext
    Object.assign(window, { uploads: 0 })
    // The contents of a picture. A slow machine can get a smaller picture of the shadows, which has none.
    for (const name of ['texSubImage2D', 'generateMipmap'] as const) {
      const original = (context[name] as (...values: unknown[]) => void).bind(context)
      Object.assign(context, {
        [name]: (...values: unknown[]) => {
          Object.assign(window, { uploads: Number(Reflect.get(window, 'uploads')) + 1 })
          original(...values)
        },
      })
    }
  })
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const name = `${String(width)}x${String(height)}`
    expect(await places(page), name).toEqual(before)
    expect(await findProblems(page), name).toEqual([])
    // The cable of the lamp goes to the ceiling above the view.
    const { openings, bays, objects, canPan } = await page.evaluate(() => ({
      openings: window.room.openings,
      bays: window.room.bays,
      objects: ['lamp', 'bell', 'duster', 'lever', 'cart-lever'].map((each) => {
        const box = window.room.object(each)
        return box && { ...box, top: Math.max(0, box.top) }
      }),
      canPan: window.room.engine.rig.canPan,
    }))
    const isInside = (box: { left: number; right: number; top: number; bottom: number } | null | undefined) =>
      !!box && box.left >= -1 && box.right <= width + 1 && box.top >= -1 && box.bottom <= height + 1
    if (canPan) expect(bays.some(isInside), name).toBe(true)
    else {
      expect(isInside(openings.bookcase) && isInside(openings.cart), name).toBe(true)
      expect(objects.every(isInside), name).toBe(true)
    }
  }
  expect(await page.evaluate(() => Number(Reflect.get(window, 'uploads')))).toBe(0)
  expect(await page.evaluate(() => window.room.stats.builds)).toBe(builds)
})

test('a screen with another pixel density gets a sharp picture, and no book moves', { tag: NIGHTLY }, async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can change the density of an open page.')
  test.skip(Boolean(process.env['CI']), 'Without a graphics card, the quality control can choose the low density.')
  await open(page, 0)
  const before = await places(page)
  const session = await page.context().newCDPSession(page)
  for (const density of [2, 1]) {
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1150, height: 650, deviceScaleFactor: density, mobile: false })
    await page.mouse.move(500 + density, 20)
    await page.waitForFunction((width) => document.querySelector('canvas')?.width === width, 1150 * density)
    await rest(page)
    expect(await places(page)).toEqual(before)
    expect(await findProblems(page)).toEqual([])
  }
})

test('a reload and another window keep the place of each book', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  const before = await places(page)
  await page.setViewportSize({ width: 834, height: 1112 })
  await page.reload()
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await rest(page)
  expect(await places(page)).toEqual(before)
})

test('the scene stays in its budgets and draws nothing at rest', { tag: ALONE }, async ({ page }) => {
  await open(page)
  const atRest = await page.evaluate(() => window.room.stats)
  expect(atRest.drawCalls).toBeLessThan(MAX_DRAW_CALLS)
  const frames = await page.evaluate(() => window.room.frames)
  await page.waitForTimeout(4000)
  expect(await page.evaluate(() => window.room.frames)).toBe(frames)
  // The page around the canvas has no motion either. The first picture of the room has one.
  expect(await page.evaluate(() => document.getAnimations().filter((each) => each.playState === 'running').length)).toBe(0)

  // A pointer that stays on one book costs no frames either.
  const book = await page.evaluate(() => window.room.books.filter((each) => each.area === 'bookcase').sort((a, b) => b.thickness - a.thickness)[0])
  if (!book) throw new Error('There is no book.')
  const [x, y] = [(book.left + book.right) / 2, (book.top + book.bottom) / 2]
  await page.mouse.move(x, y)
  await rest(page)
  const hovered = await page.evaluate(() => window.room.frames)
  for (let step = 0; step < 30; step++) await page.mouse.move(x + (step % 3), y + step)
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => window.room.frames)).toBe(hovered)

  const most = await page.evaluate(async () => {
    const most = { drawCalls: 0, triangles: 0, textBytes: 0 }
    for (let step = 0; step < 40; step++) {
      window.room.engine.travels.bookcase.stepBy(1)
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const { stats } = window.room
      for (const key of ['drawCalls', 'triangles', 'textBytes'] as const) most[key] = Math.max(most[key], stats[key])
    }
    return most
  })
  expect(most.drawCalls).toBeLessThan(MAX_DRAW_CALLS)
  expect(most.triangles).toBeLessThan(MAX_TRIANGLES)
  expect(most.textBytes).toBeLessThan(MAX_TEXT_BYTES)
})

test('a book that goes two boards down moves the other books in one motion, and nothing moves without the user', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  const book = await someBook(page)
  const goal = await someBook(page, 'bookcase', 1)
  const before = await places(page)
  await page.evaluate(() => {
    const jumps: string[] = []
    Object.assign(window, { jumps })
    let last = new Map<string, { x: number; y: number; z: number }>()
    let time = performance.now()
    const look = () => {
      const now = performance.now()
      const books = window.room.books.filter(({ mode, isAway }) => mode !== 'hand' && !isAway)
      for (const { itemId, title, x, y, z } of books) {
        const old = last.get(itemId)
        // The fastest flight needs about a half of this speed. After a slow frame, the browser runs the next one early.
        if (old && Math.hypot(x - old.x, y - old.y, z - old.z) > 30 + Math.max(16, now - time) * 5) jumps.push(title.slice(0, 30))
      }
      last = new Map(books.map((each) => [each.itemId, each]))
      time = now
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await lift(page, book)
  await page.mouse.move(goal.x, goal.y, { steps: 10 })
  await page.mouse.up()
  await rest(page)
  expect(await page.evaluate(() => Reflect.get(window, 'jumps') as string[])).toEqual([])
  expect(await findProblems(page)).toEqual([])
  const after = await places(page)
  expect(after).not.toEqual(before)
  await page.waitForTimeout(1500)
  expect(await places(page)).toEqual(after)
})

test.describe('on a screen with two pixels for one', () => {
  test.use({ deviceScaleFactor: 2 })
  test('the room at rest is sharp also on a slow computer, and it draws nothing', { tag: [NIGHTLY, ALONE] }, async ({ page }) => {
    await open(page)
    const textures = await page.evaluate(() => window.room.stats.textures)
    const full = await page.evaluate(() => window.room.sharpness)
    expect(full).toEqual({ ratio: 2, shadow: 2048 })
    await page.evaluate(() => {
      const { engine } = window.room
      const ratios: number[] = []
      Object.assign(window, { ratios })
      const draw = engine.renderer.render.bind(engine.renderer)
      engine.renderer.render = (...values: Parameters<typeof draw>) => {
        draw(...values)
        const ratio = engine.renderer.getPixelRatio()
        if (ratios.at(-1) !== ratio) ratios.push(ratio)
      }
      window.room.slowDown()
      engine.travels.bookcase.stepBy(1)
    })
    await page.waitForFunction(() => !window.room.isMoving && window.room.sharpness.ratio === 2 && (Reflect.get(window, 'ratios') as number[]).length > 1, null, { timeout: within(30_000, 40) })
    await expectStill(page)
    expect(await page.evaluate(() => window.room.sharpness)).toEqual(full)
    // One change for the motion and one for the rest.
    expect((await page.evaluate(() => Reflect.get(window, 'ratios') as number[])).slice(-2)).toEqual([1, 2])
    const frames = await page.evaluate(() => window.room.frames)
    await page.waitForTimeout(3000)
    expect(await page.evaluate(() => window.room.frames)).toBe(frames)
    expect(await page.evaluate(() => window.room.stats.textures)).toBeLessThanOrEqual(textures)
  })
})
