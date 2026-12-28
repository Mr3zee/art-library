import { expect, type Page } from '@playwright/test'
import type { BookcaseView, BookView } from 'art-library-client'
import { PICTURE } from '../src/world/films/travelCaseForm.ts'
import { readSheet, turnLampOff } from './contrast.ts'
import { installRecorder, record } from './recorder.ts'
import { announced, findProblems, lift, NIGHTLY, press, rest, restTexts, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'

/** The travel cases of the series in the room of the films. */
async function openRoom(page: Page, options = '') {
  await page.goto(`/?room=films&${options}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
}

/** The cases that the reader sees, from the left to the right. A long series has more than one. */
const casesOf = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  return engine.field.visible
    .filter(({ place }) => place.book.case)
    .map(({ place, mode, position, front, size }) => {
      const [low, high] = [engine.project(front.left, front.bottom, 0), engine.project(front.right, front.top, 0)]
      const { itemId, ownerId, title, caseNumber, case: own } = place.book
      return { itemId, ownerId, title, caseNumber, area: place.area, row: place.row, board: place.board, mode, position, size: { thickness: size[0], height: size[1], depth: size[2] }, left: front.left, right: front.right, cans: own?.cans.length ?? 0, seasons: own?.seasons ?? 0, isFolded: own?.isFolded ?? false, x: (low.x + high.x) / 2, y: (low.y + high.y) / 2 }
    })
    .sort((a, b) => a.board - b.board || a.left - b.left)
})
type Case = Awaited<ReturnType<typeof casesOf>>[number]

/** Goes to the board of a series and gives its first case. */
async function caseWith(page: Page, seasons: number, area = 'bookcase'): Promise<Case> {
  await page.evaluate(({ seasons, area }) => {
    const { field, room, travels } = window.room.engine
    const place = field.places.find((each) => each.area === area && each.book.case?.seasons === seasons)
    if (!place) throw new Error(`There is no series with ${String(seasons)} seasons.`)
    if (place.area !== 'bookcase') return
    const now = Math.round(travels.bookcase.position / room.row)
    if (place.board < now || place.board >= now + room.visibleRows) travels.bookcase.stepBy(place.board - now)
  }, { seasons, area })
  await rest(page)
  await restTexts(page)
  const found = (await casesOf(page)).find((each) => each.seasons === seasons && each.area === area && each.mode === 'shelf')
  if (!found) throw new Error(`The case with ${String(seasons)} seasons isn't in the view.`)
  return found
}
const mirrored = (page: Page, itemId: string) => page.locator(`.mirror [data-item="${itemId}"]`)
const rowOf = (page: Page, itemId: string) => mirrored(page, itemId).evaluate((element) => element.closest('section')?.getAttribute('aria-label') ?? '')

test('a series stands on the shelf in a case that is as wide as its seasons need', async ({ page }) => {
  await openRoom(page)
  for (const [seasons, width] of [[1, 44], [5, 109], [10, 206], [20, 400], [40, 400]] as const) {
    const own = await caseWith(page, seasons)
    expect(own.size, String(seasons)).toEqual({ thickness: width, height: 200, depth: 186 })
    expect(own.position).toBe('standing')
    expect(own.right - own.left).toBeCloseTo(width, 0)
    await expectSolid(page, `${String(seasons)} seasons at rest`, () => press(page, 'lamp'))
  }
  expect(await findProblems(page)).toEqual([])
})

test('the two cases of a long series stand in their order, and they are one item for the reader', async ({ page }) => {
  await openRoom(page)
  const first = await caseWith(page, 40)
  const places = await page.evaluate((ownerId) => window.room.engine.field.places.filter(({ book }) => book.ownerId === ownerId).map(({ book, board, row }) => ({ caseNumber: book.caseNumber, board, row, from: book.case?.firstSeason, to: book.case?.lastSeason })), first.ownerId)
  expect(places.map(({ caseNumber, from, to }) => [caseNumber, from, to])).toEqual([[0, 1, 20], [1, 21, 40]])
  expect(places[1]?.board).toBeGreaterThanOrEqual(places[0]?.board ?? Infinity)
  await expect(mirrored(page, first.ownerId)).toHaveCount(1)
  await expect(mirrored(page, `${first.ownerId}/2`)).toHaveCount(0)
  await expect(mirrored(page, first.ownerId)).toHaveText(/, 40 seasons, 2 travel cases/)
})

test('the front of a case has the title, the seasons, and the year in letters of 11 pixels', async ({ page }) => {
  await openRoom(page, 'books=2000')
  const fronts = await page.evaluate(() => {
    const { engine } = window.room
    const { kind } = engine.field
    const { shelves, cart } = Reflect.get(engine, 'whole') as BookcaseView
    const context = document.createElement('canvas').getContext('2d')
    if (!context) throw new Error('There is no canvas.')
    let drawn: { text: string; size: number }[] = []
    context.fillText = (text) => {
      const { c, d } = context.getTransform()
      drawn.push({ text, size: Math.hypot(c, d) * Number.parseFloat(/([\d.]+)px/.exec(context.font)?.[1] ?? '0') })
    }
    const paint = (book: BookView) => {
      drawn = []
      kind.edge.paint(context, book)
      const { scale } = engine.project(0, 0, kind.restOf(book))
      return { title: book.title, seasons: book.case?.seasons ?? 0, year: book.year ?? null, hasRating: Boolean(book.shelfRating), texts: drawn.map(({ text, size }) => ({ text, pixels: size * scale })) }
    }
    return [...shelves.flatMap((shelf) => shelf.books), ...cart.books].filter(({ book }) => book.case).map(({ book }) => paint(book))
  })
  expect(fronts.length).toBeGreaterThan(150)
  const smallest = Math.min(...fronts.flatMap(({ texts }) => texts.map(({ pixels }) => pixels)))
  if (process.env['BUDGET_LOG']) console.log(`the smallest letters of ${String(fronts.length)} cases have ${smallest.toFixed(2)} px, and ${String(fronts.filter(({ texts }) => texts.some(({ text }) => text.endsWith('…'))).length)} titles are cut`)
  expect(smallest).toBeGreaterThan(10.95)
  for (const { title, year, hasRating, texts } of fronts) {
    expect.soft(texts.length, title).toBeGreaterThan(1)
    if (year !== null) expect.soft(texts.map(({ text }) => text), title).toContain(String(year))
    expect.soft(texts.filter(({ text }) => /^\d+([.,]\d+)?$/.test(text)).length >= Number(year !== null) + Number(hasRating), title).toBe(true)
  }
})

for (const language of ['', 'language=test']) {
  test.describe(`with "${language}"`, () => {
    test.use({ deviceScaleFactor: 2 })
    test(`the words on the front of a case are readable by day and at night, with "${language}"`, { tag: NIGHTLY }, async ({ page }) => {
      await openRoom(page, language)
      for (const time of ['day', 'night'] as const) {
        if (time === 'night') await turnLampOff(page)
        for (const seasons of [1, 5, 10, 20, 40]) {
          const { itemId, title } = await caseWith(page, seasons)
          await page.mouse.move(3, 3)
          await rest(page)
          // The lower part of the front has the number of seasons, the year, and the rating. On a wide case, the poster is at the left of them.
          const clip = await page.evaluate(({ itemId, below, share }) => {
            const { engine } = window.room
            const { front } = engine.field.visible.find(({ place }) => place.book.itemId === itemId) ?? { front: { left: 0, right: 0, bottom: 0 } }
            const width = front.right - front.left
            const poster = width < below ? 0 : width * share
            const [low, high] = [engine.project(front.left + poster + 6, front.bottom + 14, 0), engine.project(front.right - 6, front.bottom + 52, 0)]
            return { x: low.x, y: high.y, width: high.x - low.x, height: low.y - high.y }
          }, { itemId, below: PICTURE.middle.below, share: PICTURE.wide.share })
          const contrast = Math.max((await readSheet(page, clip)).contrast, (await readSheet(page, clip, true)).contrast)
          if (process.env['BUDGET_LOG']) console.log(time, title, contrast.toFixed(2))
          expect.soft(contrast, `${time}: ${title}`).toBeGreaterThan(time === 'day' ? 4.5 : 1.45)
        }
      }
    })
  })
}

test('the strap of a case has the color of the status', async ({ page }) => {
  await openRoom(page)
  const straps = await page.evaluate(() => {
    const { field } = window.room.engine
    return field.places.filter(({ book }) => book.case).map(({ book, area }) => {
      const size = field.kind.sizeOf(book)
      const parts = field.kind.parts.filter(({ hasPictures }) => hasPictures).map((part) => part.of(book, size)).filter((part) => part !== null)
      return { area, status: book.ribbon?.status ?? book.ribbon?.name ?? null, colors: parts.map(({ traits }) => traits[2]), marks: field.kind.marksOf(book, size, 'standing').status !== null }
    })
  })
  const byStatus = new Map<string, Set<number>>()
  for (const { area, status, colors, marks } of straps) {
    expect(colors.length, 'A case is one part.').toBe(1)
    expect(marks).toBe(true)
    // Only a series on the trolley has no status, and its strap has no dye (P-175).
    expect(status === null).toBe(area === 'cart')
    byStatus.set(status ?? 'none', (byStatus.get(status ?? 'none') ?? new Set()).add(colors[0] ?? 0))
  }
  expect(byStatus.size).toBeGreaterThan(4)
  for (const [status, colors] of byStatus) expect(colors.size, status).toBe(1)
  expect(new Set([...byStatus.values()].map(([color]) => color)).size, 'Two statuses have one color.').toBe(byStatus.size)
})

test('a case of up to 9 seasons turns to its front, and a longer one says why it stays', async ({ page }) => {
  await openRoom(page, 'books=300')
  // The board makes space for the front: its last items go to the next one.
  const small = await page.evaluate(() => {
    const { field, room, travels } = window.room.engine
    const inView = Math.round(travels.bookcase.position / room.row)
    const place = field.places.find(({ area, board, book }) => area === 'bookcase' && book.case && book.case.cans.length <= 9 && board >= inView && board < inView + room.visibleRows)
    if (!place) throw new Error('There is no short case in the view.')
    return { itemId: place.book.itemId }
  })
  await expectSolid(page, 'the case turns', async () => {
    await mirrored(page, small.itemId).focus()
    await page.keyboard.press('r')
  })
  const turned = (await casesOf(page)).find(({ itemId }) => itemId === small.itemId)
  expect(turned?.position).toBe('face-out')
  const long = await page.evaluate(() => {
    const { field } = window.room.engine
    const book = field.places.find(({ area, book }) => area === 'bookcase' && (book.case?.cans.length ?? 0) > 9)?.book
    if (!book) throw new Error('There is no long series.')
    return { itemId: book.ownerId, title: book.title }
  })
  await mirrored(page, long.itemId).focus()
  await page.keyboard.press('r')
  await expect(announced(page)).toHaveText(`${long.title} can’t show its front. The case is too deep for the board.`)
  await rest(page)
  expect((await casesOf(page)).find(({ itemId }) => itemId === long.itemId)?.position).toBe('standing')
})

test('the sticker on the front of a case or a can shows the rating, and nothing of the year beside it', async ({ page }) => {
  await openRoom(page, 'books=300')
  const found = await page.evaluate(() => {
    const { kind, places } = window.room.engine.field
    const sticker = kind.parts.find(({ name }) => name === 'sticker on the front')
    return places.filter(({ book }) => book.shelfRating).map(({ book }) => {
      const size = kind.sizeOf(book)
      const [low, high] = kind.marksOf(book, size, 'standing').rating ?? [[0], [0]]
      const print = sticker?.printOf?.(book)
      const margin = (size.thickness - kind.edge.sizeOf(book).width) / 2
      return { isCase: book.case !== null, onEdge: (low[0] + high[0]) / 2, onFront: print ? margin + print.x + print.width / 2 : NaN }
    })
  })
  expect(found.filter(({ isCase }) => isCase).length).toBeGreaterThan(5)
  expect(found.filter(({ isCase }) => !isCase).length).toBeGreaterThan(5)
  expect(found.filter(({ onEdge, onFront }) => !(Math.abs(onEdge - onFront) < 0.01))).toEqual([])
})

// The test compares the print in the frames between the two widths. A slow computer draws only one or two of them.
test.describe('with the same time for each frame', () => {
  test.use({ clock: 'counted' })
  test('the print of a case that folds or unfolds keeps its proportions', async ({ page }) => {
    await openRoom(page)
    // For each frame: the width of the case, and the width of the print that it shows. The cell of the print has the proportions of the paper.
    await page.evaluate(() => {
      const { engine } = window.room
      const seen: { id: string; thickness: number; printed: number }[] = []
      Object.assign(window, { seen })
      const look = () => {
        const { width, height } = engine.atlas.size
        for (const { place: { book }, size, printed } of engine.field.visible) {
          const cell = book.case && engine.atlas.find(printed)
          if (cell?.isPainted) seen.push({ id: book.itemId, thickness: size[0], printed: (cell.rect[2] * width) / (cell.rect[3] * height) * 156 + 3 })
        }
        requestAnimationFrame(look)
      }
      look()
    })
    const own = await caseWith(page, 10)
    const widths = async () => {
      const all = await page.evaluate((id) => {
        const { seen } = window as unknown as { seen: { id: string; thickness: number; printed: number }[] }
        return seen.splice(0).filter((each) => each.id === id)
      }, own.itemId)
      return all.map(({ thickness, printed }) => ({ thickness: Math.round(thickness), printed: Math.round(printed) }))
    }
    await widths()
    await mirrored(page, own.itemId).focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('Delete')
    await expect.poll(async () => (await casesOf(page)).find(({ itemId }) => itemId === own.itemId)?.mode).toBe('crate')
    await rest(page)
    const folding = await widths()
    const between = folding.filter(({ thickness }) => thickness > 111 && thickness < 204)
    expect(between.length).toBeGreaterThan(3)
    expect(new Set(between.map(({ printed }) => printed))).toEqual(new Set([206]))
    expect(folding.at(-1)).toEqual({ thickness: 109, printed: 109 })
  })
})

const pulled = (page: Page) => page.evaluate(() => ({ away: window.room.engine.pulled.awayId, way: window.room.engine.pulled.progress }))

/** The ways of a case between the shelves, the crate and the reader. */
const MOTIONS: { name: string; run: (page: Page) => Promise<void> }[] = [
  {
    name: 'a case goes along its shelf with the keys',
    run: async (page) => {
      const own = await caseWith(page, 5)
      await mirrored(page, own.itemId).focus()
      for (const key of ['Space', 'ArrowLeft', 'ArrowLeft', 'Space']) await page.keyboard.press(key)
    },
  },
  {
    name: 'a case goes to another shelf in the hand',
    run: async (page) => {
      const own = await caseWith(page, 3)
      const goal = await page.evaluate((row) => {
        const { engine } = window.room
        const can = engine.field.visible.find(({ place, mode }) => mode === 'shelf' && place.area === 'bookcase' && place.row !== row)
        if (!can) throw new Error('There is one shelf only.')
        const { x, y } = engine.project(can.front.right, (can.front.top + can.front.bottom) / 2, 0)
        return { x, y, row: can.place.row }
      }, own.row)
      await lift(page, own)
      await page.mouse.move(goal.x, goal.y, { steps: 14 })
      await page.mouse.up()
      await expect.poll(async () => (await casesOf(page)).find(({ itemId }) => itemId === own.itemId)?.row).toBe(goal.row)
    },
  },
  {
    name: 'a wide case folds on its way to the crate',
    run: async (page) => {
      const own = await caseWith(page, 10)
      await mirrored(page, own.itemId).focus()
      await page.keyboard.press('Space')
      await page.keyboard.press('Delete')
      await expect.poll(async () => (await casesOf(page)).find(({ itemId }) => itemId === own.itemId)?.mode).toBe('crate')
      await rest(page)
      expect((await casesOf(page)).find(({ itemId }) => itemId === own.itemId)?.size.thickness).toBe(109)
    },
  },
  {
    name: 'a case of the crate opens over the counter',
    run: async (page) => {
      const own = (await casesOf(page)).find(({ mode }) => mode === 'crate')
      if (!own) throw new Error('The crate has no case.')
      await page.locator(`[data-object="crate-book ${own.itemId}"]`).press('Enter')
      await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
      await expect.poll(() => pulled(page)).toEqual({ away: own.itemId, way: 1 })
    },
  },
  {
    name: 'it goes back into the crate',
    run: async (page) => {
      await page.keyboard.press('Escape')
      await expect.poll(() => pulled(page)).toEqual({ away: null, way: 0 })
    },
  },
  {
    name: 'it comes back and is wide again',
    run: async (page) => {
      const own = (await casesOf(page)).find(({ mode }) => mode === 'crate')
      if (!own) throw new Error('The crate has no case.')
      await page.locator(`[data-object="crate-book ${own.itemId}"]`).press('Enter')
      await page.locator('.crate-strip').getByRole('button', { name: /^Put it back on / }).click()
      await expect.poll(async () => (await casesOf(page)).find(({ itemId }) => itemId === own.itemId)?.mode).toBe('shelf')
      await rest(page)
      expect((await casesOf(page)).find(({ itemId }) => itemId === own.itemId)?.size.thickness).toBe(206)
    },
  },
  {
    name: 'both cases of a long series go to another place',
    run: async (page) => {
      const own = await caseWith(page, 40)
      const row = await rowOf(page, own.ownerId)
      await mirrored(page, own.ownerId).focus()
      for (const key of ['Space', 'ArrowLeft', 'Space']) await page.keyboard.press(key)
      await rest(page)
      expect(await rowOf(page, own.ownerId)).toBe(row)
      const places = await page.evaluate((ownerId) => window.room.engine.field.places.filter(({ book }) => book.ownerId === ownerId).map(({ book, row }) => [book.caseNumber, row]), own.ownerId)
      expect(places).toEqual([[0, own.row], [1, own.row]])
    },
  },
]

test('no case goes through another thing on its ways', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  for (const { name, run } of MOTIONS) await expectSolid(page, name, () => run(page))
})

test('the cases of a large library keep the budgets of the room, and no shader compiles', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, 'books=2000')
  await installRecorder(page)
  const budgets = await page.evaluate(() => window.room.engine.description.budgets)
  for (const { name, run } of MOTIONS.slice(0, 2)) {
    const { frames } = await record(page, () => run(page), rest)
    const most = (key: 'drawCalls' | 'triangles' | 'programs') => Math.max(...frames.map((frame) => frame[key]))
    if (process.env['BUDGET_LOG']) console.log(name, most('drawCalls'), most('triangles'), await page.evaluate(() => window.room.stats.textures))
    expect.soft(most('programs'), `${name}: a shader compiles.`).toBe(0)
    for (const key of ['drawCalls', 'triangles'] as const) expect.soft(most(key), `${name}: ${key}`).toBeLessThanOrEqual(budgets[key])
    expect.soft(await page.evaluate(() => window.room.stats.textures), `${name}: textures`).toBeLessThanOrEqual(budgets.textures)
  }
})
