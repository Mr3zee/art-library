import { crc32, deflateSync } from 'node:zlib'
import { expect, type Locator, type Page } from '@playwright/test'
import { findPaleWords, turnLampOff } from './contrast.ts'
import { expectFreeControls } from './controls.ts'
import { installRecorder, record } from './recorder.ts'
import { announced, expectStill, findProblems, logDifference, MOST_DIFFERENT, MOST_VALUES, NIGHTLY, openWithoutScene, press, rest, restTexts, slip, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'
import { findCrowded, LEAST_SIZE, readSizes } from './words.ts'

/** The orange drawer. The seven ones before it have the letters. */
const NEW = 7
/** The only film of the demo that its reader wrote by hand, and a film from a source. */
const OWN = 'Our Summer at Pebble Quay'
const PRINTED = 'Pigeon Ambassador'
const OWN_SERIES = "Grandmother's Weather Report"
const TROLLEY = 'On the wishlist trolley'
const SHELF = 'On a shelf, not watched'

async function openRoom(page: Page, options = '') {
  await page.goto(`/?room=films&${options}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
}

const card = (page: Page) => page.locator('.catalog-card:not([inert])')
const cards = (page: Page) => page.locator('.catalog-card')
const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Kinds of cards' }).getByRole('button', { name, exact: true })
const word = (page: Page, name: string | RegExp) => card(page).getByRole('button', { name })
const line = (page: Page, name: string) => card(page).getByRole('textbox', { name, exact: true })
const results = (page: Page) => page.locator('.catalog-results li')
const item = (page: Page, title: string) => page.locator('.mirror [data-item]', { hasText: title }).first()
const filmPage = (page: Page) => page.locator('.film-page')
const seriesPage = (page: Page) => page.locator('.series-page')
const season = (page: Page, number: number, field: string) => card(page).getByRole('textbox', { name: `Season ${String(number)}, ${field}`, exact: true })

async function openDrawer(page: Page, drawer = NEW) {
  await press(page, `drawer-${String(drawer)}`)
  await expect(card(page)).toHaveAttribute('data-still', 'true')
}

async function closeDrawer(page: Page, drawer = NEW) {
  await press(page, `drawer-${String(drawer)}`)
  await expect(cards(page)).toHaveCount(0)
  await rest(page)
}

async function writeFilm(page: Page, title: string) {
  await line(page, 'Title').fill(title)
  await line(page, 'Directors').fill('Ana Bell, Ivo Marsh')
  await line(page, 'Original title').fill('Полночный трамвай')
  await line(page, 'Year').fill('1987')
  await line(page, 'Minutes').fill('104')
}

/** Writes the card of a series with this number of seasons, and waits for the card that asks for its place. */
async function writeSeries(page: Page, title: string, seasons: number) {
  await openDrawer(page)
  await tab(page, 'Series').click()
  await line(page, 'Title').fill(title)
  await word(page, 'Seasons…').click()
  await word(page, 'Many…').click()
  await line(page, 'Number of seasons').fill(String(seasons))
  await line(page, 'Episodes in each season').fill('8')
  await word(page, 'Fill in').click()
  await word(page, 'Write it down').click()
  await expect(word(page, TROLLEY)).toBeVisible()
  await rest(page)
}

/** Takes the new item out of its drawer. It is at its place afterwards. */
async function place(page: Page, title: string, name: string = TROLLEY) {
  await word(page, name).click()
  await expect(announced(page)).toContainText(`On the wishlist trolley: ${title}`)
  await expect(cards(page)).toHaveCount(0)
  await rest(page)
}

/** The item as the server has it: the room asks again, as when the reader comes back to this page. */
async function onServer(page: Page, title: string) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await rest(page)
  return page.evaluate((title) => {
    const { field } = window.room.engine
    const found = window.room.books.map(({ itemId, area }) => ({ area, book: field.bookOf(itemId) })).find(({ book }) => book?.title === title)
    if (!found?.book) return null
    const { area, book: { kind, authors, year, runtimeMinutes, isManual } } = found
    return { area, kind, people: [...authors], year: year ?? null, minutes: runtimeMinutes ?? null, isManual }
  }, title)
}

async function openCan(page: Page, title: string) {
  await item(page, title).focus()
  await page.keyboard.press('Enter')
  await expect(filmPage(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
}

/** Opens the index card of the film that lies open. */
async function correctOpen(page: Page) {
  await filmPage(page).getByRole('button', { name: 'Correct the record' }).click()
  await expect(filmPage(page)).toHaveCount(0)
  await expect(card(page)).toHaveAttribute('data-still', 'true')
}

/** A red picture with this size, as the reader would choose it. */
function picture(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2], 8)
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: width }, () => Buffer.from([180, 40, 30]))])
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0))])
}

test('each drawer of the films opens with its letters, and only one is open', async ({ page }) => {
  await openRoom(page)
  for (let drawer = 0; drawer < NEW; drawer++) {
    await openDrawer(page, drawer)
    await expect(page.locator('[data-object^="drawer"][aria-expanded="true"]')).toHaveAttribute('data-object', `drawer-${String(drawer)}`)
    await expect(card(page).getByRole('heading', { name: 'Your films' })).toBeVisible()
    const letters = await card(page).locator('header span').innerText()
    await expect(page.locator(`[data-object="drawer-${String(drawer)}"]`)).toHaveAccessibleName(`Card catalog, ${letters}: your films and series`)
  }
  await openDrawer(page)
  await expect(card(page).getByRole('heading', { name: 'New film by hand' })).toBeVisible()
  await expect(line(page, 'Title')).toBeFocused()
  await closeDrawer(page)
  expect(await findProblems(page)).toEqual([])
  await expectStill(page)
})

test('a drawer has the films of its letters, and the tab brings the series of the same letters', async ({ page }) => {
  await openRoom(page)
  await openDrawer(page, 3)
  await expect(results(page)).toHaveText([/The Lamplighter's Ninth Ledger/, /Lighthouse Without a Tuesday/, /Moths over Ostrava Lane/, /Nine Knots of Marrowby/])
  await expect(card(page)).toContainText('4 films of yours are in this drawer. Others need a card by hand.')
  await tab(page, 'Series').click()
  await expect(results(page)).toHaveText([/The Long Tea Interval/])
  await expect(card(page)).toContainText('1 series of yours is in this drawer. Others need a card by hand.')
  await tab(page, 'Film').click()
  await expect(results(page)).toHaveCount(4)
})

test('a search in a drawer finds the films of all letters, and says that only a card by hand brings others', async ({ page }) => {
  await openRoom(page)
  await openDrawer(page, 0)
  await line(page, 'Title of a film').fill('pigeon')
  await expect(results(page)).toHaveText([/Pigeon Ambassador.*This film is on the shelf Long evenings\./])
  await expect(card(page)).toContainText('These are only your own films. Others need a card by hand.')
  await line(page, 'Title of a film').fill('zzz nothing')
  await expect(card(page)).toContainText('No film was found. Write its card by hand.')
  await word(page, 'Write the card by hand').click()
  await expect(line(page, 'Title')).toBeFocused()
})

test('a found card shows where its film or its series is, and the room brings it to the reader', async ({ page }) => {
  await openRoom(page)
  await openDrawer(page, 4)
  await results(page).filter({ hasText: PRINTED }).getByRole('button').click()
  await expect(card(page)).toContainText('This film is on the shelf Long evenings.')
  await expect(word(page, TROLLEY)).toHaveCount(0)
  // The record is from a source, so nobody can correct it.
  await expect(word(page, 'Correct the record')).toHaveCount(0)
  await word(page, 'Show it to me').click()
  await expect(filmPage(page)).toHaveAttribute('data-ready', 'true')
  await expect(filmPage(page)).toContainText(PRINTED)
  await page.keyboard.press('Escape')
  await expect(filmPage(page)).toHaveCount(0)
  await rest(page)
  await expect(item(page, PRINTED)).toBeFocused()
  await openDrawer(page, 2)
  await line(page, 'Title of a film').fill('')
  await tab(page, 'Series').click()
  await line(page, 'Title of a series').fill('grandmother')
  await results(page).getByRole('button').first().click()
  await word(page, 'Show it to me').click()
  await expect(cards(page)).toHaveCount(0)
  await expect(seriesPage(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await expect(seriesPage(page).locator('.strip-row')).toHaveCount(3)
  await page.keyboard.press('Escape')
  await expect(seriesPage(page)).toHaveCount(0)
  await rest(page)
  await expect(item(page, OWN_SERIES)).toBeFocused()
})

/** Opens the case of a series, and the card of the complete series behind the head of its strip. */
async function openSeriesCard(page: Page, title = OWN_SERIES) {
  await item(page, title).focus()
  await rest(page)
  await page.keyboard.press('Enter')
  await expect(seriesPage(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await seriesPage(page).locator('.strip-head').click()
  await expect(filmPage(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
}

for (const [target, press] of [
  ['the word', (page: Page) => filmPage(page).getByRole('button', { name: 'Correct the record' }).click()],
  ['the printed title', (page: Page) => filmPage(page).getByRole('heading', { name: OWN_SERIES }).click()],
] as const) {
  test(`the card of an own series brings its index card: ${target}`, async ({ page }) => {
    await openRoom(page)
    await openSeriesCard(page)
    await press(page)
    await expect(seriesPage(page)).toHaveCount(0)
    await expect(card(page).getByRole('heading', { name: 'Correct your series card' })).toBeVisible()
    await expect(line(page, 'Title')).toHaveValue(OWN_SERIES)
    await line(page, 'Title').fill('Grandfather Reads the Clouds')
    await word(page, 'Write it down').click()
    await expect(cards(page)).toHaveCount(0)
    await rest(page)
    await expect(item(page, 'Grandfather Reads the Clouds')).toBeFocused()
  })
}

test('the card of a season, and the card of a series from a source, have no correction', async ({ page }) => {
  await openRoom(page)
  await openSeriesCard(page)
  await page.keyboard.press('Escape')
  await expect(filmPage(page)).toHaveCount(0)
  await rest(page)
  await seriesPage(page).locator('.series-can').click()
  await expect(filmPage(page)).toHaveAttribute('data-ready', 'true')
  await expect(filmPage(page).getByRole('button', { name: 'Correct the record' })).toHaveCount(0)
  await seriesPage(page).getByRole('button', { name: 'Put back', exact: true }).press('Enter')
  await expect(seriesPage(page)).toHaveCount(0)
  await rest(page)
  await openSeriesCard(page, 'The Turnip Commission')
  await expect(filmPage(page).getByRole('button', { name: 'Correct the record' })).toHaveCount(0)
})

test('a film by hand with all its lines comes out of the orange drawer and stands on the trolley', async ({ page }) => {
  await openRoom(page)
  await openDrawer(page)
  await writeFilm(page, 'Midnight Tram')
  await expect(card(page)).not.toContainText('book')
  await word(page, 'Write it down').click()
  await expect(card(page).getByRole('heading', { name: 'Midnight Tram' })).toBeVisible()
  await expect(card(page)).toContainText('1987, 104 minutes')
  await page.evaluate(() => {
    const known = new Set(window.room.boards.keys())
    const seen: { mode: string; y: number }[] = []
    Object.assign(window, { seen })
    const look = () => {
      for (const { itemId, mode, y } of window.room.books) if (!known.has(itemId)) seen.push({ mode, y })
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await place(page, 'Midnight Tram')
  const { first, top } = await page.evaluate((drawer) => ({ first: (Reflect.get(window, 'seen') as { mode: string; y: number }[])[0], top: window.room.engine.objects.drawers.spaceOf(drawer).top }), NEW)
  expect(first?.mode).toBe('flight')
  expect(first?.y).toBeLessThanOrEqual(top)
  await expect(item(page, 'Midnight Tram')).toBeFocused()
  await expect(page.locator(`[data-object="drawer-${String(NEW)}"]`)).toHaveAttribute('aria-expanded', 'false')
  expect(await onServer(page, 'Midnight Tram')).toEqual({ area: 'cart', kind: 'FILM', people: ['Ana Bell', 'Ivo Marsh'], year: 1987, minutes: 104, isManual: true })
  // An item with the focus of the keyboard stands a little higher, and Safari shows this focus after typing.
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur() })
  await rest(page)
  expect(await findProblems(page)).toEqual([])
})

test('a new film goes to a shelf, and its poster is on the lid', async ({ page }) => {
  await openRoom(page)
  await openDrawer(page)
  await line(page, 'Title').fill('Harbor of Glass')
  await card(page).locator('input[type=file]').setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: picture(40, 60) })
  await expect(card(page).getByRole('img', { name: 'The poster on the card' })).toBeVisible()
  await word(page, 'Write it down').click()
  await word(page, SHELF).click()
  await word(page, 'Late shows').click()
  await expect(announced(page)).toHaveText('On the shelf Late shows: Harbor of Glass')
  await rest(page)
  expect((await onServer(page, 'Harbor of Glass'))?.area).toBe('bookcase')
  await expect.poll(() => page.evaluate(() => window.room.books.find(({ title }) => title === 'Harbor of Glass')?.hasPicture)).toBe(true)
})

for (const count of [1, 5, 20]) {
  test(`a series with ${String(count)} seasons, specials, and an unknown number of episodes stands on its board`, async ({ page }) => {
    await openRoom(page)
    await openDrawer(page)
    await tab(page, 'Series').click()
    await line(page, 'Title').fill('The Night Ferry')
    await line(page, 'Creators').fill('Ida Holm')
    await word(page, 'Seasons…').click()
    if (count === 1) await word(page, '+ Season').click()
    else {
      await word(page, 'Many…').click()
      await line(page, 'Number of seasons').fill(String(count))
      await line(page, 'Episodes in each season').fill('8')
      await word(page, 'Fill in').click()
    }
    await word(page, '+ Specials').click()
    await expect(card(page).getByRole('listitem')).toHaveCount(count + 1)
    await season(page, 0, 'Name').fill('The missing hour')
    await season(page, count, 'episodes').fill('')
    await season(page, count, 'Year').fill('2019')
    await word(page, 'Turn it over').click()
    await expect(word(page, `${String(count + 1)} seasons…`)).toBeVisible()
    await word(page, 'Write it down').click()
    await expect(card(page).getByRole('heading', { name: 'The Night Ferry' })).toBeVisible()
    await place(page, 'The Night Ferry')
    expect(await onServer(page, 'The Night Ferry')).toMatchObject({ area: 'cart', kind: 'SERIES', people: ['Ida Holm'], isManual: true })
    // The card comes back with all its lines.
    await openDrawer(page, 4)
    await tab(page, 'Series').click()
    await line(page, 'Title of a series').fill('night ferry')
    await results(page).getByRole('button').first().click()
    await word(page, 'Correct the record').click()
    await word(page, `${String(count + 1)} seasons…`).click()
    await expect(card(page).getByRole('listitem')).toHaveCount(count + 1)
    await expect(season(page, 0, 'Name')).toHaveValue('The missing hour')
    await expect(season(page, count, 'episodes')).toHaveValue('')
    await expect(season(page, count, 'Year')).toHaveValue('2019')
    if (count > 1) await expect(season(page, 1, 'episodes')).toHaveValue('8')
  })
}

test('"+ Season" on the card of a series adds the next season to its record', async ({ page }) => {
  await openRoom(page)
  const correct = async () => {
    await openDrawer(page, 2)
    await tab(page, 'Series').click()
    await line(page, 'Title of a series').fill('grandmother')
    await results(page).getByRole('button').first().click()
    await word(page, 'Correct the record').click()
    await word(page, /seasons?…/i).click()
    await expect(word(page, '+ Season')).toBeVisible()
  }
  await correct()
  const before = await card(page).getByRole('listitem').count()
  await word(page, '+ Season').click()
  const last = card(page).getByRole('listitem').last()
  const number = Number(await last.getByRole('textbox').first().inputValue())
  expect(number).toBeGreaterThan(0)
  await season(page, number, 'episodes').fill('6')
  await word(page, 'Write it down').click()
  await expect(cards(page)).toHaveCount(0)
  await rest(page)
  await expect(item(page, OWN_SERIES)).toBeFocused()
  await correct()
  await expect(card(page).getByRole('listitem')).toHaveCount(before + 1)
  await expect(season(page, number, 'episodes')).toHaveValue('6')
})

test('the card says what is wrong with a line, and turns to the side with it', async ({ page }) => {
  await openRoom(page)
  await openDrawer(page)
  const note = card(page).locator('.card-note')
  await word(page, 'Write it down').click()
  await expect(note).toHaveText('Write the title.')
  await expect(note).toHaveAttribute('data-problem', 'true')
  await line(page, 'Title').fill('A film')
  await line(page, 'Minutes').fill('long')
  await line(page, 'Year').fill('1700')
  await word(page, 'Write it down').click()
  await expect(note).toContainText(/Write a year from \d+ to \d+\.$/)
  await line(page, 'Year').fill('1999')
  await word(page, 'Write it down').click()
  await expect(note).toHaveText('Minutes: Write a whole number.')
  // The other kind has no minutes, and its seasons are on the other side.
  await tab(page, 'Series').click()
  await word(page, 'Seasons…').click()
  await word(page, '+ Season').click()
  await word(page, '+ Season').click()
  await season(page, 2, 'number').fill('1')
  await word(page, 'Turn it over').click()
  await word(page, 'Write it down').click()
  await expect(card(page).getByRole('listitem')).toHaveCount(2)
  await expect(note).toContainText('Season 1: This season is on the card twice.')
  await expect(cards(page)).not.toHaveCount(0)
})

test('a half-written card stays in its drawer, and Escape first turns it back', async ({ page }) => {
  await openRoom(page)
  await openDrawer(page)
  await tab(page, 'Series').click()
  await line(page, 'Title').fill('Half a story')
  await word(page, 'Seasons…').click()
  await word(page, '+ Season').click()
  await word(page, 'Many…').click()
  await line(page, 'Number of seasons').press('Escape')
  await expect(word(page, 'Many…')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(line(page, 'Title')).toHaveValue('Half a story')
  await page.keyboard.press('Escape')
  await expect(cards(page)).toHaveCount(0)
  await expect(page.locator(`[data-object="drawer-${String(NEW)}"]`)).toBeFocused()
  await rest(page)
  // Another drawer has its own cards, and the unfinished one waits.
  await openDrawer(page, 1)
  await expect(card(page).getByRole('heading', { name: /^Your/ })).toBeVisible()
  await closeDrawer(page, 1)
  await openDrawer(page)
  await expect(line(page, 'Title')).toHaveValue('Half a story')
  await expect(word(page, '1 season…')).toBeVisible()
  await word(page, 'Tear it up').click()
  await expect(card(page).getByRole('heading', { name: /^Your/ })).toBeVisible()
})

test('the reader corrects a film that they wrote by hand, and its band, its lid, and its card have the new title', async ({ page }) => {
  await openRoom(page)
  await openCan(page, OWN)
  await correctOpen(page)
  await expect(card(page).getByRole('heading', { name: 'Correct your film card' })).toBeVisible()
  await expect(line(page, 'Title')).toHaveValue(OWN)
  await expect(tab(page, 'Series')).toHaveAttribute('aria-disabled', 'true')
  const before = await page.evaluate((title) => window.room.books.find((book) => book.title === title)?.itemId ?? '', OWN)
  await line(page, 'Title').fill('Our Winter at Pebble Quay')
  await line(page, 'Year').fill('2022')
  await word(page, 'Write it down').click()
  await expect(cards(page)).toHaveCount(0)
  await rest(page)
  await expect(item(page, 'Our Winter at Pebble Quay')).toBeFocused()
  await expect(item(page, 'Our Winter at Pebble Quay')).toHaveAttribute('data-item', before)
  await restTexts(page)
  // The strip of the band and the label of the lid come from this title, and a wrong one stays in the atlas under the old key.
  expect(await page.evaluate((itemId) => window.room.books.find((book) => book.itemId === itemId)?.title, before)).toBe('Our Winter at Pebble Quay')
  expect(await onServer(page, 'Our Winter at Pebble Quay')).toMatchObject({ year: 2022, isManual: true })
  await openCan(page, 'Our Winter at Pebble Quay')
  await expect(filmPage(page)).toContainText('Our Winter at Pebble Quay')
  await expect(filmPage(page)).toContainText('2022')
})

test('the reader leaves a correction as it was, and the film keeps its record', async ({ page }) => {
  await openRoom(page)
  await openCan(page, OWN)
  await correctOpen(page)
  await line(page, 'Title').fill('Wrong')
  await word(page, 'Leave it').click()
  await expect(cards(page)).toHaveCount(0)
  await rest(page)
  await expect(item(page, OWN)).toBeFocused()
  expect(await onServer(page, OWN)).not.toBeNull()
})

test('the head of a film from a source is plain print', async ({ page }) => {
  await openRoom(page)
  await openCan(page, PRINTED)
  await expect(filmPage(page).getByRole('button', { name: 'Correct the record' })).toHaveCount(0)
  await filmPage(page).getByText(PRINTED).first().click()
  await rest(page)
  await expect(filmPage(page)).toBeVisible()
  await expect(cards(page)).toHaveCount(0)
})

test('a press on the printed boxes of an own film brings its index card too', async ({ page }) => {
  await openRoom(page)
  await openCan(page, OWN)
  await filmPage(page).getByText(OWN).first().click()
  await expect(card(page).getByRole('heading', { name: 'Correct your film card' })).toBeVisible()
})

test('a card that the library doesn\'t save comes on the slip, and "Try again" saves it', async ({ page }) => {
  await openRoom(page)
  await openDrawer(page)
  await line(page, 'Title').fill('Second Try')
  await page.evaluate(() => { window.room.failNextChange() })
  await word(page, 'Write it down').click()
  await expect(slip(page)).toBeVisible()
  await expect(line(page, 'Title')).toHaveValue('Second Try')
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(card(page).getByRole('heading', { name: 'Second Try' })).toBeVisible()
  await expect(slip(page)).toHaveCount(0)
  // The same for the way to its place.
  await page.evaluate(() => { window.room.failNextChange() })
  await word(page, TROLLEY).click()
  await expect(slip(page)).toBeVisible()
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(announced(page)).toContainText('On the wishlist trolley: Second Try')
  await rest(page)
  expect((await onServer(page, 'Second Try'))?.area).toBe('cart')
})

test('the keyboard alone writes a film, puts it on a shelf, and corrects it', async ({ page, browserName }) => {
  await openRoom(page)
  // Safari goes to a button only with the Option key.
  const next = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  const goTo = async (name: RegExp) => {
    for (let count = 0; count < 40; count++) {
      if (name.test(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? ''))) return
      await page.keyboard.press(next)
    }
    throw new Error(`The keyboard doesn't reach ${String(name)}.`)
  }
  await page.locator('[data-object="lever"]').focus()
  await goTo(/^Card catalog: write a card for a new film or series$/)
  await page.keyboard.press('Enter')
  await expect(line(page, 'Title')).toBeFocused()
  await page.keyboard.type('Only Keys')
  await page.keyboard.press('Enter')
  await expect(card(page).getByRole('heading', { name: 'Only Keys' })).toBeVisible()
  await goTo(/^On a shelf, not watched$/)
  await page.keyboard.press('Enter')
  // The card turns first, and its new side then takes the focus.
  await expect(word(page, 'Late shows')).toBeVisible()
  await goTo(/^Late shows$/)
  await page.keyboard.press('Enter')
  await expect(announced(page)).toHaveText('On the shelf Late shows: Only Keys')
  await rest(page)
  await expect(item(page, 'Only Keys')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(filmPage(page)).toHaveAttribute('data-ready', 'true')
  await goTo(/^Correct the record$/)
  await page.keyboard.press('Enter')
  await expect(line(page, 'Title')).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.type(' and Letters')
  await page.keyboard.press('Enter')
  await expect(item(page, 'Only Keys and Letters')).toBeFocused()
})

test('the reader can\'t leave the film room while a card is out, and the sign says why', async ({ page }) => {
  await openRoom(page)
  const goAway = () => page.evaluate(() => { document.querySelector<HTMLElement>('[data-object="way-left"]')?.click() })
  await openDrawer(page)
  await goAway()
  await expect(announced(page)).toHaveText('Put the paper away first.')
  await rest(page)
  expect(await page.evaluate(() => window.room.engine.description.id)).toBe('films')
  await expect(card(page)).toHaveCount(1)
  await closeDrawer(page)
  await goAway()
  await expect.poll(() => page.evaluate(() => window.room.engine.description.id)).toBe('books')
})

test('without motion, a new film is on the trolley at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openRoom(page)
  await openDrawer(page)
  await line(page, 'Title').fill('No Motion')
  await word(page, 'Write it down').click()
  await place(page, 'No Motion')
  await expect(item(page, 'No Motion')).toBeFocused()
})

test('without WebGL, the drawers of the films are buttons, and a film gets its card and its correction', async ({ page }) => {
  await openWithoutScene(page, '/?room=films')
  await expect(page.locator('[data-object^="drawer"]')).toHaveCount(8)
  await page.locator(`[data-object="drawer-${String(NEW)}"]`).click()
  await line(page, 'Title').fill('Plain Paper')
  await word(page, 'Write it down').click()
  await word(page, TROLLEY).click()
  await item(page, 'Plain Paper').click()
  await filmPage(page).getByRole('button', { name: 'Correct the record' }).click()
  await line(page, 'Title').fill('Plainer Paper')
  await word(page, 'Write it down').click()
  await expect(item(page, 'Plainer Paper')).toBeAttached()
})

test('without WebGL, the correction of a series comes after another drawer, and the next drawer opens after it', async ({ page }) => {
  await openWithoutScene(page, '/?room=films')
  const drawer = (index: number) => page.locator(`[data-object="drawer-${String(index)}"]`)
  await drawer(4).click()
  await expect(results(page).first()).toBeVisible()
  await drawer(4).click()
  await expect(cards(page)).toHaveCount(0)
  await item(page, OWN_SERIES).click()
  await seriesPage(page).locator('.strip-head').click()
  await filmPage(page).getByRole('button', { name: 'Correct the record' }).click()
  await expect(line(page, 'Title')).toHaveValue(OWN_SERIES)
  await line(page, 'Title').fill('Plain Weather')
  await word(page, 'Write it down').click()
  await expect(item(page, 'Plain Weather')).toBeAttached()
  await expect(cards(page)).toHaveCount(0)
  await drawer(4).click()
  await expect(results(page).first()).toBeVisible()
})

/** The motions of the drawers, in an order that works. */
const MOTIONS: { name: string; run: (page: Page) => Promise<void> }[] = [
  { name: 'a drawer with letters opens', run: (page) => openDrawer(page, 3) },
  { name: 'a card of it comes to the front', run: async (page) => { await results(page).getByRole('button').first().click(); await expect(word(page, 'Show it to me')).toBeVisible() } },
  { name: 'it closes', run: (page) => closeDrawer(page, 3) },
  { name: 'the orange drawer opens', run: (page) => openDrawer(page) },
  { name: 'the card becomes one of a series', run: async (page) => { await tab(page, 'Series').click(); await expect(word(page, 'Seasons…')).toBeVisible() } },
  { name: 'the card turns', run: async (page) => { await word(page, 'Seasons…').click(); await expect(word(page, '+ Season')).toBeVisible() } },
  { name: 'it turns back, and it is one of a film', run: async (page) => { await tab(page, 'Film').click(); await writeFilm(page, 'Moving Can') } },
  { name: 'the card with the new film comes', run: async (page) => { await word(page, 'Write it down').click(); await expect(word(page, TROLLEY)).toBeVisible() } },
  { name: 'the new can flies to the trolley', run: async (page) => { await word(page, TROLLEY).click(); await expect(announced(page)).toContainText('Moving Can') } },
  { name: 'a new case folds and goes to the trolley', run: async (page) => { await writeSeries(page, 'Moving Case', 12); await word(page, TROLLEY).click(); await expect(announced(page)).toContainText('Moving Case') } },
  { name: 'a new case goes to a shelf', run: async (page) => { await writeSeries(page, 'Standing Case', 5); await word(page, SHELF).click(); await card(page).locator('.card-shelves button').first().click(); await expect(announced(page)).toContainText('Standing Case') } },
]
/** The demo has an own series. */
const DEMO_MOTIONS: typeof MOTIONS = [
  ...MOTIONS,
  { name: 'an own case goes back, and its index card comes', run: async (page) => { await openSeriesCard(page); await filmPage(page).getByRole('button', { name: 'Correct the record' }).click(); await expect(line(page, 'Title')).toHaveValue(OWN_SERIES) } },
  { name: 'the case gets two cans more', run: async (page) => { await word(page, /seasons?…/i).click(); await word(page, '+ Season').click(); await word(page, '+ Season').click(); await word(page, 'Write it down').click(); await expect(cards(page)).toHaveCount(0) } },
]

test('nothing goes through another thing while the drawers of the films move and a new can comes out', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  for (const { name, run } of DEMO_MOTIONS) await expectSolid(page, name, () => run(page))
})

test('each frame of the drawers of the films and of a new can is a part of the complete picture', { tag: NIGHTLY }, async ({ page }) => {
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
  for (const { name, run } of DEMO_MOTIONS) {
    await run(page)
    await rest(page)
    const log = await page.evaluate(() => (Reflect.get(window, 'pictures') as { count: number; most: number }[]).splice(0))
    logDifference({ count: Math.max(0, ...log.map(({ count }) => count)), most: Math.max(0, ...log.map(({ most }) => most)) })
    expect.soft(log.filter(({ count, most }) => most > MOST_DIFFERENT || count > MOST_VALUES), name).toEqual([])
  }
})

test('the drawers of the films keep the budgets in a large library, and no shader compiles', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, 'books=2000')
  await installRecorder(page)
  const budgets = await page.evaluate(() => window.room.engine.description.budgets)
  for (const { name, run } of MOTIONS) {
    const { frames } = await record(page, () => run(page), rest)
    const most = (key: 'drawCalls' | 'triangles' | 'programs') => Math.max(0, ...frames.map((frame) => frame[key]))
    const { textures } = await page.evaluate(() => window.room.stats)
    if (process.env['BUDGET_LOG']) console.log(name, { drawCalls: most('drawCalls'), triangles: most('triangles'), programs: most('programs') }, textures)
    expect.soft(most('programs'), `${name}: a shader compiles.`).toBe(0)
    for (const key of ['drawCalls', 'triangles'] as const) expect.soft(most(key), `${name}: ${key}`).toBeLessThanOrEqual(budgets[key])
    expect.soft(textures, `${name}: textures`).toBeLessThanOrEqual(budgets.textures)
  }
})

test('an open drawer of the films draws no frames at rest', async ({ page }) => {
  await openRoom(page)
  for (const drawer of [3, NEW]) {
    await openDrawer(page, drawer)
    await page.mouse.move(3, 3)
    await rest(page)
    const frames = await page.evaluate(() => window.room.frames)
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => window.room.frames)).toBe(frames)
  }
})

/** Each side of the cards, with texts that show its inks. */
async function tour(page: Page, look: (name: string) => Promise<void>, by: (index: number) => { film: string; series: string }) {
  const at = async (name: string) => {
    await rest(page)
    await look(name)
  }
  await openDrawer(page, 3)
  await at('a drawer')
  await results(page).getByRole('button').first().click()
  await expect(card(page).locator('.catalog-cover')).toBeVisible()
  await at('a found film')
  await closeDrawer(page, 3)
  await openDrawer(page)
  const guide = page.locator('.catalog-tabs button')
  const own = card(page).locator('.catalog-fields input[type=text]')
  await expect(own.first()).toBeVisible()
  await at('an empty card of a film')
  await own.first().fill(by(0).film)
  await own.nth(1).fill('Ana Bell, Ivo Marsh')
  await own.nth(3).fill('12')
  await at('a card with a wrong year')
  await guide.nth(1).click()
  await own.first().fill(by(0).series)
  await at('a card of a series')
  await card(page).locator('.film-seasons-word').click()
  await expect(card(page).locator('.film-seasons')).toBeVisible()
  await card(page).locator('.film-season-words button').nth(0).click()
  await card(page).locator('.film-season-words button').nth(1).click()
  await at('the seasons')
  await card(page).locator('.film-season-words button').nth(2).click()
  await at('many seasons')
  await page.keyboard.press('Escape')
  await card(page).locator('.card-row [data-quiet]').click()
  await rest(page)
  await closeDrawer(page)
}

const texts = () => ({ film: 'Midnight Tram', series: 'The Night Ferry' })

test('the words on the cards of the films are easy to read, also at night', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  const problems: string[] = []
  for (const light of ['day', 'night']) {
    if (light === 'night') await turnLampOff(page)
    await tour(page, async (name) => {
      problems.push(...(await findPaleWords(page, `${light}, ${name}`)))
      problems.push(...(await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05).map(({ text, size }) => `${light}, ${name}: "${text}" has ${size.toFixed(1)} pixels`))
    }, texts)
  }
  await openCan(page, OWN)
  problems.push(...(await findPaleWords(page, 'the head of an own film')))
  problems.push(...(await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05).map(({ text }) => `the head of an own film: "${text}"`))
  expect(problems).toEqual([])
})

/** The controls of the card that aren't completely on it, or that are cut. */
const lostWords = () => {
  const card = document.querySelector('.catalog-card:not([inert])')
  if (!card) return ['There is no card.']
  const paper = card.getBoundingClientRect()
  const tabs = [...document.querySelectorAll('.catalog-tabs button')]
  return [...card.querySelectorAll('button, input:not([type=file]), .card-note, .catalog-fields span, .film-seasons span'), ...tabs].flatMap((control) => {
    if (control.closest('.film-seasons ol') && control.closest('li')?.previousElementSibling?.previousElementSibling?.previousElementSibling?.previousElementSibling) return []
    const { left, right, top, bottom, width, height } = control.getBoundingClientRect()
    const isInside = tabs.includes(control) || (left >= paper.left - 2 && right <= paper.right + 2 && top >= paper.top - 2 && bottom <= paper.bottom + 2)
    const isWhole = control instanceof HTMLInputElement || (control.scrollWidth <= control.clientWidth + 1 && control.scrollHeight <= control.clientHeight + 4) || getComputedStyle(control).display === 'inline'
    return isInside && width > 0 && height > 0 && isWhole ? [] : [(control.getAttribute('aria-label') ?? control.textContent).slice(0, 50)]
  })
}

for (const [width, height, options] of [[1150, 650, ''], [820, 600, ''], [820, 600, 'language=test'], [390, 844, '']] as const) {
  test(`no word leaves the cards of the films in a window of ${String(width)} x ${String(height)}${options ? ' in the test language' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openRoom(page, options)
    const lost: string[] = []
    const long = 'The Extraordinary and Entirely True History of an Unreasonably Long Title'
    await tour(page, async (name) => {
      lost.push(...(await page.evaluate(lostWords)).map((each) => `${name}: ${each}`))
      // A long text in a line of the reader scrolls.
      lost.push(...(await findCrowded(page, '.catalog-card:not([inert])')).filter((each) => each !== '"" is cut.').map((each) => `${name}: ${each}`))
    }, () => ({ film: long, series: long }))
    expect(lost).toEqual([])
  })
}

for (const [width, height] of [[1150, 650], [820, 600], [390, 844]] as const) {
  test.describe(`window ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height } })

    /** Goes through all cards of the drawers. @param open opens a drawer, or closes it */
    async function checkCards(page: Page, open: (drawer: number) => Promise<void>, settle: () => Promise<void>) {
      /** @param control a control that is there only when the card is complete */
      const check = async (when: string, control: Locator, ...expected: (string | RegExp)[]) => {
        await expect(control).toBeVisible()
        await settle()
        await expectFreeControls(page, when, ...expected)
      }
      await open(4)
      await check('the drawer', word(page, 'Write the card by hand'), /^Film/, /^Series/, /by hand/)
      await results(page).filter({ hasText: OWN }).getByRole('button').click()
      await check('a found film', word(page, 'Correct the record'), /^Show it to me/, /^Correct the record/)
      await open(4)
      await expect(cards(page)).toHaveCount(0)
      await open(NEW)
      await check('the card of a film', line(page, 'Title'), /^Title/, /^Minutes/, /^Write it down/, /^Tear it up/)
      await tab(page, 'Series').click()
      await line(page, 'Title').fill('Free Hands')
      await check('the card of a series', word(page, 'Seasons…'), /^Title/, /^Seasons/)
      await word(page, 'Seasons…').click()
      await word(page, 'Many…').click()
      await check('many seasons', word(page, 'Fill in'), /^Fill in/)
      await card(page).getByLabel('Number of seasons').fill('5')
      await word(page, 'Fill in').click()
      await word(page, '+ Specials').click()
      await check('the seasons', season(page, 5, 'Year'), /^\+ Season/, /^Season 5, Year/, /^Turn it over/)
      await word(page, 'Write it down').click()
      await check('the new series', word(page, TROLLEY), /trolley/, /shelf/)
    }

    test(`no control on the cards of the films lies under another thing, ${String(width)}x${String(height)}`, async ({ page }) => {
      await openRoom(page)
      await checkCards(page, (drawer) => press(page, `drawer-${String(drawer)}`), () => rest(page))
    })

    test(`without WebGL, no control on the cards of the films lies under another thing, ${String(width)}x${String(height)}`, async ({ page }) => {
      await openWithoutScene(page, '/?room=films')
      await checkCards(page, (drawer) => page.locator(`[data-object="drawer-${String(drawer)}"]`).click(), () => Promise.resolve())
    })
  })
}

test('the correction of a film with its private note open needs one press', async ({ page }) => {
  await openRoom(page)
  await openCan(page, OWN)
  await page.locator('.note-corner').click()
  await rest(page)
  await page.locator('.note-sheet textarea').fill('Bob has it.')
  await filmPage(page).getByRole('button', { name: 'Correct the record' }).press('Enter')
  await expect(filmPage(page)).toHaveCount(0)
  await expect(line(page, 'Title')).toHaveValue(OWN)
})
