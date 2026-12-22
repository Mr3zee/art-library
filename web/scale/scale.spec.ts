import { expect, test, type Page } from '@playwright/test'

const BOOKS = 2000
const CART_BOOKS = 150
/** The rounding of the layout and of the perspective, in pixels. */
const TOLERANCE = 1.5
/** For a screen with four boards and three bays. The number doesn't depend on the number of books. */
const MAX_ELEMENTS = 6000
/** The budget is 33 ms on a normal computer. A machine of the CI has no graphics card. */
const MAX_MEDIAN_FRAME_MS = 100

const viewports = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 834, height: 1112 },
]

for (const viewport of viewports) {
  test.describe(`${String(viewport.width)}x${String(viewport.height)}`, () => {
    test.use({ viewport })

    test('the visuals hold in the whole bookcase and on the cart', async ({ page }) => {
      await open(page)
      const books = await scrollThrough(page, '.bookcase-scroller')
      expect(books.problems).toEqual([])
      expect(books.seen).toBe(BOOKS)
      expect(books.rowsWithoutLabel).toEqual([])
      expect(books.maxElements).toBeLessThan(MAX_ELEMENTS)

      const cart = await scrollThrough(page, '.cart-boards')
      expect(cart.problems).toEqual([])
      expect(cart.seen).toBe(CART_BOOKS)
    })
  })
}

test('scrolling again and again adds no elements', async ({ page }) => {
  await open(page)
  const count = () => page.evaluate(() => document.querySelectorAll('*').length)
  const before = await count()
  for (let round = 0; round < 5; round++) {
    await page.evaluate(async () => {
      const scroller = document.querySelector('.bookcase-scroller')
      if (!scroller) throw new Error('There is no bookcase.')
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
      for (let top = 0; top < scroller.scrollHeight; top += 700) {
        scroller.scrollTop = top
        await frame()
      }
      scroller.scrollTop = 0
      await frame()
      await frame()
    })
  }
  expect(Math.abs((await count()) - before)).toBeLessThan(50)
})

test('the keyboard reaches books that are not in the DOM', async ({ page }) => {
  await open(page)
  const label = () => page.evaluate(() => document.activeElement?.closest('.book-row')?.getAttribute('aria-label'))
  const position = () =>
    page.evaluate(() => document.activeElement?.closest('[aria-posinset]')?.getAttribute('aria-posinset'))
  const isVisible = () =>
    page.evaluate(() => {
      const scroller = document.querySelector('.bookcase-scroller')?.getBoundingClientRect()
      const book = document.activeElement?.querySelector('.spine')?.getBoundingClientRect()
      return !!scroller && !!book && book.bottom > scroller.top && book.top < scroller.bottom
    })

  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect.poll(label).toContain('The long shelf')
  await page.keyboard.press('End')
  await expect.poll(position).toBe('800')
  expect(await isVisible()).toBe(true)
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => Number(await position())).toBeLessThan(800)
  await page.keyboard.press('Home')
  await expect.poll(position).toBe('1')
  expect(await isVisible()).toBe(true)
  // The next row with books is far below.
  await page.keyboard.press('Tab')
  await expect.poll(label).toContain('One book')
  await expect.poll(position).toBe('1')
  expect(await isVisible()).toBe(true)
})

test('a tidy-up of the long shelf ends with all books in their places', async ({ page }) => {
  await open(page)
  await page.locator('.duster-handle').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menu', { name: 'Sort the shelf The long shelf' })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
  // The focus on the duster and on its tags must not scroll the room.
  await page.locator('.duster-handle').evaluate((handle) => {
    handle.scrollIntoView({ block: 'end' })
  })
  expect(await page.locator('.room').evaluate((room) => room.scrollTop)).toBe(0)
  expect(await page.locator('.shelf-book').count()).toBeLessThan(400)
  await page.waitForTimeout(4000)
  const { problems, seen } = await scrollThrough(page, '.bookcase-scroller')
  expect(problems).toEqual([])
  expect(seen).toBe(BOOKS)
})

test('the frames are fast enough', async ({ page }) => {
  await open(page)
  const median = await page.evaluate(async () => {
    const scroller = document.querySelector('.bookcase-scroller')
    if (!scroller) throw new Error('There is no bookcase.')
    const times: number[] = []
    let last = performance.now()
    for (let step = 0; step < 120; step++) {
      scroller.scrollTop += 40
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const now = performance.now()
      times.push(now - last)
      last = now
    }
    return times.sort((a, b) => a - b)[60] ?? 0
  })
  expect(median).toBeLessThan(MAX_MEDIAN_FRAME_MS)
})

async function open(page: Page) {
  // The room must not need another server.
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  await page.goto(`/?books=${String(BOOKS)}`)
  await page.locator('.shelf-book').first().waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(1000)
}

interface Findings {
  problems: string[]
  seen: number
  rowsWithoutLabel: string[]
  maxElements: number
}

/** Scrolls from the top to the bottom and checks the geometry of all books that come into view. */
function scrollThrough(page: Page, selector: string): Promise<Findings> {
  return page.evaluate(
    async ({ selector, tolerance }) => {
      const scroller = document.querySelector<HTMLElement>(selector)
      if (!scroller) throw new Error(`There is no ${selector}.`)
      const problems = new Set<string>()
      const seen = new Set<string>()
      const labeled = new Set<string>()
      let maxElements = 0

      const check = () => {
        maxElements = Math.max(maxElements, document.querySelectorAll('*').length)
        const page = document.documentElement
        if (page.scrollWidth > window.innerWidth) problems.add('The page is wider than the window.')
        if (document.querySelector('.room')?.scrollTop !== 0) problems.add('The room itself is scrolled.')
        const content = scroller.firstElementChild as HTMLElement
        if (scroller.scrollHeight > Math.max(scroller.clientHeight, content.offsetHeight) + tolerance) {
          problems.add(`${selector} scrolls past its last board.`)
        }
        const frame = scroller.getBoundingClientRect()
        for (const row of scroller.querySelectorAll<HTMLElement>('.book-row')) {
          checkRow(row, frame)
        }
      }

      const checkRow = (row: HTMLElement, frame: DOMRect) => {
        const name = row.getAttribute('aria-label') ?? ''
        const label = row.querySelector<HTMLElement>('.brass-label')
        const text = label?.querySelector<HTMLElement>('.brass-label-paper span')
        if (label && text) {
          labeled.add(name)
          if (text.offsetWidth > label.offsetWidth) problems.add(`The name of ${name} is wider than its label.`)
        }
        const boardHeight = row.querySelector<HTMLElement>('.board')?.offsetHeight ?? 0
        let previous = { board: -1, right: 0, height: 0 }
        for (const book of row.querySelectorAll<HTMLElement>('.shelf-book')) {
          const handle = book.querySelector<HTMLElement>('.shelf-book-handle')
          const spine = book.querySelector<HTMLElement>('.spine')
          if (!handle || !spine) continue
          const id = `${name}: ${handle.getAttribute('aria-label') ?? ''}`
          seen.add(handle.dataset['item'] ?? '')
          const { left, board, angle } = placeOf(book, boardHeight)
          const width = book.offsetWidth
          const height = book.offsetHeight

          if (left < -tolerance || left + width > row.offsetWidth + tolerance) problems.add(`${id} leaves its board.`)
          if (height > boardHeight) problems.add(`${id} is higher than its board.`)
          if (previous.board === board) {
            // The left edge of a leaning book at the height where it touches its neighbor.
            const touch = Math.min(previous.height, height * Math.cos(angle))
            if (left - touch * Math.tan(angle) < previous.right - tolerance) problems.add(`${id} overlaps its neighbor.`)
          }
          previous = { board, right: left + width, height }

          const box = spine.getBoundingClientRect()
          if (box.left < frame.left - tolerance * 8 || box.right > frame.right + tolerance * 8) {
            problems.add(`${id} leaves the furniture.`)
          }
          for (const line of spine.querySelectorAll<HTMLElement>('.spine-title, .spine-author, .sticker b')) {
            const { left: x, top: y } = offsetIn(line, spine)
            const isInside =
              x >= -tolerance &&
              y >= -tolerance &&
              x + line.offsetWidth <= spine.offsetWidth + tolerance &&
              y + line.offsetHeight <= spine.offsetHeight + tolerance
            if (!isInside) problems.add(`${id}: the text ${line.className} leaves the spine.`)
          }
        }
      }

      /** The place of a text in its spine, without the perspective. */
      const offsetIn = (line: HTMLElement, spine: HTMLElement) => {
        let left = 0
        let top = 0
        for (let part: Element | null = line; part instanceof HTMLElement && part !== spine; part = part.offsetParent) {
          left += part.offsetLeft
          top += part.offsetTop
        }
        return { left, top }
      }

      const placeOf = (book: HTMLElement, boardHeight: number) => {
        const matrix = new DOMMatrix(getComputedStyle(book).transform)
        return {
          left: matrix.e,
          board: Math.round(matrix.f / boardHeight),
          angle: Math.max(0, -Math.atan2(matrix.b, matrix.a)),
        }
      }

      const next = () => new Promise((resolve) => requestAnimationFrame(resolve))
      scroller.scrollTop = 0
      let top = -1
      while (scroller.scrollTop !== top) {
        top = scroller.scrollTop
        await next()
        await next()
        check()
        scroller.scrollTop += scroller.clientHeight * 0.6
      }
      scroller.scrollTop = 0
      await next()
      return {
        problems: [...problems].slice(0, 20),
        seen: seen.size,
        rowsWithoutLabel: [...scroller.querySelectorAll('.book-row')]
          .map((row) => row.getAttribute('aria-label') ?? '')
          .filter((name) => !labeled.has(name)),
        maxElements,
      }
    },
    { selector, tolerance: TOLERANCE },
  )
}
