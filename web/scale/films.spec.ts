import { expect, type Page } from '@playwright/test'
import type { BookcaseView } from 'art-library-client'
import { BAND, LIP_MM } from '../src/world/films/canForm.ts'
import { FILM_WHEEL, trayAt } from '../src/world/objects/wheelPlan.ts'
import { readSheet, turnLampOff } from './contrast.ts'
import { budgetsOf, expectFramesInBudgets } from './frameBudgets.ts'
import { installRecorder, record } from './recorder.ts'
import { FILM_LETTERS_PX, findProblems, lift, logDifference, MOST_DIFFERENT, MOST_VALUES, NIGHTLY, press, rest, restTexts, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'

/** The film cans in their room. Only the demo has its address, see `src/world/rooms/rooms.ts`. */
async function openFilms(page: Page, options = 'books=2000') {
  await page.goto(`/?room=films&${options}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
}

function groupBy<T>(values: readonly T[], keyOf: (value: T) => string): T[][] {
  const groups = new Map<string, T[]>()
  for (const value of values) groups.set(keyOf(value), [...(groups.get(keyOf(value)) ?? []), value])
  return [...groups.values()]
}

interface Point { x: number; y: number }
/** The cans that stand on the boards of the view, from the left to the right. The cases of the series have their own tests. */
const cansOf = (page: Page, area: 'bookcase' | 'cart' = 'bookcase') => page.evaluate((area) => window.room.books
  .filter((can) => can.area === area && can.mode === 'shelf' && !window.room.engine.field.bookOf(can.itemId)?.case && can.top > window.room.openings[area].top - 4 && can.bottom < window.room.openings[area].bottom + 4)
  .sort((a, b) => a.board - b.board || a.x - b.x)
  .map(({ itemId, title, row, board, thickness, left, right, top, bottom }) => ({ isFresh: window.room.engine.field.bookOf(itemId)?.reads.length === 0 && !window.room.engine.field.bookOf(itemId)?.opinion, itemId, title, row, board, thickness, x: (left + right) / 2, y: (top + bottom) / 2 })), area)
type Can = Awaited<ReturnType<typeof cansOf>>[number]
const canOf = async (page: Page, index: number, area?: 'cart') => {
  const can = (await cansOf(page, area)).at(index)
  if (!can) throw new Error('There is no can.')
  return can
}
const inCrate = (page: Page) => page.evaluate(() => window.room.books.filter(({ mode }) => mode === 'crate').map(({ itemId, title, left, right, top }) => ({ itemId, title, x: (left + right) / 2, y: top + 14 })))
const mirrored = (page: Page, itemId: string) => page.locator(`.mirror [data-item="${itemId}"]`)
const rowOf = (page: Page, itemId: string) => mirrored(page, itemId).evaluate((element) => element.closest('section')?.getAttribute('aria-label') ?? '')
const overCrate = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const { x, y } = engine.project(engine.room.crate.x, engine.room.floor + 150, 0)
  return { x, y }
})
const pulled = (page: Page) => page.evaluate(() => ({ away: window.room.engine.pulled.awayId, way: window.room.engine.pulled.progress }))
const openFilm = (page: Page) => page.locator('.film-page')

async function takeOut(page: Page, can: Point & { itemId: string }) {
  await page.mouse.click(can.x, can.y)
  await expect.poll(() => pulled(page), 'The can never comes to the reader.').toEqual({ away: can.itemId, way: 1 })
  await rest(page)
}
async function putBack(page: Page) {
  await page.keyboard.press('Escape')
  await expect.poll(() => pulled(page), 'The can never goes back.').toEqual({ away: null, way: 0 })
  await rest(page)
}
async function carry(page: Page, can: Point, to: Point) {
  await lift(page, can)
  await page.mouse.move(to.x, to.y, { steps: 14 })
  await page.mouse.up()
}

/** All ways of a can, in an order that works. Each one ends at rest. */
const MOTIONS: { name: string; run: (page: Page) => Promise<void> }[] = [
  { name: 'a can comes to the reader', run: async (page) => { await takeOut(page, await canOf(page, 4)) } },
  { name: 'the can goes back', run: putBack },
  { name: 'the can at the end of a row comes out', run: async (page) => { await takeOut(page, await canOf(page, -1)) } },
  { name: 'it goes back to the end', run: putBack },
  {
    name: 'a can goes to another shelf',
    run: async (page) => {
      const can = await canOf(page, 3)
      const goal = (await cansOf(page)).findLast(({ row }) => row !== can.row)
      if (!goal) throw new Error('There is one shelf only.')
      await carry(page, can, goal)
      await expect.poll(() => rowOf(page, can.itemId)).toBe(await rowOf(page, goal.itemId))
    },
  },
  {
    name: 'a can goes to the wheel',
    run: async (page) => {
      // Only a film without a line on its card can go to the wishlist.
      const can = (await cansOf(page)).find(({ isFresh }) => isFresh)
      if (!can) throw new Error('Each film has a line on its card.')
      const goal = await canOf(page, 1, 'cart')
      await carry(page, can, goal)
      await expect.poll(() => rowOf(page, can.itemId)).toMatch(/^Wishlist wheel/)
    },
  },
  { name: 'a can of the wheel comes to the reader', run: async (page) => { await takeOut(page, await canOf(page, 2, 'cart')) } },
  { name: 'it goes back to the wheel', run: putBack },
  {
    name: 'a can goes into the crate',
    run: async (page) => {
      const can = await canOf(page, 6)
      await carry(page, can, await overCrate(page))
      await expect.poll(async () => (await inCrate(page)).map(({ itemId }) => itemId)).toContain(can.itemId)
    },
  },
  {
    name: 'the can looks at the reader from the crate',
    run: async (page) => {
      const [can] = await inCrate(page)
      if (!can) throw new Error('The crate is empty.')
      await page.locator(`[data-object="crate-book ${can.itemId}"]`).focus()
      await page.keyboard.press('Enter')
      await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
      await expect.poll(() => pulled(page)).toEqual({ away: can.itemId, way: 1 })
      await expect(openFilm(page)).toHaveAttribute('aria-label', /, in the crate “Give away”$/)
    },
  },
  { name: 'it goes back into the crate', run: putBack },
  {
    name: 'the can comes back from the crate',
    run: async (page) => {
      const [can] = await inCrate(page)
      if (!can) throw new Error('The crate is empty.')
      await page.locator(`[data-object="crate-book ${can.itemId}"]`).press('Enter')
      await page.locator('.crate-strip').getByRole('button', { name: /^Put it back on / }).click()
      await expect.poll(() => inCrate(page)).toEqual([])
    },
  },
  { name: 'the lever moves the rows', run: (page) => press(page, 'lever') },
]

test('the cans stand in the groove of their boards, and their thickness fills the rows', async ({ page }) => {
  await openFilms(page)
  await expectSolid(page, 'the cans at rest', () => press(page, 'lamp'))
  const items = await page.evaluate(() => {
    const { field } = window.room.engine
    return field.visible.filter(({ mode }) => mode === 'shelf').map(({ place, pose }) => {
      const { thickness, height, depth } = field.kind.sizeOf(place.book)
      return { isCan: !place.book.case, isOnWheel: place.area === 'cart', row: `${place.area} ${String(place.board)}`, minutes: place.book.runtimeMinutes, x: place.x, thickness, height, middle: pose.z - depth / 2, foot: pose.y - field.floorOf(place), lean: pose.lean }
    })
  })
  const cans = items.filter(({ isCan }) => isCan)
  expect(cans.length).toBeGreaterThan(40)
  expect(cans.some(({ isOnWheel }) => isOnWheel)).toBe(true)
  // At rest, the two trays in front have the same distance to the shelves.
  const tray = trayAt(FILM_WHEEL, 0, 0).z
  for (const { minutes, thickness, height, middle, foot, lean, isOnWheel } of cans) {
    expect(thickness).toBe(minutes === null || minutes === undefined ? 33 : minutes < 90 ? 30 : minutes <= 135 ? 33 : 40)
    expect(height).toBe(184)
    expect(foot).toBeCloseTo(-3, 1)
    // The groove is 98 mm behind the front edge of the board.
    expect(Math.abs(middle + 98 - (isOnWheel ? tray : 0))).toBeLessThan(0.7)
    expect(lean).toBe(0)
  }
  expect(new Set(cans.map(({ thickness }) => thickness)).size).toBe(3)
  // The next can or case stands directly beside each one. A gap is only at the frame between two bays.
  for (const row of groupBy(items, ({ row }) => row)) {
    const gaps = row.sort((a, b) => a.x - b.x).slice(1).map((can, index) => can.x - (row[index]?.x ?? 0) - (row[index]?.thickness ?? 0))
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0)
    expect(gaps.filter((gap) => gap > 2).length).toBeLessThanOrEqual(1)
  }
  expect(await findProblems(page)).toEqual([])
})

test('no can goes through another thing on its ways', { tag: NIGHTLY }, async ({ page }) => {
  await openFilms(page, '')
  for (const { name, run } of MOTIONS) await expectSolid(page, name, () => run(page))
})

test('a can of the lowest tray of the wheel goes over the counter of the lift', { tag: NIGHTLY }, async ({ page }) => {
  await openFilms(page)
  const cans = await cansOf(page, 'cart')
  const low = cans.filter(({ board }) => board === cans.at(-1)?.board)
  expect(low.length).toBeGreaterThan(1)
  for (const can of [low[0], low.at(-1)]) {
    if (!can) throw new Error('There is no can.')
    await expectSolid(page, `${can.title} comes to the reader`, () => takeOut(page, can))
    await expectSolid(page, `${can.title} goes back`, () => putBack(page))
  }
})

test('each frame of a can on its ways is a part of the complete picture', { tag: NIGHTLY }, async ({ page }) => {
  await openFilms(page, '')
  await page.evaluate(() => {
    const { engine } = window.room
    const log: { count: number; most: number }[] = []
    Object.assign(window, { pictures: log })
    const draw = engine.draw.bind(engine)
    engine.draw = () => {
      draw()
      const { count, most } = engine.comparePicture()
      log.push({ count, most })
    }
  })
  for (const { name, run } of MOTIONS) {
    await run(page)
    await rest(page)
    await restTexts(page)
    const log = await page.evaluate(() => (Reflect.get(window, 'pictures') as { count: number; most: number }[]).splice(0))
    logDifference({ count: Math.max(0, ...log.map(({ count }) => count)), most: Math.max(0, ...log.map(({ most }) => most)) })
    expect(log.length, name).toBeGreaterThan(3)
    expect.soft(log.filter(({ count, most }) => most > MOST_DIFFERENT || count > MOST_VALUES), name).toEqual([])
  }
})

test('the cans of a large library keep the budgets of their room in each motion, and no shader compiles', { tag: NIGHTLY }, async ({ page }) => {
  await openFilms(page)
  await installRecorder(page)
  const budgets = await budgetsOf(page)
  for (const { name, run } of MOTIONS) {
    const { frames } = await record(page, () => run(page), rest)
    expectFramesInBudgets(name, frames, budgets)
    expect.soft(await page.evaluate(() => window.room.stats.textures), `${name}: textures`).toBeLessThanOrEqual(budgets.textures)
  }
})

test('the tape of a can has the color of the status', { tag: NIGHTLY }, async ({ page }) => {
  await openFilms(page)
  const cans = await page.evaluate(() => {
    const { engine } = window.room
    const { drawingBufferHeight: height, drawingBufferWidth: width } = engine.renderer.getContext()
    const picture = engine.takePicture(true)
    return engine.field.visible.filter(({ place, mode }) => mode === 'shelf' && place.area === 'bookcase' && !place.book.case).flatMap(({ place, pose }) => {
      const { thickness, height: diameter } = engine.field.kind.sizeOf(place.book)
      // The middle of the tape, 1 radian up the rim.
      const [up, back] = [Math.sin(1), Math.cos(1)].map((share) => (share * diameter) / 2) as [number, number]
      const { x, y } = engine.project(pose.x + thickness / 2, pose.y + diameter / 2 + up, pose.z - diameter / 2 + back)
      if (y < window.room.openings.bookcase.top || y > window.room.openings.bookcase.bottom) return []
      const [r = 0, g = 0, b = 0] = picture.read(Math.round((x / innerWidth) * width), Math.round(height - (y / innerHeight) * height), 1, 1)
      const [red, green, blue] = [r, g, b].map((value) => (value / 255) ** 2.2 + 0.0005) as [number, number, number]
      const sum = red + green + blue
      return [{ status: place.book.ribbon ? [place.book.ribbon.status, place.book.ribbon.name].join(' ') : 'none', color: [red / sum, green / sum] as [number, number] }]
    })
  })
  const groups = groupBy(cans, ({ status }) => status).filter((group) => group.length > 2)
  expect(groups.length, 'The test needs some statuses.').toBeGreaterThan(2)
  const middles = groups.map((group) => ([0, 1] as const).map((axis) => group.map(({ color }) => color[axis]).sort((a, b) => a - b)[Math.floor(group.length / 2)] ?? 0))
  for (const [index, group] of groups.entries()) {
    for (const { status, color } of group) {
      const far = middles.map(([x = 0, y = 0]) => Math.hypot(color[0] - x, color[1] - y))
      expect.soft(far.indexOf(Math.min(...far)), `A can with the status ${status} has the tape of another one.`).toBe(index)
    }
  }
})

test('a can on the wishlist wheel has a tape without a dye, and a can with a status has the color of it', async ({ page }) => {
  await openFilms(page, '')
  const tapes = await page.evaluate(() => {
    const { field } = window.room.engine
    return field.visible.filter(({ place }) => !place.book.case).map(({ place }) => {
      const [can] = field.kind.parts
      return { area: place.area, status: place.book.ribbon?.status ?? place.book.ribbon?.name ?? null, tape: can?.of(place.book, field.kind.sizeOf(place.book))?.traits[2] ?? 0 }
    })
  })
  const plain = new Set(tapes.filter(({ status }) => status === null).map(({ tape }) => tape))
  expect(tapes.filter(({ area }) => area === 'cart').length).toBeGreaterThan(2)
  expect(plain.size).toBe(1)
  // 0 is a can without a tape.
  expect([...plain][0]).toBeGreaterThan(0)
  for (const { area, status, tape } of tapes) {
    expect(status === null, 'Only a can on the wheel has no status.').toBe(area === 'cart')
    expect(plain.has(tape)).toBe(status === null)
  }
})

test('the sticker of a can has its rating, and only a rated can has one', async ({ page }) => {
  await openFilms(page)
  const cans = await page.evaluate(() => window.room.engine.field.visible.filter(({ place }) => !place.book.case).map(({ place: { book }, position }) => {
    const { kind } = window.room.engine.field
    const { rating, status } = kind.marksOf(book, kind.sizeOf(book), position)
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('There is no canvas.')
    ;[canvas.width, canvas.height] = [book.thicknessMm * 4, book.heightMm * 4]
    context.scale(4, 4)
    kind.edge.paint(context, book)
    // The square of the sticker, from 62 to 85 mm below the middle.
    const { data } = context.getImageData(4, (92 + 62) * 4, canvas.width - 8, 23 * 4)
    return { isRated: book.shelfRating !== null && book.shelfRating !== undefined, hasMark: rating !== null, hasStatus: status !== null, isRibbon: Boolean(book.ribbon), ink: data.filter((value, index) => index % 4 === 3 && value > 128).length }
  }))
  expect(cans.filter(({ isRated }) => isRated).length).toBeGreaterThan(5)
  for (const { isRated, hasMark, hasStatus, isRibbon, ink } of cans) {
    expect(hasMark).toBe(isRated)
    expect(hasStatus).toBe(isRibbon)
    expect(ink > 1000, `rated: ${String(isRated)}, ${String(ink)} pixels`).toBe(isRated)
  }
})

for (const language of ['', '&language=test']) {
  test.describe(`with "${language}"`, () => {
    test.use({ deviceScaleFactor: 2 })
    test(`the titles on the cans are readable by day and at night, with "${language}"`, { tag: NIGHTLY }, async ({ page }) => {
      await openFilms(page, language)
      await page.mouse.move(3, 3)
      const clips = await page.evaluate(() => {
        const { engine } = window.room
        return engine.field.visible.filter(({ place, mode }) => mode === 'shelf' && place.area === 'bookcase' && !place.book.case).map(({ place: { book }, pose }) => {
          const [start, end] = [25, -30].map((up) => engine.project(pose.x + 2.6, pose.y + book.heightMm / 2 + up, pose.z))
          const right = engine.project(pose.x + book.thicknessMm - 2.6, 0, pose.z)
          return { title: book.title, x: start?.x ?? 0, y: start?.y ?? 0, width: right.x - (start?.x ?? 0), height: (end?.y ?? 0) - (start?.y ?? 0) }
        })
      })
      expect(clips.length).toBeGreaterThan(10)
      for (const time of ['day', 'night'] as const) {
        if (time === 'night') await turnLampOff(page)
        await rest(page)
        for (const { title, ...clip } of clips) {
          // The bold letters cover about one half of the paper, so its color isn't the usual one. The product goes from the darkest to the brightest part.
          const contrast = (await readSheet(page, clip)).contrast * (await readSheet(page, clip, true)).contrast
          if (process.env['BUDGET_LOG']) console.log(time, title, contrast.toFixed(2))
          expect.soft(contrast, `${time}: ${title}`).toBeGreaterThan(time === 'day' ? 4.5 : 1.45)
        }
      }
    })
  })
}

test('each title, each year, and each rating in a library of 2,000 films has letters of 11 pixels, and a title has at most two lines', async ({ page }) => {
  await openFilms(page)
  const bands = await page.evaluate(() => {
    const { engine } = window.room
    const { kind } = engine.field
    const { shelves, cart } = Reflect.get(engine, 'whole') as BookcaseView
    const context = document.createElement('canvas').getContext('2d')
    if (!context) throw new Error('There is no canvas.')
    let drawn: { text: string; size: number; length: number; down: number }[] = []
    const write = context.fillText.bind(context)
    context.fillText = (text, x, y) => {
      const { a, b, c, d, f } = context.getTransform()
      // Most fonts of a band have 100 px, and the canvas scales them. Only the rating has its own size.
      const size = Math.hypot(c, d) * Number.parseFloat(/([\d.]+)px/.exec(context.font)?.[1] ?? '0')
      drawn.push({ text, size, length: context.measureText(text).width * Math.hypot(a, b), down: f })
      write(text, x, y)
    }
    return [...shelves.flatMap((shelf) => shelf.books), ...cart.books].filter(({ book }) => !book.case).map(({ book: film }) => {
      drawn = []
      kind.edge.paint(context, film)
      const radius = film.heightMm / 2
      const scale = engine.project(0, 0, kind.restOf(film)).scale
      const year = film.year === null || film.year === undefined ? null : String(film.year)
      const rating = film.shelfRating ? drawn.pop() : undefined
      const yearDrawn = year === null ? undefined : drawn.pop()
      return {
        title: film.title, inner: film.thicknessMm - 3.2, lines: drawn.map(({ text, size, length }) => ({ text, length, pixels: size * scale })),
        // The rim is round, so the reader sees the height of the year smaller.
        year, yearText: yearDrawn?.text ?? null, yearLength: yearDrawn?.length ?? 0, yearPixels: (yearDrawn?.size ?? 0) * scale * Math.cos((yearDrawn ? 50.2 : 0) / radius), ratingPixels: rating && rating.size * scale,
      }
    })
  })
  expect(bands.length).toBeGreaterThan(1900)
  const lettersOf = (text: string) => text.toUpperCase().replace(/\s/g, '')
  const isCut = ({ title, lines }: (typeof bands)[number]) => lettersOf(lines.map(({ text }) => text).join('')) !== lettersOf(title)
  const cut = bands.filter(isCut)
  if (process.env['BUDGET_LOG']) console.log(`${String(cut.length)} of ${String(bands.length)} titles are cut, the shortest one has ${String(Math.min(...cut.map(({ title }) => title.length)))} characters`)
  // A title has the space from the tape to the rule over the year.
  const longest = BAND.title.to - BAND.title.from + 0.1
  const wrong = bands.filter((band) => {
    const { lines, inner, year, yearText, yearLength, yearPixels, ratingPixels } = band
    const height = lines.length * Math.max(...lines.map(({ pixels }) => pixels))
    return lines.length < 1 || lines.length > 2 || height === 0 || lines.some(({ pixels, length }) => pixels < FILM_LETTERS_PX || length > longest) || yearText !== year || (year !== null && yearPixels < FILM_LETTERS_PX)
      || yearLength > inner || (ratingPixels !== undefined && ratingPixels < FILM_LETTERS_PX) || (isCut(band) && !lines.some(({ text }) => text.endsWith('…')))
  })
  expect(wrong.slice(0, 5)).toEqual([])
  // A title of up to 17 Latin letters is always complete.
  expect(cut.filter(({ title }) => /^[A-Za-z ',]{1,17}$/.test(title)).map(({ title }) => title)).toEqual([])
})

test('the ink of a title is complete on its band, and no line touches another one', async ({ page }) => {
  await openFilms(page)
  // The Cyrillic letters have a font of their own, and it comes with the first text that needs it.
  const bands = await page.evaluate(async ({ LIP_MM, FILM_LETTERS_PX }) => {
    const { engine } = window.room
    const { kind } = engine.field
    const { shelves, cart } = Reflect.get(engine, 'whole') as BookcaseView
    const films = [...shelves.flatMap((shelf) => shelf.books), ...cart.books].map(({ book }) => book).filter((book) => !book.case)
    const thinnest = films.reduce((least, film) => (film.thicknessMm < least.thicknessMm ? film : least))
    const titled = (title: string, thicknessMm = thinnest.thicknessMm) => Object.create(thinnest, { title: { value: title }, thicknessMm: { value: thicknessMm } }) as typeof thinnest
    const chosen = {
      accentAbove: titled('Стеклянный трамвай', 33), accentOnThinCan: titled('Ångström Shadow Letters'),
      commaAbove: titled('Goodnight, Velvet Tractor'), tailBelow: titled('Our Summer at Pebble Quay'), plain: titled('Teacups in Zero Weather'),
    }
    await document.fonts.load('700 100px "Raleway Variable"', 'Й')
    const context = document.createElement('canvas').getContext('2d')
    if (!context) throw new Error('There is no canvas.')
    interface Line { text: string; top: number; bottom: number; pixels: number }
    let drawn: Line[] = []
    const isWrong = ({ width, lines }: { width: number; lines: readonly Line[] }) => lines.length === 0 || lines.some(({ top, bottom, pixels }, index) =>
      // The paper is between the two lips.
      top > width - LIP_MM || bottom < LIP_MM || pixels < FILM_LETTERS_PX || (index > 0 && top > (lines[index - 1]?.bottom ?? 0) - 0.9))
    // Chromium on Linux says that the letters are up to a pixel higher than it draws them. So a band that looks wrong is measured again by its pixels.
    let isByPixels = false
    const FINE = 4
    const paper = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const inkOf = (text: string): { up: number; down: number } => {
      if (!paper) throw new Error('There is no canvas.')
      const { canvas } = paper
      const baseline = 160 * FINE
      canvas.width = Math.ceil((context.measureText(text).width + 40) * FINE)
      canvas.height = 220 * FINE
      paper.scale(FINE, FINE)
      paper.font = context.font
      paper.fillText(text, 20, baseline / FINE)
      const { data } = paper.getImageData(0, 0, canvas.width, canvas.height)
      let [first, last] = [canvas.height, 0]
      for (let at = 3; at < data.length; at += 4) {
        if ((data[at] ?? 0) < 128) continue
        const row = Math.floor(at / 4 / canvas.width)
        first = Math.min(first, row)
        last = row + 1
      }
      return { up: (baseline - first) / FINE, down: (last - baseline) / FINE }
    }
    const write = context.fillText.bind(context)
    context.fillText = (text, x, y) => {
      const { a, c, d, e } = context.getTransform()
      const high = Math.hypot(c, d)
      const box = context.measureText(text)
      const { up, down } = isByPixels ? inkOf(text) : { up: box.actualBoundingBoxAscent, down: box.actualBoundingBoxDescent }
      // Only a title is turned. The top of its letters is at the right.
      if (Math.abs(a) < 0.001) drawn.push({ text, top: e + (up - y) * high, bottom: e - (y + down) * high, pixels: high * 100 * engine.project(0, 0, 0).scale })
      write(text, x, y)
    }
    const paint = (film: typeof thinnest) => {
      drawn = []
      kind.edge.paint(context, film)
      return { title: film.title, width: film.thicknessMm, lines: drawn }
    }
    const bandOf = (film: typeof thinnest) => {
      let band = paint(film)
      if (isWrong(band)) {
        isByPixels = true
        band = paint(film)
        isByPixels = false
      }
      return { ...band, isWrong: isWrong(band) }
    }
    return { all: films.map(bandOf), chosen: Object.fromEntries(Object.entries(chosen).map(([name, film]) => [name, bandOf(film)])) }
  }, { LIP_MM, FILM_LETTERS_PX })
  expect(bands.all.length).toBeGreaterThan(1900)
  expect(bands.all.filter(({ lines }) => lines.length === 2).length).toBeGreaterThan(900)
  expect([...bands.all, ...Object.values(bands.chosen)].filter(({ isWrong }) => isWrong).slice(0, 5)).toEqual([])
  const textOf = (name: string) => bands.chosen[name]?.lines.map(({ text }) => text)
  expect(textOf('accentAbove')).toEqual(['СТЕКЛЯННЫЙ', 'ТРАМВАЙ'])
  expect(textOf('commaAbove')).toEqual(['GOODNIGHT,', 'VELVET TRACTOR'])
  expect(textOf('tailBelow')).toEqual(['OUR SUMMER', 'AT PEBBLE QUAY'])
  expect(textOf('plain')).toEqual(['TEACUPS IN', 'ZERO WEATHER'])
  // The ring of the "Å" has no space over two lines on the thinnest can, so the title has one line with its three dots.
  expect(textOf('accentOnThinCan')).toEqual([expect.stringMatching(/^ÅNGSTRÖM .*…$/)])
})

test('the mirror says the words of each can, and only the keys take one out, move it, and put it back', async ({ page }) => {
  await openFilms(page, '')
  const can = await canOf(page, 4)
  const button = mirrored(page, can.itemId)
  await expect(button).toHaveText(/^The Cartographer's Left Glove, 1951, by .+, 101 minutes, Not watched$/)
  expect(await rowOf(page, can.itemId)).toMatch(/^Late shows, \d+ titles$/)
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(openFilm(page)).toHaveAccessibleName("The Cartographer's Left Glove")
  await expect.poll(() => pulled(page)).toEqual({ away: can.itemId, way: 1 })
  await openFilm(page).getByRole('button', { name: 'Put back' }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => pulled(page)).toEqual({ away: null, way: 0 })
  await expect(openFilm(page)).toHaveCount(0)
  await expect(button).toBeFocused()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await rest(page)
  const after = await cansOf(page)
  expect(after.findIndex(({ itemId }) => itemId === can.itemId)).toBe(5)
  await button.focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await inCrate(page)).map(({ itemId }) => itemId)).toEqual([can.itemId])
})

test('cans at rest draw nothing, on the boards and in front of the reader', async ({ page }) => {
  await openFilms(page, '')
  const expectNoFrames = async () => {
    await page.mouse.move(3, 3)
    await rest(page)
    const frames = await page.evaluate(() => window.room.frames)
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => window.room.frames)).toBe(frames)
  }
  await expectNoFrames()
  await takeOut(page, await canOf(page, 4))
  await expectNoFrames()
})

test('without WebGL, the card of a film is a plain sheet', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (...values: unknown[]) => unknown
    Reflect.set(HTMLCanvasElement.prototype, 'getContext', function (this: HTMLCanvasElement, type: string, ...more: unknown[]) { return type.startsWith('webgl') ? null : getContext.call(this, type, ...more) })
  })
  await page.goto('/?room=films')
  await page.locator('.mirror [data-item]').first().click()
  // An element only for screen readers has one pixel, and Playwright calls it visible.
  await expect.poll(async () => (await openFilm(page).getByText('1931').boundingBox())?.width ?? 0).toBeGreaterThan(20)
  await openFilm(page).getByRole('button', { name: 'Put back' }).click()
  await expect(openFilm(page)).toHaveCount(0)
})

test('the change between the books and the films leaves nothing behind', { tag: NIGHTLY }, async ({ page }) => {
  await openFilms(page)
  const held = () => page.evaluate(() => {
    const { memory, programs } = window.room.engine.renderer.info
    return { geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0 }
  })
  const itemIds = () => page.evaluate(() => window.room.books.map(({ itemId }) => itemId))
  const films = new Set(await itemIds())
  const enter = async (id: string) => {
    await page.evaluate((id) => window.room.enterRoom(id), id)
    await rest(page)
    await restTexts(page)
    await rest(page)
    const { stats, budgets } = await page.evaluate(() => {
      window.room.engine.takePicture()
      return { stats: window.room.stats, budgets: window.room.engine.description.budgets }
    })
    for (const key of ['lights', 'textures', 'textBytes', 'drawCalls', 'triangles'] as const) expect.soft(stats[key], `${id}: ${key}`).toBeLessThanOrEqual(budgets[key])
    // Each room has its own library, and a film must not stand among the books.
    if (id === 'books') {
      const books = await itemIds()
      expect(books.length).toBeGreaterThan(20)
      expect(books.filter((itemId) => films.has(itemId))).toEqual([])
      return
    }
    // The can in front of the reader has its own forms and pictures.
    await takeOut(page, await canOf(page, 4))
    await putBack(page)
  }
  await enter('books')
  await enter('films')
  const first = await held()
  await enter('books')
  await enter('films')
  expect(await held()).toEqual(first)
})

const areEqual = (a: Can[], b: Can[]) => { expect(a.map(({ itemId }) => itemId)).toEqual(b.map(({ itemId }) => itemId)) }
test('a can that goes back stands at its old place, also when the reader changes their mind on the way', async ({ page }) => {
  await openFilms(page, '')
  const before = await cansOf(page)
  const can = await canOf(page, 4)
  await page.mouse.click(can.x, can.y)
  await expect.poll(async () => (await pulled(page)).way).toBeGreaterThan(0.3)
  await putBack(page)
  areEqual(await cansOf(page), before)
})
