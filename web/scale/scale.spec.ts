import { expect, type Page } from '@playwright/test'
import type { RoomProbe } from '../src/world/testHook.ts'
import { test } from './silent.ts'

declare global {
  interface Window {
    room: RoomProbe
  }
}

const BOOKS = 2000
const CART_BOOKS = 150
/** A part of a millimeter, and a pixel on the screen. */
const TOLERANCE = 1

const WINDOWS = [
  [1150, 650], [1000, 600], [1300, 700], [1440, 900], [1920, 1080], [2560, 1100], [834, 1112], [390, 844],
] as const

/** For a frame that also draws the shadows. A frame without them has about a half. */
const MAX_DRAW_CALLS = 120
const MAX_TRIANGLES = 1_500_000
const MAX_TEXT_BYTES = 120_000_000

async function open(page: Page, books = BOOKS) {
  // The room must not need another server.
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  await page.goto(books > 0 ? `/?books=${String(books)}` : '/')
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

/** Waits until the canvas has the size of the window and draws no frames anymore, also on a slow machine. */
async function rest(page: Page) {
  await page.waitForTimeout(100)
  await page.evaluate(async () => {
    const isStill = () => {
      const canvas = document.querySelector('canvas')
      return canvas?.clientWidth === window.innerWidth && canvas.clientHeight === window.innerHeight && !window.room.isMoving
    }
    const start = performance.now()
    let frames = -1
    for (let still = 0; still < 10; ) {
      if (performance.now() - start > 90_000) throw new Error('The room never comes to rest.')
      await new Promise((resolve) => requestAnimationFrame(resolve))
      still = isStill() && window.room.frames === frames ? still + 1 : 0
      frames = window.room.frames
    }
  })
}

/** The books that overlap, that leave their board, or that have no text. */
function findProblems(page: Page) {
  return page.evaluate((tolerance) => {
    const { engine, books, openings } = window.room
    const { row, plank, space } = engine.room
    const problems: string[] = []
    const boards = new Map<string, typeof books>()
    for (const book of books) {
      const bay = engine.room.bays.findIndex(({ left, right }) => book.x >= left - tolerance && book.x <= right + tolerance)
      const key = [book.area, book.board, book.area === 'cart' ? 0 : bay].join()
      boards.set(key, [...(boards.get(key) ?? []), book])
      const area = book.area === 'cart' ? { left: engine.room.cart.boardLeft, right: engine.room.cart.boardLeft + engine.room.cart.boardWidth } : engine.room.bays[bay]
      const id = `${book.itemId} ${book.title.slice(0, 30)}`
      if (!area || book.x < area.left - tolerance || book.x + book.thickness > area.right + tolerance) problems.push(`${id} leaves its board.`)
      const top = book.area === 'cart' ? engine.cart.top : engine.room.opening.top
      const floor = top - (book.board + 1) * row + plank + window.room.scroll[book.area]
      if (Math.abs(book.y - floor) > tolerance) problems.push(`${id} doesn't stand on its board.`)
      if (book.height > space) problems.push(`${id} is higher than its board.`)
      if (!book.hasText) problems.push(`${id} has no text.`)
      const opening = openings[book.area]
      const isVisible = book.bottom <= opening.bottom + 2 && book.top >= opening.top - 2
      if (isVisible && (book.left < opening.left - 20 || book.right > opening.right + 20)) problems.push(`${id} leaves the furniture.`)
    }
    // The covers of two books next to each other don't share pixels, except for the perspective at their edges.
    for (const row of boards.values()) {
      row.sort((a, b) => a.left - b.left)
      row.forEach((book, index) => {
        const before = row[index - 1]
        if (before && before.lean === 0 && book.lean === 0 && book.left < before.right - 2) problems.push(`${book.title.slice(0, 30)} covers ${before.title.slice(0, 30)}.`)
      })
    }
    return [...problems, ...window.room.findCollisions(), ...window.room.findWideTexts().map((text) => `A text is too wide: ${text}`)].slice(0, 20)
  }, TOLERANCE)
}

const places = (page: Page) =>
  page.evaluate(() => window.room.books.map(({ itemId, area, board, x }) => [itemId, area, board, Math.round(x * 100)].join()).sort())

const item = (page: Page, title: string) => page.locator('.mirror [data-item]', { hasText: title }).first()

/** The middle of a book on the screen. */
async function pointOf(page: Page, title: string) {
  const point = await page.evaluate((text) => {
    const book = window.room.books.find((each) => each.title === text)
    return book && { x: (book.left + book.right) / 2, y: (book.top + book.bottom) / 2 }
  }, title)
  if (!point) throw new Error(`${title} isn't in the view.`)
  return point
}

const rowOf = (page: Page, title: string) =>
  page.evaluate((text) => {
    const button = [...document.querySelectorAll('.mirror [data-item]')].find((each) => each.textContent.startsWith(text))
    return button?.closest('section')?.getAttribute('aria-label') ?? null
  }, title)

test('all books stand on their boards, at each scroll position', async ({ page }) => {
  await open(page)
  const seen = new Set<string>()
  const labeled = new Set<string>()
  for (const area of ['bookcase', 'cart'] as const) {
    // Two boards are visible at the same time.
    for (let board = 0; ; board += 2) {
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
  expect(labeled.size).toBe(await page.locator('.mirror section').count() - 1)
})

test('no book of a hidden board is in front of the furniture, also while the books move', async ({ page }) => {
  // The books move already before the test can ask for them.
  await page.addInitScript(() => {
    const seen = { frames: 0, loose: [] as string[] }
    Object.assign(window, { seen })
    const look = () => {
      if ('room' in window) {
        const flying = window.room.books.filter((book) => book.mode === 'flight')
        if (flying.length > 0) seen.frames++
        for (const book of flying) if (book.isLoose) seen.loose.push(`${book.title.slice(0, 30)} ${String(book.board)}`)
      }
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await open(page)
  const seen = () => page.evaluate(() => {
    const { frames, loose } = Reflect.get(window, 'seen') as { frames: number; loose: string[] }
    return { hasFlights: frames > 0, loose: loose.slice(0, 5) }
  })
  expect(await seen()).toEqual({ hasFlights: true, loose: [] })
  // The long shelf has more boards than the view.
  await page.locator('[data-object="duster"]').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menu', { name: 'Sort the shelf The long shelf' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('[aria-live]')).toContainText('The long shelf is tidy.')
  await rest(page)
  expect(await seen()).toEqual({ hasFlights: true, loose: [] })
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

test('a screen with another pixel density gets a sharp picture, and no book moves', async ({ page, browserName }) => {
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

test('a reload and another window keep the place of each book', async ({ page }) => {
  await open(page)
  const before = await places(page)
  await page.setViewportSize({ width: 834, height: 1112 })
  await page.reload()
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  expect(await places(page)).toEqual(before)
})

test('the scene stays in its budgets and draws nothing at rest', async ({ page }) => {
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

test('the keyboard reaches, opens, and moves each book', async ({ page }) => {
  await open(page, 0)
  expect(await page.locator('.mirror [data-item]').count()).toBe(40)
  await page.keyboard.press('Tab')
  await expect(item(page, 'Dune')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(item(page, 'The Left Hand of Darkness')).toBeFocused()
  await page.keyboard.press('End')
  await expect(item(page, 'The Martian')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(item(page, 'Dune')).toBeFocused()

  await page.keyboard.press('Enter')
  const book = page.getByRole('dialog', { name: 'Dune' })
  await expect(book.getByRole('group', { name: 'Library card' })).toBeFocused()
  await expect(book).toHaveAttribute('data-ready', 'true')
  await page.keyboard.press('Tab')
  await expect(book.getByRole('button', { name: 'Put back' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(book.getByRole('group', { name: 'Library card' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(book).toHaveCount(0)
  await expect(item(page, 'Dune')).toBeFocused()
  await rest(page)
  expect(await findProblems(page)).toEqual([])

  const live = page.locator('[aria-live]')
  await page.keyboard.press('Space')
  await expect(live).toContainText('Dune over Other worlds, position 1 of 12')
  await page.keyboard.press('ArrowRight')
  await expect(live).toContainText('position 2 of 12')
  await page.keyboard.press('ArrowDown')
  await expect(live).toContainText('Dune over Classics')
  await page.keyboard.press('Escape')
  await expect(live).toContainText('Dune is back on Other worlds, position 1 of 12.')
  await rest(page)
  await expect(item(page, 'Dune')).toBeFocused()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await expect(live).toContainText(/Dune is on Classics, position \d+ of 15/)
  await rest(page)
  expect(await rowOf(page, 'Dune')).toBe('Classics, 15 books')
  await expect(item(page, 'Dune')).toBeFocused()
})

test('a click without a pointer opens a book', async ({ page }) => {
  await open(page, 0)
  await item(page, 'Hyperion').evaluate((button: HTMLElement) => {
    button.click()
  })
  await expect(page.getByRole('dialog', { name: 'Hyperion' })).toHaveAttribute('data-ready', 'true')
})

test('the text of the open book is on its pages at each size of the window', async ({ page }) => {
  await open(page, 0)
  const { x, y } = await pointOf(page, 'Foundation')
  await page.mouse.click(x, y)
  const book = page.getByRole('dialog', { name: 'Foundation' })
  await expect(book).toHaveAttribute('data-ready', 'true')
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const { card, title, tab, dialog, group } = await page.evaluate(() => {
      const boxOf = (selector: string) => {
        const { left, right, top, bottom } = document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect()
        return { left, right, top, bottom }
      }
      return { card: boxOf('.page-card'), title: boxOf('.page-title'), tab: boxOf('.page-tab'), dialog: boxOf('.page'), group: window.room.openBook }
    })
    const name = `${String(width)}x${String(height)}`
    expect(dialog.left >= -1 && dialog.right <= width + 1 && dialog.top >= -1 && dialog.bottom <= height + 1, name).toBe(true)
    if (!group) throw new Error('There is no open book.')
    // The fold of the 3D book, and the middle of the card on its page.
    expect(Math.abs(group.fold - (dialog.left + dialog.right) / 2), name).toBeLessThan(2)
    expect(Math.abs(group.top - dialog.top), name).toBeLessThan(2)
    expect(Math.abs((card.left + card.right) / 2 - (dialog.left + group.fold) / 2), name).toBeLessThan(2)
    expect(title.left >= group.fold - 2 && tab.right <= dialog.right + 1, name).toBe(true)
  }
})

test('a pointer carries a book to another shelf, and the cart refuses a book with reads', async ({ page }) => {
  await open(page, 0)
  const start = await pointOf(page, 'Neuromancer')
  const goal = await pointOf(page, 'Sapiens')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 4, start.y)
  expect(await page.evaluate(() => window.room.books.some((book) => book.mode === 'hand'))).toBe(false)
  await page.mouse.move(goal.x, goal.y, { steps: 12 })
  await page.waitForFunction(() => window.room.books.some((book) => book.mode === 'hand'))
  await page.mouse.up()
  await rest(page)
  expect(await rowOf(page, 'Neuromancer')).toBe('Ideas, 9 books')
  expect(await findProblems(page)).toEqual([])

  const read = await pointOf(page, 'Dune')
  const cart = await pointOf(page, 'The Road')
  await page.mouse.move(read.x, read.y)
  await page.mouse.down()
  await page.mouse.move(cart.x, cart.y, { steps: 12 })
  await expect(page.locator('[aria-live]')).toContainText('You have read this book')
  await page.mouse.up()
  await rest(page)
  expect(await rowOf(page, 'Dune')).toBe('Other worlds, 11 books')
  expect(await findProblems(page)).toEqual([])

  // The number of the pointer isn't the same in all browsers.
  await page.evaluate(() => {
    window.addEventListener('pointerdown', (event) => Object.assign(window, { pointerId: event.pointerId }), true)
  })
  // Each of these puts the book back.
  for (const cancel of ['Escape', 'blur', 'contextmenu', 'pointercancel']) {
    const { x, y } = await pointOf(page, 'Foundation')
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(goal.x, goal.y, { steps: 8 })
    await page.waitForFunction(() => window.room.books.some((book) => book.mode === 'hand'))
    if (cancel === 'Escape') await page.keyboard.press('Escape')
    else {
      await page.evaluate((name) => {
        const pointerId = Number(Reflect.get(window, 'pointerId'))
        window.dispatchEvent(name === 'pointercancel' ? new PointerEvent(name, { pointerId }) : new Event(name))
      }, cancel)
    }
    await page.mouse.up()
    await rest(page)
    expect(await rowOf(page, 'Foundation'), cancel).toBe('Other worlds, 11 books')
    expect(await findProblems(page), cancel).toEqual([])
  }
})

test('a finger scrolls with a swipe, and lifts a book after a long press', async ({ page }) => {
  await open(page)
  const book = await page.evaluate(() => {
    const { top, bottom } = window.room.openings.bookcase
    const found = window.room.books.find((each) => each.area === 'bookcase' && each.top > top && each.bottom < bottom && each.thickness > 15)
    return found && { x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
  })
  if (!book) throw new Error('There is no book.')
  const touch = (type: string, x: number, y: number) =>
    page.evaluate(
      ([type, x, y]) => {
        const target = document.querySelector('canvas')
        target?.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 }))
      },
      [type, x, y] as const,
    )
  await touch('pointerdown', book.x, book.y)
  for (let step = 1; step <= 10; step++) await touch('pointermove', book.x, book.y - step * 25)
  await touch('pointerup', book.x, book.y - 250)
  await rest(page)
  expect(await page.evaluate(() => window.room.scroll.bookcase)).toBeGreaterThan(100)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.evaluate(() => {
    window.room.scrollTo('bookcase', 0)
  })
  await rest(page)
  await touch('pointerdown', book.x, book.y)
  await page.waitForFunction(() => window.room.books.some((each) => each.mode === 'hand'))
  await touch('pointermove', book.x + 60, book.y)
  await touch('pointercancel', book.x + 60, book.y)
  await rest(page)
  expect(await page.evaluate(() => window.room.books.some((each) => each.mode === 'hand'))).toBe(false)
})

test('the lever and all other inputs stop on whole shelves', async ({ page }) => {
  await open(page)
  const shelf = () => page.evaluate(() => window.room.scroll.bookcase / window.room.scroll.row)
  const lever = page.getByRole('slider', { name: 'Lever of the bookcase' })
  const place = await page.evaluate(() => window.room.object('lever'))
  if (!place) throw new Error('There is no lever.')
  const x = (place.left + place.right) / 2

  await page.mouse.click(x, place.bottom - 14)
  await rest(page)
  expect(await shelf()).toBe(1)
  await expect(lever).toHaveAttribute('aria-valuenow', '2')
  await page.mouse.click(x, place.top + 6)
  await rest(page)
  expect(await shelf()).toBe(0)

  await page.mouse.move(x, place.y)
  await page.mouse.down()
  await page.mouse.move(x, place.y + 60, { steps: 4 })
  await page.waitForFunction(() => window.room.scroll.bookcase > 400)
  await page.mouse.up()
  await rest(page)
  expect(await shelf()).toBeGreaterThan(1)
  expect((await shelf()) % 1).toBe(0)

  await lever.focus()
  await page.keyboard.press('End')
  await rest(page)
  expect(await page.evaluate(() => window.room.scroll.bookcase === window.room.scroll.bookcaseLimit)).toBe(true)
  await page.keyboard.press('Home')
  await page.keyboard.press('PageDown')
  await rest(page)
  expect(await shelf()).toBe(2)
  await page.mouse.move(300, 300)
  for (let count = 0; count < 9; count++) await page.mouse.wheel(0, 77)
  await rest(page)
  expect(await shelf()).toBeGreaterThan(2)
  expect((await shelf()) % 1).toBe(0)
})

test('the duster sorts a shelf, and all books come to their boards', async ({ page }) => {
  await open(page)
  await page.locator('[data-object="duster"]').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu', { name: 'Sort the shelf Mixed' })).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menu', { name: 'Sort the shelf The long shelf' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Author' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator('[aria-live]')).toContainText('The long shelf is tidy.')
  await expect(page.locator('[data-object="duster"]')).toBeFocused()
  await rest(page)
  expect(await findProblems(page)).toEqual([])
})

test('the sounds play into a volume of 0, and the bell closes the audio', async ({ page }) => {
  await open(page, 0)
  const audio = () =>
    page.evaluate(() => {
      const contexts = Reflect.get(window, 'audioContexts') as AudioContext[]
      return { isSilent: Reflect.get(window, 'silent') === true, states: contexts.map((context) => context.state) }
    })
  expect(await audio()).toEqual({ isSilent: true, states: [] })
  const { x, y } = await page.evaluate(() => window.room.object('bell') ?? { x: 0, y: 0 })
  await page.mouse.click(x, y)
  const sounds = page.getByRole('switch', { name: 'Sounds' })
  await expect(sounds).not.toBeChecked()
  await expect.poll(async () => (await audio()).states.every((state) => state === 'closed')).toBe(true)
  await page.mouse.click(x, y)
  await expect(sounds).toBeChecked()
  await expect.poll(async () => (await audio()).states.length).toBeGreaterThan(0)
})

test('the lamp turns off, and the next visit remembers it', async ({ page }) => {
  await open(page, 0)
  const lamp = page.getByRole('switch', { name: 'Lamp' })
  await expect(lamp).toBeChecked()
  const { x, y } = await page.evaluate(() => window.room.object('lamp') ?? { x: 0, y: 0 })
  await page.mouse.click(x, y)
  await expect(lamp).not.toBeChecked()
  await rest(page)
  expect(await page.evaluate(() => window.room.isLampOn)).toBe(false)
  await page.reload()
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await expect(lamp).not.toBeChecked()
  await lamp.press('Enter')
  await expect(lamp).toBeChecked()
})

test('the room comes back after the graphics card stops', async ({ page }) => {
  await open(page, 0)
  const before = await places(page)
  await page.evaluate(() => {
    const extension = window.room.engine.renderer.getContext().getExtension('WEBGL_lose_context')
    Object.assign(window, { extension })
    extension?.loseContext()
  })
  await expect(page.locator('.mirror-visible')).toBeVisible()
  await page.evaluate(() => {
    const extension = Reflect.get(window, 'extension') as WEBGL_lose_context | null
    extension?.restoreContext()
  })
  await expect(page.locator('.mirror-visible')).toHaveCount(0)
  await page.waitForFunction(() => window.room.books.length > 0 && !window.room.isMoving)
  expect(await places(page)).toEqual(before)
})

test('without WebGL, the library is a list that opens its books', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (this: HTMLCanvasElement, ...values: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...values: unknown[]) {
      return values[0] === 'webgl2' ? null : original.apply(this, values)
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  await page.goto('/')
  const button = page.getByRole('button', { name: 'Hyperion by Dan Simmons' })
  await expect(button).toBeVisible()
  await button.click()
  const book = page.getByRole('dialog', { name: 'Hyperion' })
  await expect(book.getByText('Bantam Books')).toBeVisible()
  await book.getByRole('button', { name: 'Put back' }).click()
  await expect(book).toHaveCount(0)
})
