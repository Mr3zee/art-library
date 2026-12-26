import { expect, type Locator, type Page } from '@playwright/test'
import { findPaleWords, readSheet, turnLampOff } from './contrast.ts'
import { expectFreeControls } from './controls.ts'
import { installRecorder, record } from './recorder.ts'
import { announced, findProblems, logDifference, MOST_DIFFERENT, MOST_VALUES, NIGHTLY, openWithoutScene, press, rest, restTexts, slip, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'
import { findInkOnOtherPapers, LEAST_SIZE, readSizes } from './words.ts'

/** A film of the first shelf without a line, one with a line of 2012, and the first film of the trolley. */
const FRESH = 4
const WATCHED = 6
const TODAY = 'Watched today'

async function openRoom(page: Page, options = '') {
  await page.goto(`/?room=films&${options}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
}

const cansOf = (page: Page, area: 'bookcase' | 'cart' = 'bookcase') => page.evaluate((area) => window.room.books
  .filter((can) => can.area === area && can.mode === 'shelf' && can.top > window.room.openings[area].top - 4 && can.bottom < window.room.openings[area].bottom + 4)
  .sort((a, b) => a.board - b.board || a.x - b.x)
  .map(({ itemId, title, left, right, top, bottom }) => ({ itemId, title, kind: window.room.engine.field.bookOf(itemId)?.kind, x: (left + right) / 2, y: (top + bottom) / 2 })), area)

const cardOf = (page: Page) => page.locator('.film-page')
const pulled = (page: Page) => page.evaluate(() => ({ away: window.room.engine.pulled.awayId, way: window.room.engine.pulled.progress, lid: window.room.engine.pulled.openAngle }))

async function openCan(page: Page, index = FRESH, area?: 'cart') {
  const can = (await cansOf(page, area)).at(index)
  if (!can) throw new Error('There is no can.')
  await page.mouse.click(can.x, can.y)
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
  return can
}
async function closeCan(page: Page) {
  await page.keyboard.press('Escape')
  await expect.poll(() => pulled(page), 'The can never goes back.').toEqual({ away: null, way: 0, lid: 0 })
  await rest(page)
}

const button = (page: Page, name: string | RegExp) => cardOf(page).getByRole('button', { name, exact: true })
const leader = (page: Page) => cardOf(page).locator('.film-leader')
const statusCard = (page: Page) => page.getByRole('dialog', { name: 'Statuses' })

/** What the server has: the room asks it again, as when the reader comes back to this page. */
async function onServer(page: Page, itemId: string) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await rest(page)
  return page.evaluate((itemId) => {
    const film = window.room.engine.field.bookOf(itemId)
    if (!film) throw new Error('The film is gone.')
    const { reads, crossedOut, opinion, media, ribbon } = film
    return {
      lines: reads.map(({ date, venue, rating, review }) => ({ date, venue: venue?.id ?? null, rating: rating?.quarters ?? null, review })),
      crossed: crossedOut.map(({ text }) => text), opinion: opinion?.review ?? null, media: [...media], status: ribbon?.status ?? ribbon?.name ?? null,
    }
  }, itemId)
}

async function writeShowing(page: Page, date: string, { venue, rating, review = '' }: { venue?: string; rating?: number; review?: string } = {}) {
  await button(page, 'Write a line').click()
  await cardOf(page).getByRole('textbox', { name: 'Date of show' }).fill(date)
  if (rating !== undefined) await button(page, `${String(rating)} of 10`).click()
  if (venue) await button(page, venue).click()
  await cardOf(page).getByRole('textbox', { name: 'Review' }).fill(review)
  await button(page, /^Write it down/).click()
  await expect(button(page, `Change the line of ${date}`)).toBeEnabled()
}

test('the card of a film takes a showing with its place, a rating, and a review, and the reader changes it', async ({ page }) => {
  await openRoom(page)
  const { itemId, title } = await openCan(page)
  await expect(cardOf(page)).toHaveAccessibleName(title)
  await expect(cardOf(page).getByRole('group', { name: 'Print inspection card' })).toBeFocused()
  await writeShowing(page, 'May 2024', { venue: 'Cinema', rating: 8, review: 'The last reel is the best.' })
  await expect(announced(page)).toHaveText('The line of May 2024 is on the card.')
  await expect(cardOf(page).locator('.page-venue')).toHaveText('Cinema')
  const [first] = (await onServer(page, itemId)).lines
  expect(first).toMatchObject({ date: '2024-05', rating: 32, review: 'The last reel is the best.' })
  expect(first?.venue).toMatch(/cinema/)

  await button(page, 'Change the line of May 2024').click()
  await expect(button(page, 'Cinema')).toHaveAttribute('aria-pressed', 'true')
  // The second press takes the stamp away.
  await button(page, 'Cinema').click()
  await expect(button(page, 'Cinema')).toHaveAttribute('aria-pressed', 'false')
  await button(page, 'At home').click()
  // The wheel of the stamp turns in quarters.
  await button(page, '7 of 10').focus()
  await page.keyboard.press('7')
  await page.keyboard.press('ArrowUp')
  await button(page, /^Write it down/).click()
  await expect(cardOf(page).locator('.page-venue')).toHaveText('At home')
  await expect.poll(async () => (await onServer(page, itemId)).lines).toEqual([expect.objectContaining({ date: '2024-05', rating: 29 })])
  await rest(page)
  expect(await findProblems(page)).toEqual([])
})

test('a showing is crossed out, written again, and rubbed out in two steps', async ({ page }) => {
  await openRoom(page)
  const { itemId } = await openCan(page)
  await writeShowing(page, '2024', { review: 'Too long.' })
  const cross = async () => {
    await button(page, 'Change the line of 2024').click()
    await button(page, 'Cross out the line').click()
    await expect(crossed).toHaveAttribute('aria-disabled', 'false')
    await rest(page)
  }
  const crossed = cardOf(page).getByRole('button', { name: /^Crossed out: showing of 2024/ })
  await cross()
  expect(await onServer(page, itemId)).toMatchObject({ lines: [], crossed: ['Too long.'] })
  await crossed.click()
  await button(page, 'Write it again').click()
  await expect(button(page, 'Change the line of 2024')).toBeFocused()
  expect(await onServer(page, itemId)).toMatchObject({ lines: [{ review: 'Too long.' }], crossed: [] })

  await cross()
  await crossed.click()
  await button(page, /^Rub it out/).click()
  await expect(button(page, /^Rub all of it out/)).toBeVisible()
  await rest(page)
  expect((await onServer(page, itemId)).crossed, 'The first press removes nothing.').toEqual(['Too long.'])
  await button(page, /^Rub all of it out/).click()
  await expect(crossed).toHaveCount(0)
  expect(await onServer(page, itemId)).toMatchObject({ lines: [], crossed: [] })
})

test('the card of a film takes the line "Not finished", and then a press on "Watched today" writes a showing', async ({ page }) => {
  await openRoom(page)
  const { itemId } = await openCan(page)
  await expect(button(page, TODAY)).toHaveCount(0)
  await button(page, 'Not finished? Write why').click()
  await cardOf(page).getByRole('textbox', { name: 'Review' }).fill('The projector broke.')
  await button(page, /^Write it down/).click()
  await expect(announced(page)).toHaveText('The line “Not finished” is on the card.')
  expect(await onServer(page, itemId)).toMatchObject({ opinion: 'The projector broke.', lines: [] })
  await button(page, TODAY).click()
  await expect.poll(async () => (await onServer(page, itemId)).lines.length).toBe(1)
  const today = await page.evaluate(() => { const now = new Date(); return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-') })
  expect((await onServer(page, itemId)).lines[0]?.date).toBe(today)
})

test('the stamps on the card say which copies the reader owns', async ({ page }) => {
  await openRoom(page)
  const { itemId } = await openCan(page)
  const before = (await onServer(page, itemId)).media
  for (const name of ['VHS', '4K']) {
    const isOwned = await button(page, name).getAttribute('aria-pressed') === 'true'
    await button(page, name).click()
    await expect(button(page, name)).toHaveAttribute('aria-pressed', String(!isOwned))
    await rest(page)
  }
  await expect(announced(page)).toHaveText(/^Your copies: .+\.$|^You own no copy\.$/)
  const changed = before.includes('VHS') ? before.filter((each) => each !== 'VHS') : [...before, 'VHS']
  const both = changed.includes('UHD_BLU_RAY') ? changed.filter((each) => each !== 'UHD_BLU_RAY') : [...changed, 'UHD_BLU_RAY']
  expect(new Set((await onServer(page, itemId)).media)).toEqual(new Set(both))
})

test('the reader pulls the leader, and the card with the statuses gives the film another one', async ({ page }) => {
  await openRoom(page)
  const { itemId } = await openCan(page)
  await expect(leader(page)).toHaveAccessibleName('Status: Not watched')
  await leader(page).click()
  await expect(statusCard(page)).toBeVisible()
  await rest(page)
  await statusCard(page).getByRole('button', { name: 'Watching', exact: true }).click()
  await expect(leader(page)).toHaveAccessibleName('Status: Watching')
  await expect(statusCard(page)).toHaveCount(0)
  await expect(announced(page)).toHaveText('The leader says Watching now.')
  await rest(page)
  expect((await onServer(page, itemId)).status).toBe('IN_PROGRESS')

  // A status of the reader.
  await leader(page).click()
  await rest(page)
  await statusCard(page).getByRole('button', { name: 'New status' }).click()
  const own = page.getByRole('dialog', { name: 'Status of your own' })
  await own.getByRole('textbox', { name: 'Name of the status' }).fill('At the club')
  await own.getByRole('button', { name: 'Color 3 of' }).click()
  await own.getByRole('button', { name: 'Write it down and save the status' }).click()
  await expect(statusCard(page).getByRole('button', { name: 'At the club', exact: true })).toBeVisible()
  await rest(page)
  await statusCard(page).getByRole('button', { name: 'At the club', exact: true }).click()
  await expect(leader(page)).toHaveAccessibleName('Status: At the club')
  await rest(page)
  expect((await onServer(page, itemId)).status).toContain('At the club')
  expect(await page.locator('.film-page, .paper').allInnerTexts().then((all) => all.join(' '))).not.toMatch(/ribbon|book/i)
})

test('a film on the trolley has a leader without a word, and a pull says why', async ({ page }) => {
  await openRoom(page)
  await openCan(page, 0, 'cart')
  await expect(leader(page)).toHaveAccessibleName('No status yet')
  await leader(page).click()
  await expect(cardOf(page).getByRole('status')).toBeVisible()
  await expect(statusCard(page)).toHaveCount(0)
})

test('Escape goes back one step at a time, and a line that isn\'t ready waits in its can', async ({ page }) => {
  await openRoom(page)
  const { itemId } = await openCan(page)
  await button(page, 'Private note').click()
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
  await rest(page)
  await page.keyboard.type('Lent to nobody.')
  await page.keyboard.press('Escape')
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
  await expect(announced(page)).toHaveText('The private note is under its clip. Only you see it.')
  await rest(page)
  await leader(page).click()
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(statusCard(page)).toHaveCount(0)
  await expect(leader(page)).toBeFocused()
  await rest(page)
  await button(page, 'Write a line').click()
  await cardOf(page).getByRole('textbox', { name: 'Review' }).fill('Half a line')
  // A press beside the papers puts the can back, and the line stays in it.
  await page.mouse.click(4, 640)
  await expect.poll(() => pulled(page)).toEqual({ away: null, way: 0, lid: 0 })
  await rest(page)
  await openCan(page, WATCHED)
  await expect(cardOf(page).getByRole('textbox', { name: 'Review' })).toHaveCount(0)
  await closeCan(page)
  await page.locator(`.mirror [data-item="${itemId}"]`).press('Enter')
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  await expect(cardOf(page).getByRole('textbox', { name: 'Review' })).toHaveValue('Half a line')
  await page.keyboard.press('Escape')
  await expect(cardOf(page).getByRole('textbox', { name: 'Review' })).toHaveCount(0)
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  await closeCan(page)
})

test('the keyboard alone opens a can, writes a showing, and puts the can back', async ({ page }) => {
  await openRoom(page)
  const can = (await cansOf(page)).at(FRESH)
  const place = page.locator(`.mirror [data-item="${can?.itemId ?? ''}"]`)
  await place.focus()
  await page.keyboard.press('Enter')
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '')
  const seen: string[] = []
  for (let step = 0; step < 12; step++) {
    await page.keyboard.press('Tab')
    seen.push(await focused())
  }
  for (const name of ['VHS', 'Digital', 'Write a line', 'Private note', 'Status: Not watched', 'Put back']) expect(seen, `Tab reaches ${name}.`).toContain(name)
  await button(page, 'Write a line').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.type('2023')
  await page.keyboard.press('Control+Enter')
  await expect(button(page, 'Change the line of 2023')).toBeEnabled()
  await expect(button(page, 'Write a line')).toBeFocused()
  await button(page, 'Put back').focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => pulled(page)).toEqual({ away: null, way: 0, lid: 0 })
  await expect(cardOf(page)).toHaveCount(0)
  await expect(place).toBeFocused()
})

test('a failed save of a showing comes on the slip, and "Try again" saves it', async ({ page }) => {
  await openRoom(page)
  const { itemId } = await openCan(page)
  await button(page, 'Write a line').click()
  await cardOf(page).getByRole('textbox', { name: 'Date of show' }).fill('2022')
  await page.evaluate(() => { window.room.failNextChange() })
  await button(page, /^Write it down/).click()
  await expect(slip(page)).toBeVisible()
  await rest(page)
  // The slip lies on the can, so the reader sees the line that failed.
  const [paper, card] = [await slip(page).boundingBox(), await cardOf(page).locator('.film-card').boundingBox()]
  expect((paper?.x ?? 0) + (paper?.width ?? 0)).toBeLessThanOrEqual(card?.x ?? 0)
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(button(page, 'Change the line of 2022')).toBeEnabled()
  expect((await onServer(page, itemId)).lines).toEqual([expect.objectContaining({ date: '2022' })])
})

test('another device puts the open film into the crate: the can closes, the slip says why, and the text is there again', async ({ page }) => {
  await openRoom(page)
  const { itemId, x, y } = await openCan(page)
  await button(page, 'Write a line').click()
  await cardOf(page).getByRole('textbox', { name: 'Review' }).fill('Too late')
  await page.evaluate((id) => window.room.changeElsewhere('PUT', id), itemId)
  await expect(slip(page)).toContainText('Another device put the film in the crate. Your text is kept.')
  await expect(slip(page).getByRole('button')).toHaveText(['Put away'])
  await expect(cardOf(page)).toHaveCount(0)
  await rest(page)
  await slip(page).getByRole('button', { name: 'Put away' }).click()
  await expect(slip(page)).toHaveCount(0)
  await page.evaluate((id) => window.room.changeElsewhere('TAKE_BACK', id), itemId)
  await expect.poll(async () => (await cansOf(page)).map((can) => can.itemId)).toContain(itemId)
  await rest(page)
  await page.mouse.click(x, y)
  await expect(cardOf(page).getByRole('textbox', { name: 'Review' })).toHaveValue('Too late')
})

test('the reader can\'t leave the film room while a can is open, and the sign says why', async ({ page }) => {
  await openRoom(page)
  await openCan(page)
  const before = page.url()
  await page.keyboard.press('Shift+ArrowLeft')
  await rest(page)
  expect(await page.evaluate(() => window.room.engine.description.id)).toBe('films')
  expect(page.url()).toBe(before)
  await expect(announced(page)).not.toHaveText('')
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
})

test('a can from the crate opens, and its reader can change nothing', async ({ page }) => {
  await openRoom(page)
  const can = (await cansOf(page)).at(WATCHED)
  const place = page.locator(`.mirror [data-item="${can?.itemId ?? ''}"]`)
  await place.focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  const crated = page.locator(`[data-object="crate-book ${can?.itemId ?? ''}"]`)
  await crated.press('Enter')
  await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
  await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await expect(cardOf(page)).toHaveAccessibleName(/, in the crate “Give away”$/)
  await expect(cardOf(page).getByText('2016')).toBeVisible()
  await expect(cardOf(page).getByRole('textbox')).toHaveCount(0)
  expect(await cardOf(page).getByRole('button').evaluateAll((all) => all.map((each) => each.getAttribute('aria-label') ?? each.textContent))).toEqual(expect.not.arrayContaining(['Write a line', 'VHS', 'DVD', 'Digital']))
  await expect(leader(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect.poll(() => pulled(page)).toEqual({ away: null, way: 0, lid: 0 })
})

test('a series stays on its board when a reader presses it or its key, and in the crate it has no word that opens it', async ({ page }) => {
  await openRoom(page)
  await press(page, 'lever')
  await rest(page)
  const series = (await cansOf(page)).find(({ kind }) => kind === 'SERIES')
  if (!series) throw new Error('There is no series in the view.')
  await page.mouse.click(series.x, series.y)
  await rest(page)
  expect(await pulled(page)).toEqual({ away: null, way: 0, lid: 0 })
  await page.locator(`.mirror [data-item="${series.itemId}"]`).focus()
  await page.keyboard.press('Enter')
  await rest(page)
  expect(await pulled(page)).toEqual({ away: null, way: 0, lid: 0 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  await page.locator(`[data-object="crate-book ${series.itemId}"]`).press('Enter')
  const strip = page.locator('.crate-strip')
  await expect(strip.getByRole('button', { name: /^Put it back on / })).toBeVisible()
  await expect(strip.getByRole('button', { name: 'Open it' })).toHaveCount(0)
})

test('a can whose papers don\'t load goes back, and the slip opens it again', async ({ page, browserName }) => {
  // The dev server and the build have different names for the script.
  let isDown = true
  await page.route(/filmPapers/, (route) => (isDown ? route.abort() : route.continue()))
  await openRoom(page)
  const can = (await cansOf(page)).at(FRESH)
  await page.mouse.click(can?.x ?? 0, can?.y ?? 0)
  await expect(slip(page)).toContainText('The can doesn’t open now.')
  await expect.poll(() => pulled(page)).toEqual({ away: null, way: 0, lid: 0 })
  // Firefox and WebKit keep the failure of a script for the life of the page.
  if (browserName !== 'chromium') return
  isDown = false
  await rest(page)
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(slip(page)).toHaveCount(0)
})

/** All ways of the open can and its papers, in an order that works. Each one ends at rest. */
const MOTIONS: { name: string; run: (page: Page) => Promise<void> }[] = [
  { name: 'the can opens', run: async (page) => { await openCan(page) } },
  { name: 'the note comes out', run: async (page) => { await button(page, 'Private note').click(); await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out') } },
  { name: 'the note goes back', run: async (page) => { await page.keyboard.press('Escape'); await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in') } },
  { name: 'the ink pad comes', run: async (page) => { await button(page, 'Write a line').click() } },
  { name: 'a stamp prints the place', run: async (page) => { await button(page, 'Cinema').click() } },
  { name: 'a stamp prints the rating', run: async (page) => { await button(page, '8 of 10').click() } },
  { name: 'the line is written', run: async (page) => { await button(page, /^Write it down/).click(); await expect(button(page, /^Change the line/).first()).toBeEnabled() } },
  { name: 'the statuses come', run: async (page) => { await leader(page).click(); await expect(statusCard(page)).toBeVisible() } },
  { name: 'the leader changes', run: async (page) => { await statusCard(page).getByRole('button', { name: 'Watching', exact: true }).click(); await expect(statusCard(page)).toHaveCount(0) } },
  { name: 'the can closes', run: closeCan },
  { name: 'the can at the end of a row opens', run: async (page) => { await openCan(page, 0) } },
  { name: 'it closes', run: closeCan },
  { name: 'a can of the trolley opens', run: async (page) => { await openCan(page, 0, 'cart') } },
  { name: 'it closes on the trolley', run: closeCan },
]

test('nothing goes through another thing while a can opens, and its papers come out', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  for (const { name, run } of MOTIONS) await expectSolid(page, name, () => run(page))
})

test('each frame of an open can is a part of the complete picture', { tag: NIGHTLY }, async ({ page }) => {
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

test('the open can keeps the budgets of its room in each motion, and no shader compiles', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, 'books=2000')
  await installRecorder(page)
  const budgets = await page.evaluate(() => window.room.engine.description.budgets)
  for (const { name, run } of MOTIONS) {
    const { frames } = await record(page, () => run(page), rest)
    const most = (key: 'drawCalls' | 'triangles' | 'programs' | 'bufferBytes' | 'textureBytes') => Math.max(0, ...frames.map((frame) => frame[key]))
    const { textures } = await page.evaluate(() => window.room.stats)
    if (process.env['BUDGET_LOG']) console.log(name, Object.fromEntries((['drawCalls', 'triangles', 'programs', 'bufferBytes', 'textureBytes'] as const).map((key) => [key, most(key)])), textures)
    expect.soft(most('programs'), `${name}: a shader compiles.`).toBe(0)
    for (const key of ['drawCalls', 'triangles'] as const) expect.soft(most(key), `${name}: ${key}`).toBeLessThanOrEqual(budgets[key])
    expect.soft(textures, `${name}: textures`).toBeLessThanOrEqual(budgets.textures)
  }
})

test('an open can with its papers draws no frames at rest', async ({ page }) => {
  await openRoom(page)
  await openCan(page)
  const expectNoFrames = async () => {
    await page.mouse.move(3, 3)
    await rest(page)
    const frames = await page.evaluate(() => window.room.frames)
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => window.room.frames)).toBe(frames)
  }
  await expectNoFrames()
  await leader(page).click()
  await expectNoFrames()
})

test('ten openings leave nothing behind', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  const held = () => page.evaluate(() => {
    const { memory, programs } = window.room.engine.renderer.info
    return { geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0 }
  })
  const round = async (index: number) => {
    await openCan(page, index)
    await button(page, /private note|^Private note/i).first().click()
    await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
    await rest(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
    await rest(page)
    await closeCan(page)
  }
  await round(0)
  const first = await held()
  for (let index = 1; index <= 10; index++) await round(index % 8)
  expect(await held()).toEqual(first)
})

/** The status on the leader has bold letters of 21 pixels, and WCAG asks for 3 there. At night, the 3D things of the room are dark. */
const LEADER_CONTRAST = { day: 3, night: 1.45 }
for (const language of ['en', 'test']) {
  test(`all words of the open can are readable by day and at night, language ${language}`, { tag: NIGHTLY }, async ({ page }) => {
    await openRoom(page, language === 'test' ? 'language=test' : '')
    const card = cardOf(page)
    const check = async (name: string) => {
      await rest(page)
      const sizes = await readSizes(page)
      if (process.env['BUDGET_LOG']) console.log(language, name, 'smallest', sizes.sort((a, b) => a.size - b.size)[0])
      expect.soft(sizes.filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
      expect.soft(await findInkOnOtherPapers(page), name).toEqual([])
      expect.soft(await cutWords(card), `${name}: a word is cut`).toEqual([])
      expect.soft(await findPaleWords(page, name)).toEqual([])
    }
    for (const time of ['day', 'night'] as const) {
      if (time === 'night') await turnLampOff(page)
      await openCan(page)
      await check(`${time}, card`)
      const box = await leader(page).boundingBox()
      const clip = { x: (box?.x ?? 0) + 14, y: (box?.y ?? 0) + 10, width: 70, height: (box?.height ?? 0) - 20 }
      const contrast = Math.max((await readSheet(page, clip)).contrast, (await readSheet(page, clip, true)).contrast)
      if (process.env['BUDGET_LOG']) console.log(time, 'leader', contrast.toFixed(2))
      expect.soft(contrast, `${time}: the leader`).toBeGreaterThan(LEADER_CONTRAST[time])
      await card.locator('.page-lines button').first().click()
      await check(`${time}, form`)
      await page.keyboard.press('Escape')
      await rest(page)
      await card.locator('.note-corner').click()
      await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
      await check(`${time}, note`)
      await page.keyboard.press('Escape')
      await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
      await rest(page)
      await leader(page).click()
      await check(`${time}, statuses`)
      await page.keyboard.press('Escape')
      await rest(page)
      await closeCan(page)
    }
  })
}

for (const [width, height] of [[1150, 650], [820, 600], [390, 844]] as const) {
  test.describe(`at ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height } })

    /** Opens each paper of the open film, and looks at all controls that are there then. */
    const checkPapers = async (page: Page, ...always: RegExp[]) => {
      /** Without the scene, only the CSS moves the papers. */
      const settle = async () => {
        if (await page.evaluate(() => 'room' in window)) await rest(page)
        else await expect.poll(() => page.evaluate(() => document.getAnimations().filter(({ playState }) => playState === 'running').length)).toBe(0)
      }
      await expectFreeControls(page, 'at rest', /^Label: /, /^Write a line/, /^VHS$/, /^Private note|private note/, /^Status/, ...always)
      await leader(page).click()
      await expect(statusCard(page)).toBeVisible()
      await settle()
      await expectFreeControls(page, 'with the status card', /Watched/)
      await page.keyboard.press('Escape')
      await expect(statusCard(page)).toBeHidden()
      await settle()
      await button(page, 'Write a line').click()
      // The form comes a moment after the press, and then it opens.
      await expect(page.locator('.entry')).toBeVisible()
      await settle()
      await expectFreeControls(page, 'with a new line', /^Cinema$/, /^Write it down/, ...always)
      await page.keyboard.press('Escape')
      await expect(page.locator('.entry')).toHaveCount(0)
      await page.locator('.note-corner').click()
      await expect(page.locator('.note-sheet textarea')).toBeVisible()
      await settle()
      await expectFreeControls(page, 'with the private note', ...always)
      await page.keyboard.press('Escape')
      await settle()
    }

    test(`no control of the open film lies under another thing, ${String(width)}x${String(height)}`, async ({ page }) => {
      await openRoom(page)
      const { itemId } = await openCan(page, 0)
      await checkPapers(page)
      await closeCan(page)
      await page.locator(`.mirror [data-item="${itemId}"]`).focus()
      await page.keyboard.press('Space')
      await page.keyboard.press('Delete')
      await page.locator(`[data-object="crate-book ${itemId}"]`).press('Enter')
      await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
      await expect(cardOf(page)).toHaveAttribute('data-ready', 'true')
      await rest(page)
      await expectFreeControls(page, 'in the crate', /^Label: /, /rivate note/)
      await page.locator('.note-corner').click()
      await rest(page)
      await expectFreeControls(page, 'in the crate, with the private note')
    })

    test(`without WebGL, no control of the open film lies under another thing, ${String(width)}x${String(height)}`, async ({ page }) => {
      await openWithoutScene(page, '/?room=films')
      const film = page.locator('.mirror [data-item]').first()
      const itemId = await film.getAttribute('data-item')
      await film.click()
      await expect(cardOf(page).getByText('1931')).toBeVisible()
      /** The sheet and each thing on it are inside of the window. */
      const expectInside = async () => {
        const { left, right, top, bottom, scroll } = await cardOf(page).evaluate((sheet) => {
          const { left, right, top, bottom } = sheet.getBoundingClientRect()
          return { left, right, top, bottom, scroll: sheet.scrollWidth - sheet.clientWidth }
        })
        expect.soft(Math.min(left, top, width - right, height - bottom), 'The sheet goes out of the window.').toBeGreaterThanOrEqual(0)
        expect.soft(scroll, 'A part of the sheet is wider than the sheet.').toBe(0)
      }
      await expectInside()
      await checkPapers(page, /^Put back$/)
      await cardOf(page).getByRole('button', { name: 'Put back', exact: true }).click()
      await expect(cardOf(page)).toHaveCount(0)
      await film.focus()
      await page.keyboard.press('Space')
      await page.keyboard.press('Delete')
      await page.locator(`[data-object="crate-book ${itemId ?? ''}"]`).click()
      await page.getByRole('button', { name: 'Open it' }).click()
      await expect(cardOf(page).getByText('1931')).toBeVisible()
      await expectInside()
      await expectFreeControls(page, 'in the crate', /^Label: /, /^Put back$/)
      await page.locator('.note-corner').click()
      await expect(page.locator('.note-sheet')).toBeVisible()
      await expectFreeControls(page, 'in the crate, with the private note', /^Put back$/)
      await page.keyboard.press('Escape')
      await expect(page.locator('.note-sheet')).toHaveCount(0)
      await cardOf(page).getByRole('button', { name: 'Put back', exact: true }).click()
      await expect(cardOf(page)).toHaveCount(0)
    })
  })
}

/** The words on the card that don't fit into their box. A title and names can be longer than their box, and they end with dots there. */
const cutWords = (card: Locator) => card.evaluate((root) => [...root.querySelectorAll<HTMLElement>('.film-card button, .film-card small, .film-card h2, .film-card .entry-hint, .page-columns span, .page-foot > *')].flatMap((element) => {
  const paper = element.closest('.film-card')?.getBoundingClientRect()
  const { left, right, bottom, width } = element.getBoundingClientRect()
  const foot = element.closest('.page-foot')?.getBoundingClientRect()
  const isCut = element.scrollWidth > Math.ceil(width) + 1 || (paper && (left < paper.left || right > paper.right)) || (foot && bottom > foot.bottom + 1)
  return isCut ? [element.textContent] : []
}))
