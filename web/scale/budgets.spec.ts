import { expect, type Page } from '@playwright/test'
import { callTrolley, openSlip, orderList, placeAll, sendAway, slipWord } from './deliveries.ts'
import { visitDesk } from './deskVisit.ts'
import { CARDS, copiesFor, measureCard } from './graphicsCard.ts'
import { expectFaster, NOT_MEASURED } from './measure.ts'
import { MOTIONS } from './motions.ts'
import { passHour } from './passHour.ts'
import { budgetsOf, expectFramesInBudgets } from './frameBudgets.ts'
import { expectInBudget, RAISE } from './knownExcess.ts'
import { installLoadRecorder, type LoadRecording } from './loadRecorder.ts'
import { countCommits, countPrograms, installRecorder, percentile, record, slowGraphics, type FrameRecord } from './recorder.ts'
import { ALONE, BOOKS, isbnOf, MOST_DIFFERENT, NIGHTLY, objectOf, open, press, rest, someBook, START_LIMIT, test } from './room.ts'
import { goHome, goTo, openHome, refused, visit } from './visits.ts'

/**
 * The motions that change each pixel: the camera moves, the light changes, or a large thing is near the reader. All others draw only the parts
 * that changed, so a slow graphics card has less work, see `Picture.ts`.
 */
const WHOLE_PICTURE = new Set(['to the films', 'back to the books', 'tidy up', 'book out', 'book back', 'crated book out', 'crated book back', 'lamp off', 'lamp on', 'desk', 'to the keeper’s side', 'back to the card', 'desk away', 'address book', 'address book away'])
/** Nothing with a shadow moves, so the pictures of the shadows stay. */
const WITHOUT_SHADOWS = new Set(['stamp wheel', 'stamp'])

/** Only the ink on a card of the page changes, so the room has nothing to draw. */
const WITHOUT_FRAMES = new Set(['typing', 'the link is written'])

/** @returns `true` for a motion of `WITHOUT_FRAMES`. The picture on the screen must be right without a frame. The late texts of the spines change it by 2 of 255. */
async function expectNoFrames(page: Page, name: string, frames: readonly FrameRecord[]): Promise<boolean> {
  if (!WITHOUT_FRAMES.has(name)) {
    expect(frames.length, `The motion "${name}" drew no frames.`).toBeGreaterThan(0)
    return false
  }
  expect.soft(frames.length, `The motion "${name}" draws frames again. ${RAISE}`).toBe(0)
  const { count, most } = await page.evaluate(() => window.room.engine.comparePicture())
  expect.soft(count === 0 ? 0 : most, `The picture after the motion "${name}" is old.`).toBeLessThanOrEqual(MOST_DIFFERENT)
  return true
}

/** The commits of React in one motion. 12 turns of the wheel have 24. A motion never needs one for each frame. */
const MAX_COMMITS = 30

/** What the page does between an input and the first frame after it. */
const INPUT_BUDGETS = { commits: 5, layoutReads: 230 }

test('no motion goes over the budgets of a frame, and the room at rest keeps its own', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countCommits)
  await page.addInitScript(countPrograms)
  await open(page, BOOKS, 'full')
  const budgets = await budgetsOf(page)
  const programs = await page.evaluate(() => (Reflect.get(window, 'programCounter') as { programs: number }).programs)
  expect.soft(programs, `The room needs more shaders than its budget. ${RAISE}`).toBeLessThanOrEqual(budgets.programs)
  await installRecorder(page)
  const stats = await page.evaluate(() => window.room.stats)
  for (const key of ['lights', 'textures', 'textBytes'] as const) expect.soft(stats[key], `The room at rest goes over its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(budgets[key])
  for (const motion of MOTIONS) {
    await motion.prepare?.(page)
    const { frames, beforeAnswer } = await record(page, () => motion.start(page), rest)
    for (const key of ['commits', 'layoutReads'] as const) expect.soft(beforeAnswer?.[key] ?? 0, `The first frame of the motion "${motion.name}" waits for more than its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(INPUT_BUDGETS[key])
    if (await expectNoFrames(page, motion.name, frames)) continue
    expectFramesInBudgets(motion.name, frames, budgets)
    if (!WHOLE_PICTURE.has(motion.name)) expect.soft(frames.filter(({ share }) => share === 1).length, `The motion "${motion.name}" draws the whole picture again. ${RAISE}`).toBe(0)
    if (WITHOUT_SHADOWS.has(motion.name)) expect.soft(Math.max(...frames.map(({ shadows }) => shadows)), `The motion "${motion.name}" draws shadows again. ${RAISE}`).toBe(0)
    const commits = frames.reduce((sum, frame) => sum + frame.commits, 0)
    expect.soft(commits, `The motion "${motion.name}" goes over its budget of React commits. ${RAISE}`).toBeLessThanOrEqual(MAX_COMMITS)
  }
})

interface MotionLimits {
  /** The motion ends at the front desk. The budget of the textures is for the room at rest, and the desk has a few pictures of its own. */
  isAtDesk?: boolean
  /** The entry of `KNOWN` with the motions that are over a budget today. */
  test?: string
}

/**
 * Records a motion, and compares each frame and the room after it with the budgets.
 *
 * @returns the commits of React in the motion
 */
async function expectInBudgets(page: Page, name: string, start: () => Promise<void>, { isAtDesk = false, test }: MotionLimits = {}): Promise<number> {
  const { frames } = await record(page, start, rest)
  if (await expectNoFrames(page, name, frames)) return 0
  const commits = frames.reduce((sum, frame) => sum + frame.commits, 0)
  const [stats, budgets] = [await page.evaluate(() => window.room.stats), await budgetsOf(page)]
  const isOpen = await page.evaluate(() => window.room.engine.pulled.progress > 0)
  expectFramesInBudgets(name, frames, budgets, test)
  if (process.env['BUDGET_LOG']) console.log('after it', { frames: frames.length, commits, lights: stats.lights, textures: stats.textures, textBytes: stats.textBytes })
  for (const key of isAtDesk ? (['lights', 'textBytes'] as const) : (['lights', 'textures', 'textBytes'] as const)) expect.soft(stats[key], `The room after the motion "${name}" goes over its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(key === 'textures' && isOpen ? budgets.texturesOpen : budgets[key])
  return commits
}

// The stakeholder decided the limit for an open book (P-302). It is the most of all these states, so a new picture on a paper of the book goes over it.
test('an open book keeps its limit of pictures in each of its states', async ({ page }) => {
  await open(page, 2000, 0)
  const { textures: atRest, texturesOpen } = await budgetsOf(page)
  const book = page.locator('.page')
  const { x, y } = await someBook(page)
  const states: [string, () => Promise<void>][] = [
    ['open', async () => { await page.mouse.click(x, y); await expect(book).toHaveAttribute('data-ready', 'true') }],
    ['the note is out', () => book.getByRole('button', { name: /private note/i }).first().click()],
    ['the note is in', () => page.keyboard.press('Escape')],
    ['the plate is turned', () => book.locator('.bookplate').click()],
    ['the note is out over the turned plate', () => book.getByRole('button', { name: /private note/i }).first().click()],
    ['the note is in after the plate', () => page.keyboard.press('Escape')],
    ['the stamps', () => book.getByRole('button', { name: 'Write a line' }).click()],
    ['another face of the stamps', () => page.locator('.stamp-wheel').click()],
    ['the written line', () => book.getByRole('button', { name: 'Write it down' }).click()],
    ['the note after the line', () => book.getByRole('button', { name: /private note/i }).first().click()],
    ['the note is back', () => page.keyboard.press('Escape')],
    ['the stamps again', () => book.getByRole('button', { name: 'Write a line' }).click()],
    ['the status card with the stamps', () => book.getByRole('button', { name: /^Status/ }).click()],
  ]
  const counts = new Map<string, number>()
  for (const [name, start] of states) {
    await start()
    await rest(page)
    counts.set(name, await page.evaluate(() => window.room.stats.textures))
  }
  if (process.env['BUDGET_LOG']) console.log('textures of an open book', Object.fromEntries(counts), { atRest, texturesOpen })
  await expect(page.locator('.ribbon-card')).toHaveCount(1)
  expectInBudget('texturesOpen', counts, texturesOpen)
})

test('no frame of a visit goes over the budgets', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countCommits)
  await openHome(page, 'books=2000')
  await installRecorder(page)
  const motions: { name: string; start: () => Promise<void> }[] = [
    { name: 'to a friend with 2,105 books', start: () => visit(page, 'bea', 'Bea') },
    { name: 'the lever of the friend', start: () => press(page, 'lever') },
    { name: 'home', start: () => goHome(page) },
    { name: 'a door that stays shut', start: async () => { await goTo(page, 'lee'); await refused(page) } },
    { name: 'home from the shut door', start: () => goHome(page) },
  ]
  for (const { name, start } of motions) await expectInBudgets(page, name, start)
})

test('the way to another room keeps the budgets of a frame, also for a reader who wants less motion', async ({ page }) => {
  await open(page, BOOKS)
  await installRecorder(page)
  const ways = MOTIONS.filter(({ name }) => name === 'to the films' || name === 'back to the books')
  for (const isCalm of [true, false]) {
    await page.emulateMedia({ reducedMotion: isCalm ? 'reduce' : 'no-preference' })
    for (const { name, prepare, start } of ways) {
      await prepare?.(page)
      await expectInBudgets(page, isCalm ? `${name}, in a fade` : name, () => start(page))
    }
  }
})

/** The room with the trolley at rest, with its shadows. */
const MAX_WITH_TROLLEY = 150

test("the porter's trolley keeps the budgets of its room", { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countCommits)
  await page.addInitScript(countPrograms)
  await open(page, BOOKS, 'full')
  await installRecorder(page)
  const lines = Array.from({ length: 30 }, (_, index) => isbnOf(index))
  await expectInBudgets(page, 'the card of a list comes', async () => { await orderList(page, lines); await page.waitForFunction(() => window.room.engine.objects.delivery?.isThere === true) })
  await expectInBudgets(page, 'the trolley comes', () => callTrolley(page))
  const { drawCalls } = await page.evaluate(() => {
    window.room.engine.takePicture()
    return window.room.stats
  })
  if (process.env['BUDGET_LOG']) console.log('the trolley at rest', drawCalls)
  expect.soft(drawCalls, 'The room with the trolley at rest draws too much.').toBeLessThan(MAX_WITH_TROLLEY)
  const motions: { name: string; start: () => Promise<void> }[] = [
    // The lamp swings after each pull, so its shadows are new in each frame.
    { name: 'the lamp goes out over the trolley', start: () => press(page, 'lamp') },
    { name: 'the lamp comes on over the trolley', start: () => press(page, 'lamp') },
    { name: 'a string opens', start: () => page.locator('[data-object^="trolley-bow"]').first().press('Enter') },
    { name: 'the packing slip comes', start: () => openSlip(page) },
    { name: 'the packing slip goes back', start: () => page.keyboard.press('Escape') },
    { name: 'all books go to a shelf', start: () => placeAll(page, lines.length, 'Shelf 3') },
    { name: 'the books come back', start: async () => { await openSlip(page); await slipWord(page, 'Bring them back').click(); await page.waitForFunction(() => window.room.engine.field.waiting.length > 0) } },
    { name: 'the trolley leaves', start: () => sendAway(page) },
  ]
  for (const { name, start } of motions) await expectInBudgets(page, name, start)
  const programs = await page.evaluate(() => (Reflect.get(window, 'programCounter') as { programs: number }).programs)
  if (process.env['BUDGET_LOG']) console.log('shaders with the trolley', programs)
  expect.soft(programs, `The trolley needs more shaders than the budget of its room. ${RAISE}`).toBeLessThanOrEqual((await budgetsOf(page)).programs)
})

/** The hand takes the figure of the films over the one of the books. The wall changes, and the way sign hangs at the other side then. */
async function swapRooms(page: Page) {
  const [films, books] = [await objectOf(page, 'rooms-films'), await objectOf(page, 'rooms-books')]
  await page.mouse.move(films.x, films.y)
  await page.mouse.down()
  await page.mouse.move(books.x, books.y, { steps: 20 })
  await page.mouse.up()
  await page.waitForFunction(() => window.room.engine.objects.waySign.hotspotOf('left') !== null)
}

test('the figures of the rooms keep the budgets of a frame', async ({ page }) => {
  await page.addInitScript(countCommits)
  await page.goto('/?books=2000&opened=')
  await page.locator('[data-object="desk-leave"]').waitFor({ state: 'attached', timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await installRecorder(page)
  const motions: (MotionLimits & { name: string; start: () => Promise<void> })[] = [
    { name: 'the first room opens', start: async () => { await press(page, 'rooms-books'); await page.locator('[data-object="desk-call"]').waitFor({ state: 'attached' }) } },
    { name: 'the desk with the sign', isAtDesk: true, start: () => press(page, 'desk-call') },
    { name: 'to the figures', isAtDesk: true, start: () => press(page, 'rooms-sign') },
    { name: 'the second room opens', isAtDesk: true, start: async () => { await press(page, 'rooms-films'); await page.waitForFunction(() => window.room.engine.objects.waySign.hotspotOf('right') !== null) } },
    { name: 'the rooms change their order', isAtDesk: true, start: () => swapRooms(page) },
    { name: 'back from the figures', isAtDesk: true, start: () => page.keyboard.press('Escape') },
    { name: 'the desk goes away', start: () => page.keyboard.press('Escape') },
    { name: 'the desk with the new order', isAtDesk: true, start: () => press(page, 'desk-call') },
  ]
  for (const { name, start, ...limits } of motions) await expectInBudgets(page, name, start, limits)
})

test.describe('with two pixels for one', () => {
  test.use({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2 })

  for (const room of ['books', 'films']) test(`the keeper’s side keeps the budgets of a frame, in the room of the ${room}`, async ({ page }) => {
    await page.goto(`/?readers=5&domain=1&room=${room}`)
    await page.waitForFunction(() => 'room' in window && window.room.engine.extras.has('keeper'), null, { timeout: START_LIMIT })
    await page.evaluate(() => document.fonts.ready)
    await rest(page)
    await installRecorder(page)
    const box = page.getByRole('group', { name: 'Other libraries', exact: true })
    const cabinet = page.getByRole('group', { name: 'Key cabinet', exact: true })
    const escape = () => page.keyboard.press('Escape')
    const onSlip = (name: string) => page.getByRole('group', { name: 'Slip at the key cabinet' }).getByRole('button', { name }).click()
    const motions: { name: string; start: () => Promise<void> }[] = [
      { name: 'the desk', start: () => press(page, 'desk-call') },
      { name: 'the walk', start: () => press(page, 'keeper-key') },
      { name: 'near to the signal box', start: () => press(page, 'keeper-signal-box') },
      { name: 'the first motion of the lever', start: () => page.keyboard.press('ArrowDown') },
      { name: 'the lever goes back', start: escape },
      { name: 'the test of the connection', start: async () => { await box.getByRole('button', { name: 'Test the connection' }).click(); await box.getByRole('status').filter({ hasText: 'good' }).waitFor() } },
      { name: 'the strip comes', start: () => box.getByRole('button', { name: 'Read the strip' }).click() },
      { name: 'the strip goes back', start: escape },
      { name: 'away from the signal box', start: escape },
      { name: 'near to the key cabinet', start: () => press(page, 'keeper-cabinet') },
      { name: 'the copy comes', start: () => cabinet.locator('[data-part="COPY"]').click() },
      { name: 'the copy hangs', start: () => onSlip('I have the copy') },
      { name: 'the key leaves its hook', start: () => cabinet.locator('[data-part="IN_USE"]').click() },
      { name: 'the new key comes', start: () => onSlip('Make the new key') },
      { name: 'the document comes', start: () => cabinet.locator('[data-part="DOCUMENT"]').click() },
      { name: 'the document goes back', start: escape },
      { name: 'the cloth comes', start: async () => { await page.evaluate(() => { window.room.failContact(true) }); await escape(); await press(page, 'keeper-cabinet'); await page.getByRole('alert').waitFor() } },
      { name: 'the cloth goes', start: async () => { await page.evaluate(() => { window.room.failContact(false) }); await onSlip('Try again'); await cabinet.locator('[data-part="IN_USE"]').waitFor() } },
      { name: 'away from the key cabinet', start: escape },
      { name: 'the ledger opens', start: () => press(page, 'keeper-ledger') },
      { name: 'the seal of an old link breaks', start: () => passHour(page) },
      { name: 'the ledger closes', start: escape },
      { name: 'the walk back', start: () => press(page, 'keeper-key') },
    ]
    for (const { name, start } of motions) await expectInBudgets(page, name, start, { isAtDesk: true })
  })
})

test('no frame of the address book goes over the budgets', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countCommits)
  await page.goto('/?friends=200&each=0&books=2000')
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await installRecorder(page)
  const word = (name: string) => page.locator('.friend-card').getByRole('button', { name, exact: true }).click()
  const motions: { name: string; start: () => Promise<void> }[] = [
    { name: 'the address book comes', start: async () => { await press(page, 'friends'); await page.waitForFunction(() => window.room.addressBook.isStill) } },
    { name: 'a page turns', start: () => page.keyboard.press('ArrowRight') },
    { name: 'the pages turn to a letter', start: () => page.keyboard.press('m') },
    { name: 'a card comes', start: () => page.keyboard.press('Enter') },
    { name: 'the first pull', start: () => word('Remove') },
    { name: 'the card tears', start: () => word('Tear the card') },
    { name: 'the empty card comes', start: async () => { await page.keyboard.press('Home'); await rest(page); await page.keyboard.press('a'); await rest(page); await page.locator('.book-side:not([inert]) [data-card="empty"]').click() } },
    { name: 'the card turns over', start: async () => { await page.locator('.friend-card input').fill('zoe@b.example'); await word('Turn the card over') } },
    { name: 'the card is sent', start: async () => { await word('Send the card'); await page.locator('.book-card:not([data-empty])', { hasText: 'zoe@b.example' }).first().waitFor() } },
    { name: 'the pencil card comes', start: () => page.keyboard.press('Enter') },
    { name: 'the rubber comes', start: () => word('Rub it out') },
    { name: 'the rubber takes the request away', start: () => word('Rub it all out') },
    { name: 'the pages turn to the pocket', start: () => page.keyboard.press('Home') },
    { name: 'a calling card comes', start: () => page.locator('.book-side:not([inert]) [data-card="calling"]').click() },
    { name: 'the link is written', start: async () => { await word('Write a link'); await page.locator('.friend-link').waitFor() } },
    { name: 'the calling card goes', start: () => word('Put away') },
    { name: 'the address book goes', start: () => page.keyboard.press('Escape') },
  ]
  for (const { name, start } of motions) expect.soft(await expectInBudgets(page, name, start), `The motion "${name}" goes over its budget of React commits. ${RAISE}`).toBeLessThanOrEqual(MAX_COMMITS)
})

test('no frame of the television set goes over the budgets', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countCommits)
  await openHome(page, 'room=films&friends=200&each=0')
  await installRecorder(page)
  const label = page.locator('.cartridge-side:not([inert])')
  const word = (name: string) => label.getByRole('button', { name, exact: true }).click()
  const take = (id: string) => page.locator(`.friends-set [data-card="${id}"]`).click()
  const motions: { name: string; start: () => Promise<void> }[] = [
    { name: 'the reader goes to the set', start: async () => { await press(page, 'friends'); await page.locator('.friends-set').waitFor() } },
    { name: 'the leaflet with its first question goes', start: () => page.keyboard.press('Escape') },
    { name: 'the own cartridge goes back', start: () => page.keyboard.press('Escape') },
    { name: 'the row goes to a letter', start: () => page.keyboard.press('m') },
    { name: 'a cartridge comes', start: () => page.keyboard.press('Enter') },
    { name: 'the first pull', start: () => word('Remove') },
    { name: 'the second pull', start: async () => { await word('Pull again'); await label.waitFor({ state: 'detached' }) } },
    { name: 'the row goes to its end', start: () => page.keyboard.press('End') },
    { name: 'the blank comes', start: () => take('new') },
    { name: 'the blank turns over', start: async () => { await label.locator('input').fill('zoe@b.example'); await word('Turn it over') } },
    { name: 'a sent request comes into the row', start: async () => { await word('Send the request'); await page.locator('.friends-set [data-card][aria-label^="Request to zoe"]').waitFor() } },
    { name: 'the row goes to its start', start: () => page.keyboard.press('Home') },
    { name: 'the leaflet comes', start: async () => { await take('you'); await rest(page); await word('What friends see') } },
    { name: 'the leaflet goes', start: () => page.keyboard.press('Escape') },
    { name: 'the cartridge goes back', start: () => page.keyboard.press('Escape') },
    { name: 'the reader leaves the set', start: () => page.keyboard.press('Escape') },
  ]
  for (const { name, start } of motions) expect.soft(await expectInBudgets(page, name, start), `The motion "${name}" goes over its budget of React commits. ${RAISE}`).toBeLessThanOrEqual(MAX_COMMITS)
})

test('no frame of the letters goes over the budgets', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countCommits)
  await openHome(page, 'each=0&letters=8&books=2000')
  await installRecorder(page)
  const word = (name: string) => page.locator('.letter').getByRole('button', { name, exact: true }).click()
  const arrive = (count: number) => page.evaluate((count) => {
    window.room.requestFromMany(count)
    window.room.askForLetters()
  }, count)
  const motions: { name: string; start: () => Promise<void> }[] = [
    { name: 'a letter comes to the reader', start: async () => { await press(page, 'letters'); await page.locator('.letter').waitFor() } },
    { name: 'the letter goes back', start: () => page.keyboard.press('Escape') },
    { name: 'the next letter comes', start: async () => { await press(page, 'letters'); await page.locator('.letter').waitFor() } },
    { name: 'the letter becomes a card in the address book', start: async () => { await word('Accept'); await page.locator('.letter').waitFor({ state: 'detached' }) } },
    { name: 'the address book goes', start: () => page.keyboard.press('Escape') },
    { name: 'a letter arrives', start: async () => { await arrive(9); await page.waitForFunction(() => window.room.letters.standing.length === 9) } },
    { name: 'one more letter comes', start: async () => { await press(page, 'letters'); await page.locator('.letter').waitFor() } },
    { name: 'the letter tears', start: async () => { await word('Decline'); await word('Tear the letter'); await page.locator('.letter').waitFor({ state: 'detached' }) } },
  ]
  for (const { name, start } of motions) expect.soft(await expectInBudgets(page, name, start), `The motion "${name}" goes over its budget of React commits. ${RAISE}`).toBeLessThanOrEqual(MAX_COMMITS)
})

for (const room of ['books', 'films']) {
  test(`the desk leaves no picture behind in the room of the ${room}`, { tag: NIGHTLY }, async ({ page }) => {
    await page.goto(`/?room=${room}&books=2000`)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await page.evaluate(() => document.fonts.ready)
    await rest(page)
    const texturesNow = () => page.evaluate(() => window.room.stats.textures)
    /** The textures while a book or a can is open. */
    const whileOpen = async () => {
      await page.mouse.move(3, 3)
      const { x, y } = await someBook(page)
      await page.mouse.click(x, y)
      await page.locator('.page[data-ready="true"], .film-page[data-ready="true"]').waitFor()
      await rest(page)
      const textures = await texturesNow()
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => window.room.engine.pulled.awayId === null)
      await rest(page)
      return textures
    }
    const open = await whileOpen()
    const atRest = await texturesNow()
    const visited = await visitDesk(page)
    if (process.env['BUDGET_LOG']) console.log(room, { atRest, open }, Object.fromEntries(visited))
    expect(visited.get('the card of the desk'), 'The desk has no picture of its own, so this test proves nothing.').toBeGreaterThan(atRest)
    expect(visited.get('the figures of the rooms'), 'The figures have no picture of their own, so this test proves nothing.').toBeGreaterThan(atRest)
    expect.soft(await texturesNow(), 'The room at rest').toBe(atRest)
    expect.soft(await whileOpen(), 'An open thing').toBe(open)
    // The pictures go to the graphics card again.
    await installRecorder(page)
    await expectInBudgets(page, 'the desk comes again', () => press(page, 'desk-call'), { isAtDesk: true })
    await expectInBudgets(page, 'the keeper’s side comes again', () => press(page, 'keeper-key'), { isAtDesk: true })
  })
}

/** The moments of the opening in which the lamp changes: 0 is the first frame, 1 is a thing in front of the reader, and 2 is an open one. */
const MOMENTS = [0, 1] as const
/**
 * `seasons`: a series with so many seasons, or `null` for a book or a film. `pictureBytes`: the most bytes of pictures in one frame, when the thing has a
 * lower limit than `FRAME_BUDGETS`. The strip, the cans, and the poster of a case go to the graphics card in parts, see `sendPictures` in `OpenCase.ts`.
 */
const OPENED: { room: string; thing: string; seasons: number | null; pictureBytes?: number }[] = [
  { room: 'books', thing: 'a book', seasons: null },
  { room: 'films', thing: 'a can', seasons: null },
  { room: 'films', thing: 'a long series', seasons: 40, pictureBytes: 1_500_000 },
]

for (const { room, thing, seasons, pictureBytes } of OPENED) {
  test(`the lamp that changes while ${thing} opens keeps the budgets of a frame`, { tag: NIGHTLY }, async ({ page }) => {
    await page.goto(`/?room=${room}&books=2000`)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await page.evaluate(() => document.fonts.ready)
    await rest(page)
    const itemId = await page.evaluate((seasons) => {
      const { field, room, travels } = window.room.engine
      const now = Math.round(travels.bookcase.position / room.row)
      const found = field.places.find(({ area, board, book }) => area === 'bookcase' && (seasons === null ? !book.case && board === now : book.case?.seasons === seasons))
      if (!found) throw new Error('The room has no such thing.')
      if (seasons !== null) travels.bookcase.stepBy(found.board - now)
      return found.book.ownerId
    }, seasons)
    await rest(page)
    await installRecorder(page)
    const budgets = await budgetsOf(page)
    for (const moment of MOMENTS) {
      for (const change of ['off', 'on']) {
        const { frames } = await record(page, () => page.evaluate(async ({ itemId, moment }) => {
          const use = (selector: string) => {
            const button = document.querySelector<HTMLElement>(`.mirror ${selector}`)
            if (!button || button.closest('[inert]')) throw new Error(`The reader can't use ${selector} now.`)
            button.click()
          }
          const { engine } = window.room
          if (moment === 0) use('[data-object="lamp"]')
          use(`[data-item="${itemId}"]`)
          if (moment === 0) return
          while (engine.pulled.progress + engine.pulled.openAngle < moment) await new Promise(requestAnimationFrame)
          use('[data-object="lamp"]')
        }, { itemId, moment }), rest)
        const name = `the lamp goes ${change} at ${String(moment)}`
        expectFramesInBudgets(name, frames, budgets)
        if (pictureBytes) expect.soft(Math.max(...frames.map(({ textureBytes }) => textureBytes)), `${name}: the bytes of the pictures in one frame`).toBeLessThanOrEqual(pictureBytes)
        await page.keyboard.press('Escape')
        await page.waitForFunction(() => window.room.engine.pulled.awayId === null)
        await rest(page)
      }
    }
  })
}

for (const room of ['books', 'films']) {
  // The graphics card gets a form when a frame shows it for the first time, unless the room sent it before. A phone shows the smallest part of the room.
  test(`what a window shows for the first time keeps the budgets of a frame in the room: ${room}`, { tag: NIGHTLY }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/?room=${room}&books=2000`)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await page.evaluate(() => document.fonts.ready)
    await rest(page)
    await installRecorder(page)
    const budgets = await budgetsOf(page)
    const goTo = (share: number) => page.evaluate((share) => { const { rig, room } = window.room.engine; rig.goTo(room.width * share) }, share)
    for (const [name, start] of [
      ['a phone goes to the left end of the room', () => goTo(0)],
      ['a phone goes to the right end of the room', () => goTo(1)],
      ['the window gets wide', () => page.setViewportSize({ width: 1920, height: 1080 })],
    ] as const) {
      const { frames } = await record(page, start, rest)
      if (!(await expectNoFrames(page, name, frames))) expectFramesInBudgets(name, frames, budgets)
    }
  })
}

/** The motions that a reader sees most often. The other ones cost less, or they are the same frames again. */
const TIMED = ['lever', 'scroll', 'tidy up', 'book out', 'book back', 'drag a book', 'into the crate', 'floor closes', 'books fall', 'lamp off', 'desk away']

/** The times of the frames of `TIMED`. The motions between them run too, because they depend on each other. */
async function measureMotions(page: Page) {
  await installRecorder(page)
  const intervals: number[] = []
  const ratios = new Set<number>()
  let worstDelay = { milliseconds: 0, motion: '' }
  for (const motion of MOTIONS) {
    await motion.prepare?.(page)
    const { frames, inputDelay } = await record(page, () => motion.start(page), rest)
    for (const { ratio } of frames) ratios.add(ratio)
    if (!TIMED.includes(motion.name)) continue
    intervals.push(...frames.flatMap(({ interval }) => interval ?? []))
    if (inputDelay !== null && inputDelay > worstDelay.milliseconds) worstDelay = { milliseconds: inputDelay, motion: motion.name }
  }
  return { p95: percentile(intervals, 0.95), p99: percentile(intervals, 0.99), ratios: [...ratios], worstDelay }
}

test.describe('on the stand-in for an average computer', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium can slow down its scripts and draw with a known card.')

  test('a graphics card that is 10 times slower draws the motions in time', { tag: [NIGHTLY, ALONE] }, async ({ page, context }) => {
    await slowGraphics(context, 10)
    await open(page, BOOKS, 'full')
    const { p95, ratios } = await measureMotions(page)
    expect(ratios, 'A slow card draws fewer pixels.').toEqual([2])
    expectFaster('a slow frame (95 %) with a slow card', p95, 20)
  })

  test('the shutter shows its progress all the time while slow scripts load the room', { tag: [NIGHTLY, ALONE] }, async ({ page, context }) => {
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.addInitScript(installLoadRecorder, 0)
    await open(page)
    const { block } = await page.evaluate(() => (Reflect.get(window, 'loadRecording') as () => LoadRecording)())
    expectFaster('the longest stop of the page behind the shutter', block, 900)
  })

  test('the first book comes out without a stop, also with scripts that are 6 times slower', { tag: [NIGHTLY, ALONE] }, async ({ page, context }) => {
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 })
    await open(page)
    const { x, y } = await someBook(page)
    await page.mouse.move(x, y)
    await rest(page)
    // Only the page itself measures: a question from the test in the motion takes time from the frames.
    const longest = page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let longest = 0
          new PerformanceObserver((list) => {
            for (const { duration } of list.getEntries()) longest = Math.max(longest, duration)
          }).observe({ type: 'long-animation-frame' })
          const check = () => {
            if (document.querySelector('.page[data-ready="true"]')) setTimeout(() => { resolve(longest) }, 500)
            else requestAnimationFrame(check)
          }
          check()
        }),
    )
    await page.mouse.click(x, y)
    expectFaster('the longest frame while the first book comes out, with slow scripts', await longest, 100)
  })

  test('scripts that are 4 times slower keep the motions smooth', { tag: [NIGHTLY, ALONE] }, async ({ page, context }) => {
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await open(page, BOOKS, 'full')
    const { p95, p99, worstDelay } = await measureMotions(page)
    expectFaster(`the first frame after an input (${worstDelay.motion}) with slow scripts`, worstDelay.milliseconds, 110)
    expectFaster('a slow frame (95 %) with slow scripts', p95, 20)
    expectFaster('a slow frame (99 %) with slow scripts', p99, 60)
  })
})

test.describe('on the stand-in for the average laptop from 2015', () => {
  test.use({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 })
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium can draw with a known card.')

  test('at least 95 of 100 frames of the motions come in time for 30 in a second', { tag: [NIGHTLY, ALONE] }, async ({ page, context, browser }) => {
    const card = await measureCard(browser)
    test.skip(card.isBusy, `${NOT_MEASURED}: other programs use the graphics card.`)
    await slowGraphics(context, copiesFor(CARDS['from 2015'], card))
    await open(page, BOOKS, 'full')
    const { p95, ratios } = await measureMotions(page)
    expect(ratios, 'A slow card draws fewer pixels.').toEqual([1])
    // The screen has 60 pictures in a second, so a frame that comes in time needs 33.4 ms, and the next longer one 50 ms.
    expectFaster('a slow frame (95 %) on a laptop from 2015', p95, 40)
  })
})
