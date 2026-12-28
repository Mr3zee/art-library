import { expect, type Page } from '@playwright/test'
import type { BookcaseView } from 'art-library-client'
import { findPaleWords, readSheet, turnLampOff } from './contrast.ts'
import { expectFreeControls } from './controls.ts'
import { expectInBudget, TEXTURES_OF_OPEN_THINGS } from './knownExcess.ts'
import { installRecorder, record } from './recorder.ts'
import { announced, logDifference, MOST_DIFFERENT, MOST_VALUES, NIGHTLY, openWithoutScene, pass, rest, restTexts, slip, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'
import { findInkOnOtherPapers, LEAST_SIZE, readSizes } from './words.ts'

/** The open travel case: its strip, the can of a season, and the cards. */
async function openRoom(page: Page, options = '') {
  await page.goto(`/?room=films&${options}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
}

const table = (page: Page) => page.locator('.series-page')
const cardOf = (page: Page) => page.locator('.series-card-page')
const rows = (page: Page) => page.locator('.strip-rows li')
const can = (page: Page) => page.locator('.series-can')
const head = (page: Page) => page.locator('.strip-head')
const statusCard = (page: Page) => page.getByRole('dialog', { name: 'Statuses' })
const pulled = (page: Page) => page.evaluate(() => ({ away: window.room.engine.pulled.awayId, way: window.room.engine.pulled.progress, wall: window.room.engine.pulled.openAngle }))
const place = (page: Page, itemId: string) => page.locator(`.mirror [data-item="${itemId}"]`)

/** Finds a series, and brings its board into the view. */
async function find(page: Page, seasons: number, area = 'bookcase') {
  const itemId = await page.evaluate(({ seasons, area }) => {
    const { field, room, travels } = window.room.engine
    const found = field.places.find((each) => each.area === area && each.book.case?.seasons === seasons)
    if (!found) throw new Error(`There is no series with ${String(seasons)} seasons.`)
    const now = Math.round(travels.bookcase.position / room.row)
    if (area === 'bookcase' && (found.board < now || found.board >= now + room.visibleRows)) travels.bookcase.stepBy(found.board - now)
    return found.book.ownerId
  }, { seasons, area })
  await rest(page)
  return itemId
}

async function openSeries(page: Page, seasons: number, area?: string) {
  const itemId = await find(page, seasons, area)
  await place(page, itemId).focus()
  await page.keyboard.press('Enter')
  await expect(table(page)).toHaveAttribute('data-ready', 'true', { timeout: START_LIMIT })
  await rest(page)
  return itemId
}
async function closeSeries(page: Page) {
  await page.keyboard.press('Escape')
  await expect.poll(() => pulled(page), 'The case never goes back.').toEqual({ away: null, way: 0, wall: 0 })
  await rest(page)
}
async function openCan(page: Page) {
  await can(page).click()
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
}
async function closeCard(page: Page) {
  await page.keyboard.press('Escape')
  await expect(cardOf(page)).toHaveCount(0)
  await rest(page)
}
/** A row outside of the view takes no press of the mouse, so the keyboard does it. */
async function takeOut(page: Page, index: number) {
  await rows(page).nth(index).locator('.strip-row').focus()
  await rest(page)
  await page.keyboard.press('Enter')
  await expect(rows(page).nth(index).locator('.strip-row')).toHaveAttribute('aria-current', 'true')
  await rest(page)
  await expect(table(page)).toHaveAttribute('data-ready', 'true')
}

/** What the server has for a season: the room asks it again. */
async function onServer(page: Page, index: number) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await rest(page)
  const row = rows(page).nth(index)
  return row.locator('.strip-ring[aria-pressed="true"]').count()
}

for (const [seasons, width] of [[1, 44], [5, 109], [20, 400], [40, 400]] as const) {
  test(`a case of ${String(seasons)} seasons opens with its strip and closes again`, async ({ page }) => {
    await openRoom(page)
    const itemId = await openSeries(page, seasons)
    expect((await pulled(page)).away).toBe(itemId)
    await expect(rows(page)).toHaveCount(seasons)
    const box = await page.evaluate(() => {
      const part = window.room.engine.pulled.solids.parts.find(({ high }) => high[1] === 200 && high[2] < 0)
      return part && part.high[0] - part.low[0]
    })
    expect(box).toBe(width)
    // The row of the can that is out is in the view, with all of its height.
    const { row, view } = await page.evaluate(() => {
      const own = document.querySelector('.strip-row[aria-current="true"]')?.getBoundingClientRect()
      const all = document.querySelector('.strip-view')?.getBoundingClientRect()
      return { row: { top: own?.top ?? 0, bottom: own?.bottom ?? 0 }, view: { top: all?.top ?? 0, bottom: all?.bottom ?? 0, count: (all?.height ?? 0) / (own?.height ?? 1) } }
    })
    expect(view.count).toBeLessThanOrEqual(8.01)
    expect(row.top).toBeGreaterThanOrEqual(view.top - 0.5)
    expect(row.bottom).toBeLessThanOrEqual(view.bottom + 0.5)
    await closeSeries(page)
    await expect(table(page)).toHaveCount(0)
    await expect(place(page, itemId)).toBeFocused()
  })
}

test('a folded case of the trolley opens with its texts, and the print is as wide as the case', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 13, 'cart')
  const { rect, print, width } = await page.evaluate(() => {
    const { pulled } = window.room.engine
    const own = (pulled as unknown as { case: { print: { image: HTMLCanvasElement } | null; body: { mesh: { geometry: { getAttribute: (name: string) => { array: ArrayLike<number> } } } }; size: { thickness: number } } }).case
    return { rect: Array.from(own.body.mesh.geometry.getAttribute('atlasRect').array), print: own.print && { width: own.print.image.width, height: own.print.image.height }, width: own.size.thickness }
  })
  // The shader can't read a cell that goes up: the front has no texts then.
  expect(rect).toEqual([0, 0, 1, 1])
  // The paper has 1.5 mm of the case at each side, and its height is 156 mm.
  expect(((print?.width ?? 0) / (print?.height ?? 1)) * 156 + 3).toBeCloseTo(width, 0)
  await closeSeries(page)
})

test('a can goes back into the case with nothing at its sides: its card and its reel are away before', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 5)
  await openCan(page)
  await page.evaluate(() => {
    const { hand, case: own } = window.room.engine.pulled as unknown as { hand: { card: { visible: boolean }; reel: { visible: boolean } }; case: { springs: { out: { value: number; target: number } } } }
    const seen = { frames: 0, open: 0 }
    Object.assign(window, { seen })
    const look = () => {
      const { value, target } = own.springs.out
      if (target === 0 && value > 0) {
        seen.frames++
        if (hand.card.visible || hand.reel.visible) seen.open++
      }
      requestAnimationFrame(look)
    }
    look()
  })
  // The can of another season comes, so this one goes at once.
  await takeOut(page, 0)
  const { frames, open } = await page.evaluate(() => (window as unknown as { seen: { frames: number; open: number } }).seen)
  expect(frames).toBeGreaterThan(5)
  expect(open).toBe(0)
})

/** The series of the demo that the reader wrote by hand. */
const OWN = 'Grandmother'
async function openOwn(page: Page) {
  await page.locator('.mirror [data-item]', { hasText: OWN }).first().focus()
  await page.keyboard.press('Enter')
  await expect(table(page)).toHaveAttribute('data-ready', 'true')
}

test('the strip runs with the wheel and the arrow keys, and its buttons stay over the rows', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 20)
  const run = () => page.evaluate(() => parseFloat(document.querySelector<HTMLElement>('.strip')?.style.getPropertyValue('--run') ?? '0'))
  const start = await run()
  expect(start).toBeGreaterThan(0)
  const view = await page.locator('.strip-view').boundingBox()
  await page.mouse.move((view?.x ?? 0) + 200, (view?.y ?? 0) + 60)
  await page.mouse.wheel(0, -5000)
  await rest(page)
  expect(await run()).toBe(0)
  await rows(page).nth(0).locator('.strip-row').focus()
  for (let step = 0; step < 11; step++) await page.keyboard.press('ArrowDown')
  await rest(page)
  expect(await run()).toBeGreaterThan(0)
  await expect(rows(page).nth(11).locator('.strip-row')).toBeFocused()
  const [row, all] = [await rows(page).nth(11).boundingBox(), await page.locator('.strip-view').boundingBox()]
  expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual((all?.y ?? 0) + (all?.height ?? 0) + 1)
})

test('a press on a ring punches it, a later one punches all up to it, and the last hole closes again', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 1)
  const rings = rows(page).nth(0).locator('.strip-ring')
  const count = await rings.count()
  await rings.nth(0).click()
  await expect(rings.nth(0)).toHaveAttribute('aria-pressed', 'true')
  expect(await onServer(page, 0)).toBe(1)
  await rings.nth(4).click()
  await expect.poll(() => onServer(page, 0)).toBe(5)
  // An earlier hole does nothing.
  await rings.nth(1).click({ force: true })
  await rest(page)
  expect(await onServer(page, 0)).toBe(5)
  await rings.nth(4).click()
  await expect.poll(() => onServer(page, 0)).toBe(4)
  // The last punch writes nothing. It only offers a line.
  await expect(page.locator('.strip-offer')).toHaveCount(0)
  await rings.nth(count - 1).click()
  await expect(page.locator('.strip-offer')).toHaveCount(1)
  expect(await onServer(page, 0)).toBe(count)
  const lines = () => page.evaluate(() => window.room.engine.field.bookOf(window.room.engine.pulled.awayId ?? '')?.case?.seen)
  expect(await lines()).toBe(0)
  await page.locator('.strip-offer').click()
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await expect(cardOf(page).locator('.page-line')).toHaveCount(0)
  await cardOf(page).getByRole('button', { name: 'Finished today' }).click()
  await expect(cardOf(page).locator('.page-line')).toHaveCount(1)
  await expect.poll(lines).toBe(1)
  // The rings start again, and the line stays.
  await cardOf(page).getByRole('button', { name: 'Watch again' }).click()
  await expect.poll(() => onServer(page, 0)).toBe(0)
  await expect(cardOf(page).locator('.page-line')).toHaveCount(1)
})

test('each demo series, opened, leaves the room at rest, also with its can open', async ({ page }) => {
  test.slow()
  await openRoom(page)
  const expectRest = async (name: string) => {
    await rest(page).catch((error: unknown) => { throw new Error(name, { cause: error }) })
    const frames = await page.evaluate(() => window.room.frames)
    await pass(page, 300)
    expect(await page.evaluate(() => window.room.frames), `frames with ${name}`).toBe(frames)
  }
  const series = await page.evaluate(() => window.room.engine.field.places.flatMap(({ book }) => (book.case && book.caseNumber === 0 ? [{ id: book.ownerId, title: book.title }] : [])))
  expect(series.length).toBeGreaterThan(8)
  for (const { id, title } of series) {
    await place(page, id).focus()
    await page.keyboard.press('Enter')
    await expect(table(page)).toHaveAttribute('data-ready', 'true', { timeout: START_LIMIT })
    await expectRest(`"${title}"`)
    await openCan(page)
    await expectRest(`a can of "${title}"`)
    await closeCard(page)
    await closeSeries(page)
  }
})

test('the dots on the front of the case follow the punches', async ({ page }) => {
  await openRoom(page)
  const itemId = await openSeries(page, 3)
  const print = () => page.evaluate((id) => {
    const { atlas, field } = window.room.engine
    const book = field.bookOf(id)
    const cell = book && atlas.find(book)
    return { states: book?.case?.cans.map(({ state }) => state) ?? [], isPainted: cell?.isPainted, rect: cell?.rect }
  }, itemId)
  const before = await print()
  const season = before.states.lastIndexOf('NOT_STARTED')
  expect(season).toBeGreaterThan(0)
  await rows(page).nth(season).locator('.strip-ring').first().click()
  await expect.poll(async () => (await print()).states[season]).not.toBe('NOT_STARTED')
  await closeSeries(page)
  // The print with other dots has another place in the texture.
  const after = await print()
  expect(after.isPainted).toBe(true)
  expect(after.rect).not.toEqual(before.rect)
})

test('a press on an earlier hole takes the can of its row out', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 5)
  const hole = await rows(page).nth(0).locator('.strip-ring').nth(2).boundingBox()
  await page.mouse.click((hole?.x ?? 0) + (hole?.width ?? 0) / 2, (hole?.y ?? 0) + (hole?.height ?? 0) / 2)
  await expect(rows(page).nth(0).locator('.strip-row')).toHaveAttribute('aria-current', 'true')
  await rest(page)
  expect(await onServer(page, 0)).toBe(await rows(page).nth(0).locator('.strip-ring').count())
})

test('a season with many episodes has a dial, and the reader can type the number', async ({ page }) => {
  await openRoom(page)
  // It has the specials, a year as the number of a season, and seasons with an unknown number of episodes.
  await openOwn(page)
  await rest(page)
  await expect(rows(page).last().locator('.strip-row')).toHaveAccessibleName(/^Specials/)
  await expect(rows(page).nth(1).locator('.strip-row')).toHaveAccessibleName(/^Season 1998/)
  const dial = rows(page).nth(1).locator('.strip-dial')
  await expect(dial).toHaveAttribute('aria-valuenow', '30')
  await dial.click()
  await expect(dial).toHaveAttribute('aria-valuenow', '31')
  await rows(page).nth(1).locator('.strip-counter').click()
  await page.keyboard.type('44')
  await page.keyboard.press('Enter')
  await expect(dial).toHaveAttribute('aria-valuenow', '44')
  await expect(rows(page).nth(1).locator('.strip-row')).toHaveAccessibleName(/44 of 52/)
  // Nobody knows the number of the episodes, so each punch adds a ring.
  const rings = rows(page).last().locator('.strip-ring')
  await expect(rings).toHaveCount(1)
  await rings.first().click()
  await expect(rings).toHaveCount(2)
})

test('a series without a season has one can, and the can brings the card of the series', async ({ page }) => {
  await openRoom(page, 'books=2000')
  const itemId = await page.evaluate(() => {
    const { shelves } = Reflect.get(window.room.engine, 'whole') as BookcaseView
    return shelves.flatMap(({ books }) => books).find(({ book }) => book.case?.seasons === 0)?.book.itemId ?? ''
  })
  await place(page, itemId).focus()
  await rest(page)
  await page.keyboard.press('Enter')
  await expect(table(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await expect(rows(page)).toHaveCount(0)
  await openCan(page)
  await expect(cardOf(page)).toHaveAccessibleName(/^Card of the complete series /)
  await closeCard(page)
  await closeSeries(page)
})

test('the reader can\'t leave the film room while a case is open, and the sign says why', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 5)
  await page.keyboard.press('Shift+ArrowLeft')
  await rest(page)
  expect(await page.evaluate(() => window.room.engine.description.id)).toBe('films')
  await expect(announced(page)).not.toHaveText('')
  await expect(table(page)).toHaveAttribute('data-ready', 'true')
})

test('a hole on the open card and on the strip is the same hole', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 1)
  await openCan(page)
  await cardOf(page).locator('.strip-ring').nth(0).click()
  await expect(rows(page).nth(0).locator('.strip-ring[aria-pressed="true"]')).toHaveCount(1)
  await expect(cardOf(page).locator('.series-ring[data-state="seen"]')).toHaveCount(1)
})

test('the holes on the card of a season look the same on the moving card and on the card at rest', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 1)
  await openCan(page)
  await cardOf(page).locator('.strip-ring').nth(3).click()
  await expect(cardOf(page).locator('.series-ring[data-state="seen"]')).toHaveCount(4)
  await rest(page)
  const place = await cardOf(page).locator('.series-rings svg').boundingBox()
  if (!place) throw new Error('The card has no rings.')
  const clip = { x: Math.floor(place.x), y: Math.floor(place.y), width: Math.ceil(place.width), height: Math.ceil(place.height) }
  const look = async () => {
    await page.mouse.move(2, 2)
    await rest(page)
    return page.evaluate(async (data) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')
      context?.drawImage(image, 0, 0)
      return [...(context?.getImageData(0, 0, image.width, image.height).data ?? [])]
    }, (await page.screenshot({ clip })).toString('base64'))
  }
  const text = await look()
  await page.evaluate(() => { window.room.engine.pulled.setCovered(true, false) })
  await rest(page)
  expect(await page.evaluate(() => window.room.pageText)).toEqual({ picture: 1, elements: 0 })
  const picture = await look()
  const other = text.reduce((sum, value, at) => sum + Math.abs(value - (picture[at] ?? 0)), 0) / text.length
  expect(other).toBeLessThan(6)
})

test('the can of a season has its own card: a showing, a private note, and the line “Not finished”', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 1)
  await openCan(page)
  await expect(cardOf(page)).toHaveAccessibleName(/^Card of Season 1 of /)
  await cardOf(page).getByRole('button', { name: 'Not finished? Write why' }).click()
  await cardOf(page).getByRole('textbox', { name: 'Review' }).fill('The boat never arrives.')
  await cardOf(page).getByRole('button', { name: /^Write it down/ }).click()
  await expect(cardOf(page).getByText('The boat never arrives.')).toBeVisible()
  await rest(page)
  await cardOf(page).getByRole('button', { name: 'Write a line' }).click()
  await cardOf(page).getByRole('textbox', { name: 'Date of show' }).fill('2024')
  await cardOf(page).getByRole('button', { name: '8 of 10', exact: true }).click()
  await cardOf(page).getByRole('button', { name: 'Cinema', exact: true }).click()
  await cardOf(page).getByRole('button', { name: /^Write it down/ }).click()
  await expect(cardOf(page).getByRole('button', { name: 'Change the line of 2024' })).toBeEnabled()
  await rest(page)
  await cardOf(page).locator('.note-corner').click()
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
  await page.locator('.note-sheet textarea').fill('Ask for the second season.')
  await page.keyboard.press('Escape')
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
  await closeCard(page)
  await expect(can(page)).toBeFocused()
  await expect(rows(page).nth(0).locator('.strip-row')).toHaveAccessibleName(/2024/)
  // The card of the series has none of it.
  await head(page).click()
  await expect(cardOf(page)).toHaveAccessibleName(/^Card of the complete series /)
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  await expect(cardOf(page).locator('.page-line')).toHaveCount(0)
})

test('Escape goes back one step at a time, and only the keyboard is enough', async ({ page }) => {
  await openRoom(page)
  const itemId = await openSeries(page, 5)
  await takeOut(page, 1)
  await can(page).focus()
  await page.keyboard.press('Enter')
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await page.locator('.note-corner').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
  await page.keyboard.press('Escape')
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
  await expect(cardOf(page)).toHaveCount(1)
  await rest(page)
  await closeCard(page)
  expect((await pulled(page)).away).toBe(itemId)
  await closeSeries(page)
})

for (const seasons of [1, 5, 20]) test(`a press beside an open case shuts it, and it goes back, seasons: ${String(seasons)}`, async ({ page }) => {
  await openRoom(page)
  const itemId = await openSeries(page, seasons)
  // The strip is a paper, so a press between its buttons isn't a press beside the case.
  const missed = await page.evaluate(() => {
    const { left, top, width, height } = document.querySelector('.strip')?.getBoundingClientRect() ?? new DOMRect()
    const points = Array.from({ length: 400 }, (_, index) => [left + (width * (index % 20 + 0.5)) / 20, top + (height * (Math.floor(index / 20) + 0.5)) / 20] as const)
    return points.filter(([x, y]) => !document.elementFromPoint(x, y)?.closest('.series-page')).length
  })
  expect(missed).toBe(0)
  await expectSolid(page, 'the case goes back', async () => {
    await page.mouse.click(12, 320)
    await expect.poll(() => pulled(page), 'The case never goes back.').toEqual({ away: null, way: 0, wall: 0 })
    await rest(page)
  })
  await expect(table(page)).toHaveCount(0)
  await expect(place(page, itemId)).toHaveCount(1)
})

test('a press beside the card of a season puts the card away, and the next one shuts the case', async ({ page }) => {
  await openRoom(page)
  const itemId = await openSeries(page, 5)
  await openCan(page)
  await page.mouse.click(12, 320)
  await expect(cardOf(page)).toHaveCount(0)
  await rest(page)
  expect((await pulled(page)).away).toBe(itemId)
  await page.mouse.click(12, 320)
  await expect.poll(() => pulled(page), 'The case never goes back.').toEqual({ away: null, way: 0, wall: 0 })
})

for (const seasons of [5, 20]) test(`one press on "Put back" closes a series of ${String(seasons)} seasons, also with a card and its note open`, async ({ page }) => {
  await openRoom(page)
  const itemId = await openSeries(page, seasons)
  await openCan(page)
  await page.locator('.note-corner').click()
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
  await rest(page)
  await table(page).getByRole('button', { name: 'Put back', exact: true }).press('Enter')
  await expect(table(page)).toHaveCount(0)
  await rest(page)
  expect(await pulled(page)).toEqual({ away: null, way: 0, wall: 0 })
  await expect(place(page, itemId)).toBeFocused()
})

test('the status of the series changes on its card, and the strap gets its color', async ({ page }) => {
  await openRoom(page)
  const itemId = await openSeries(page, 1)
  await head(page).click()
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await cardOf(page).locator('.series-status').click()
  await expect(statusCard(page)).toBeVisible()
  await rest(page)
  await statusCard(page).getByRole('button', { name: 'Waiting for the next season', exact: true }).click()
  await expect(statusCard(page)).toHaveCount(0)
  await expect(cardOf(page).locator('.series-status')).toHaveText('Waiting for the next season')
  await rest(page)
  await closeCard(page)
  // The end of the strap opens the same card.
  await page.locator('.series-strap').click()
  await expect(statusCard(page)).toBeVisible()
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(statusCard(page)).toHaveCount(0)
  await rest(page)
  await closeCard(page)
  await closeSeries(page)
  await expect(place(page, itemId)).toHaveText(/Waiting for the next season/)
})

test('a series in the crate opens, and its reader can change nothing', async ({ page }) => {
  await openRoom(page)
  await openCrated(page, await crate(page, 5))
  await rest(page)
  // The papers of a crated series are there before its case.
  const parts = await page.evaluate(() => window.room.engine.pulled.solids.parts.map(({ object }) => object.visible))
  expect(parts.length).toBeGreaterThan(3)
  expect(parts, 'The strip or the can is missing in the case.').not.toContain(false)
  await rest(page)
  await expect(rows(page)).toHaveCount(5)
  await expect(page.locator('.strip-ring, .strip-dial, .strip-offer')).toHaveCount(0)
  await openCan(page)
  await expect(cardOf(page).getByRole('textbox')).toHaveCount(0)
  await expect(cardOf(page).locator('.strip-ring')).toHaveCount(0)
  await expect(cardOf(page).getByRole('button', { name: /Write a line|Watch again|Finished today/ })).toHaveCount(0)
  await closeCard(page)
  await closeSeries(page)
})

test('another device puts the open series into the crate: the case closes, and the slip says why', async ({ page }) => {
  await openRoom(page)
  const itemId = await openSeries(page, 5)
  await openCan(page)
  await page.evaluate((itemId) => window.room.changeElsewhere('PUT', itemId), itemId)
  await expect(slip(page)).toContainText('Another device put the series in the crate.')
  await expect.poll(() => pulled(page)).toEqual({ away: null, way: 0, wall: 0 })
})

test('a punch that isn\'t saved comes on the slip, and "Try again" makes it', async ({ page }) => {
  await openRoom(page)
  await openSeries(page, 1)
  await page.evaluate(() => { window.room.failNextChange() })
  await rows(page).nth(0).locator('.strip-ring').nth(0).click()
  await expect(slip(page)).toBeVisible()
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(slip(page)).toHaveCount(0)
  await expect.poll(() => onServer(page, 0)).toBe(1)
})

async function crate(page: Page, seasons: number): Promise<string> {
  const itemId = await find(page, seasons)
  await place(page, itemId).focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  return itemId
}

async function openCrated(page: Page, itemId: string) {
  await page.locator(`[data-object="crate-book ${itemId}"]`).press('Enter')
  await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
  await expect(table(page)).toHaveAttribute('data-ready', 'true')
}

/** The series that the last motion put into the crate. */
let inCrate = ''

/** All ways of the open case, in an order that works. Each one ends at rest. */
const MOTIONS: { name: string; run: (page: Page) => Promise<void> }[] = [
  { name: 'a case opens', run: async (page) => { await openSeries(page, 5) } },
  { name: 'another can comes out', run: (page) => takeOut(page, 1) },
  { name: 'the can opens', run: openCan },
  { name: 'the note comes out', run: async (page) => { await page.locator('.note-corner').click(); await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out') } },
  { name: 'the note goes back', run: async (page) => { await page.keyboard.press('Escape'); await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in') } },
  { name: 'the ink pad comes', run: async (page) => { await cardOf(page).getByRole('button', { name: 'Write a line' }).click() } },
  { name: 'the ink pad goes', run: async (page) => { await page.keyboard.press('Escape') } },
  { name: 'the can closes', run: closeCard },
  { name: 'the card of the series comes', run: async (page) => { await head(page).click(); await expect(cardOf(page)).toHaveAttribute('data-ready', 'true') } },
  { name: 'the card of the series goes back', run: closeCard },
  { name: 'the case closes', run: closeSeries },
  { name: 'a case of one season opens', run: async (page) => { await openSeries(page, 1) } },
  { name: 'it closes', run: closeSeries },
  { name: 'a case of 20 seasons opens', run: async (page) => { await openSeries(page, 20) } },
  { name: 'its can opens over the case', run: openCan },
  { name: 'its can closes', run: closeCard },
  { name: 'it closes from its card', run: closeSeries },
  { name: 'both cases of a long series come', run: async (page) => { await openSeries(page, 40) } },
  { name: 'they change their places', run: (page) => takeOut(page, 30) },
  { name: 'they go back', run: closeSeries },
  { name: 'a folded case of the trolley opens', run: async (page) => { await openSeries(page, 13, 'cart') } },
  { name: 'it folds and goes back', run: closeSeries },
  { name: 'a case goes into the crate', run: async (page) => { inCrate = await crate(page, 5) } },
  { name: 'a case of the crate opens', run: (page) => openCrated(page, inCrate) },
  { name: 'it goes back into the crate', run: closeSeries },
  { name: 'a long case folds into the crate', run: async (page) => { await crate(page, 10) } },
]

test('nothing goes through another thing while a case opens, and its papers come out', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  for (const { name, run } of MOTIONS) await expectSolid(page, name, () => run(page))
})

test('each frame of an open case is a part of the complete picture', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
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
    const log = await page.evaluate(() => (Reflect.get(window, 'pictures') as { count: number; most: number }[]).splice(0))
    logDifference({ count: Math.max(0, ...log.map(({ count }) => count)), most: Math.max(0, ...log.map(({ most }) => most)) })
    expect.soft(log.filter(({ count, most }) => most > MOST_DIFFERENT || count > MOST_VALUES), name).toEqual([])
  }
})

test('the open case keeps the budgets of its room in each motion, and no shader compiles', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  await installRecorder(page)
  const budgets = await page.evaluate(() => window.room.engine.description.budgets)
  const texturesAfter = new Map<string, number>()
  for (const { name, run } of MOTIONS) {
    const { frames } = await record(page, () => run(page), rest)
    const most = (key: 'drawCalls' | 'triangles' | 'programs') => Math.max(0, ...frames.map((frame) => frame[key]))
    const { textures } = await page.evaluate(() => window.room.stats)
    if (process.env['BUDGET_LOG']) console.log(name, most('drawCalls'), most('triangles'), most('programs'), textures)
    expect.soft(most('programs'), `${name}: a shader compiles.`).toBe(0)
    for (const key of ['drawCalls', 'triangles'] as const) expect.soft(most(key), `${name}: ${key}`).toBeLessThanOrEqual(budgets[key])
    texturesAfter.set(name, textures)
  }
  expectInBudget('textures', texturesAfter, budgets.textures, TEXTURES_OF_OPEN_THINGS)
})

test('an open case with its card draws no frames at rest', async ({ page }) => {
  await openRoom(page)
  const expectNoFrames = async () => {
    await page.mouse.move(3, 3)
    await rest(page)
    const frames = await page.evaluate(() => window.room.frames)
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => window.room.frames)).toBe(frames)
  }
  await openSeries(page, 40)
  await expectNoFrames()
  await openCan(page)
  await expectNoFrames()
})

test('ten openings of a case leave nothing behind', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  const held = () => page.evaluate(() => {
    const { memory, programs } = window.room.engine.renderer.info
    return { geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0 }
  })
  const round = async (seasons: number) => {
    await openSeries(page, seasons)
    await openCan(page)
    await closeCard(page)
    await closeSeries(page)
  }
  for (const seasons of [1, 5, 20, 40]) await round(seasons)
  const first = await held()
  for (let index = 0; index < 10; index++) await round([1, 5, 20, 40][index % 4] ?? 1)
  expect(await held()).toEqual(first)
})

for (const language of ['en', 'test']) {
  test(`all words of the open case are readable by day and at night, language ${language}`, { tag: NIGHTLY }, async ({ page }) => {
    await openRoom(page, language === 'test' ? 'language=test' : '')
    const check = async (name: string) => {
      await rest(page)
      const sizes = await readSizes(page)
      if (process.env['BUDGET_LOG']) console.log(language, name, 'smallest', sizes.sort((a, b) => a.size - b.size)[0])
      expect.soft(sizes.filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
      expect.soft(await findInkOnOtherPapers(page), name).toEqual([])
      expect.soft(await findPaleWords(page, name)).toEqual([])
    }
    for (const time of ['day', 'night'] as const) {
      if (time === 'night') await turnLampOff(page)
      await openSeries(page, 5)
      for (const selector of ['.strip-head', '.strip-rows li:nth-child(2)']) {
        const box = await page.locator(selector).first().boundingBox()
        const { contrast } = await readSheet(page, { x: (box?.x ?? 0) + 8, y: (box?.y ?? 0) + 3, width: (box?.width ?? 0) - 40, height: (box?.height ?? 0) - 6 })
        if (process.env['BUDGET_LOG']) console.log(language, time, selector, contrast.toFixed(2))
        expect.soft(contrast, `${time}: ${selector}`).toBeGreaterThan(4.5)
      }
      await openCan(page)
      await check(`${time}, season`)
      await cardOf(page).getByRole('button').and(page.locator('.page-free')).first().click()
      await check(`${time}, form`)
      await page.keyboard.press('Escape')
      await rest(page)
      await closeCard(page)
      await head(page).click()
      await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
      await check(`${time}, series`)
      await closeCard(page)
      await closeSeries(page)
    }
  })
}

for (const [width, height] of [[1150, 650], [390, 844]] as const) {
  test.describe(`at ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height } })

    test(`no control of the open series lies under another thing, ${String(width)}x${String(height)}`, async ({ page }) => {
      await openRoom(page)
      await openSeries(page, 5)
      await expectFreeControls(page, 'the strip', /^Season 5/, /^Open the can/)
      await openCan(page)
      await expect(cardOf(page).getByRole('button', { name: 'Write a line' })).toBeVisible()
      await cardOf(page).getByRole('button', { name: 'Write a line' }).click()
      await rest(page)
      await expect(cardOf(page).getByRole('textbox', { name: 'Review' })).toBeVisible()
      await page.keyboard.press('Escape')
      await rest(page)
      await closeCard(page)
      await closeSeries(page)
      // Only an own series has a correction.
      await openOwn(page)
      await rest(page)
      await head(page).click()
      await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
      await rest(page)
      await expectFreeControls(page, 'the card of an own series', /^Correct the record$/, /^VHS/)
    })

    test(`without WebGL, the series is a page with its strip and its cards, ${String(width)}x${String(height)}`, async ({ page }) => {
      await openWithoutScene(page, '/?room=films')
      await page.locator('.mirror [data-item]', { hasText: ', 5 seasons,' }).first().click()
      await expect(rows(page)).toHaveCount(5)
      await expectFreeControls(page, 'the strip', /^Season 5/, /^Open the can/, /^Put back$/)
      await can(page).click()
      await expect(cardOf(page).getByRole('button', { name: 'Write a line' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(cardOf(page)).toHaveCount(0)
      await table(page).getByRole('button', { name: 'Put back' }).click()
      await expect(table(page)).toHaveCount(0)
      await page.locator('.mirror [data-item]', { hasText: OWN }).first().click()
      await head(page).click()
      await expect(cardOf(page).getByRole('button', { name: 'Correct the record' })).toBeVisible()
      await expectFreeControls(page, 'the card of an own series', /^Correct the record$/, /^VHS/)
      await table(page).getByRole('button', { name: 'Put back', exact: true }).click()
      await expect(table(page)).toHaveCount(0)
    })
  })
}
