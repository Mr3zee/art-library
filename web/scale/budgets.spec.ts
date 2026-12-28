import { expect, type Page } from '@playwright/test'
import { CARDS, copiesFor, measureCard } from './graphicsCard.ts'
import { expectFaster, NOT_MEASURED } from './measure.ts'
import { MOTIONS } from './motions.ts'
import { expectInBudget, type KnownExcess } from './knownExcess.ts'
import { installLoadRecorder, type LoadRecording } from './loadRecorder.ts'
import { countCommits, countPrograms, FRAME_BUDGETS, installRecorder, percentile, record, slowGraphics, type FrameRecord } from './recorder.ts'
import { ALONE, BOOKS, MOST_DIFFERENT, NIGHTLY, open, press, rest, someBook, START_LIMIT, test } from './room.ts'
import { goHome, goTo, openHome, refused, visit } from './visits.ts'

/** Each room has its own values for these numbers, see `RoomBudgets`. */
const OF_ROOM = ['drawCalls', 'triangles'] as const
type Budget = (keyof typeof FRAME_BUDGETS | (typeof OF_ROOM)[number]) & keyof FrameRecord
const KEYS = [...OF_ROOM, ...(Object.keys(FRAME_BUDGETS) as (keyof typeof FRAME_BUDGETS)[])] satisfies Budget[]
const budgetsOf = async (page: Page) => ({ ...FRAME_BUDGETS, ...(await page.evaluate(() => window.room.engine.description.budgets)) })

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

const RAISE = 'Make it cheaper, or raise the budget on purpose: see "Performance budgets" in docs/architecture.md.'

test('no motion goes over the budgets of a frame', { tag: NIGHTLY }, async ({ page }) => {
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
    const { frames: all, beforeAnswer } = await record(page, () => motion.start(page), rest)
    // Before a way, the camera stands still.
    const frames = all.slice(Math.max(0, all.findIndex(({ way }) => way > 0)))
    for (const key of ['commits', 'layoutReads'] as const) expect.soft(beforeAnswer?.[key] ?? 0, `The first frame of the motion "${motion.name}" waits for more than its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(INPUT_BUDGETS[key])
    if (await expectNoFrames(page, motion.name, frames)) continue
    if (process.env['BUDGET_LOG']) console.log('motion', motion.name, KEYS.map((key) => `${key}=${String(Math.max(...frames.map((frame) => frame[key])))}`).join(' '))
    for (const key of KEYS) expect.soft(Math.max(...frames.map((frame) => frame[key])), `A frame of the motion "${motion.name}" goes over its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(budgets[key])
    if (!WHOLE_PICTURE.has(motion.name)) expect.soft(frames.filter(({ share }) => share === 1).length, `The motion "${motion.name}" draws the whole picture again. ${RAISE}`).toBe(0)
    if (WITHOUT_SHADOWS.has(motion.name)) expect.soft(Math.max(...frames.map(({ shadows }) => shadows)), `The motion "${motion.name}" draws shadows again. ${RAISE}`).toBe(0)
    const commits = frames.reduce((sum, frame) => sum + frame.commits, 0)
    expect.soft(commits, `The motion "${motion.name}" goes over its budget of React commits. ${RAISE}`).toBeLessThanOrEqual(MAX_COMMITS)
  }
})

interface MotionLimits {
  /** The motion ends at the front desk. The budget of the textures is for the room at rest, and the desk has a few pictures of its own. */
  isAtDesk?: boolean
  known?: Partial<Record<Budget, KnownExcess>>
}

/**
 * Records a motion, and compares each frame and the room after it with the budgets.
 *
 * @returns the commits of React in the motion
 */
async function expectInBudgets(page: Page, name: string, start: () => Promise<void>, { isAtDesk = false, known = {} }: MotionLimits = {}): Promise<number> {
  const { frames } = await record(page, start, rest)
  if (await expectNoFrames(page, name, frames)) return 0
  const commits = frames.reduce((sum, frame) => sum + frame.commits, 0)
  const { drawCalls, triangles, shadows, bufferBytes, textureBytes, programs } = Object.fromEntries(KEYS.map((key) => [key, Math.max(...frames.map((frame) => frame[key]))])) as Record<Budget, number>
  const [stats, budgets] = [await page.evaluate(() => window.room.stats), await budgetsOf(page)]
  if (process.env['BUDGET_LOG']) console.log(name, { frames: frames.length, commits, drawCalls, triangles, shadows, bufferBytes, textureBytes, programs, firstPrograms: frames[0]?.programs, lights: stats.lights, textures: stats.textures, textBytes: stats.textBytes })
  // The first door compiles its shaders while the room is at rest. No frame of a motion compiles one.
  const moving = frames.filter(({ interval }) => interval !== null)
  for (const key of KEYS) {
    const most = Math.max(...(key === 'programs' ? moving : frames).map((frame) => frame[key]))
    if (known[key]) expectInBudget(key, new Map([[name, most]]), budgets[key], known[key])
    else expect.soft(most, `A frame of the motion "${name}" goes over its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(budgets[key])
  }
  for (const key of isAtDesk ? (['lights', 'textBytes'] as const) : (['lights', 'textures', 'textBytes'] as const)) expect.soft(stats[key], `The room after the motion "${name}" goes over its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(budgets[key])
  return commits
}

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
    { name: 'the second room opens', isAtDesk: true, known: { bufferBytes: { debt: 'D-FIRSTROOM-1', most: 2_570_000 } }, start: async () => { await press(page, 'rooms-films'); await page.waitForFunction(() => window.room.engine.objects.waySign.hotspotOf('right') !== null) } },
    // The desk keeps its pictures after it went down, so the test below compares the textures.
    { name: 'the desk goes away', isAtDesk: true, start: () => page.keyboard.press('Escape') },
  ]
  for (const { name, start, ...limits } of motions) await expectInBudgets(page, name, start, limits)
})

test('the figures of the rooms leave no picture behind for an open can', async ({ page }) => {
  await page.goto('/?books=200&room=films')
  await page.waitForFunction(() => 'room' in window && window.room.engine.description.id === 'films' && window.room.engine.extras.has('rooms'), null, { timeout: START_LIMIT })
  await rest(page)
  const goAway = async () => { await page.keyboard.press('Escape'); await rest(page) }
  /** The textures while a can is open, after the desk went down. */
  const withOpenCan = async () => {
    expect(await page.evaluate(() => window.room.engine.objects.desk.edge), 'The desk is still in the view.').toBeNull()
    const can = await page.evaluate(() => window.room.books.find((each) => each.area === 'bookcase' && each.mode === 'shelf' && !window.room.engine.field.bookOf(each.itemId)?.case && each.top > 0 && each.bottom < innerHeight && each.left > 0 && each.right < innerWidth))
    if (!can) throw new Error('There is no can.')
    await page.mouse.click((can.left + can.right) / 2, (can.top + can.bottom) / 2)
    await page.locator('.film-page[data-ready="true"]').waitFor()
    await rest(page)
    const { textures } = await page.evaluate(() => window.room.stats)
    await goAway()
    return textures
  }
  await press(page, 'desk-call')
  await rest(page)
  await goAway()
  const afterDesk = await withOpenCan()
  await press(page, 'desk-call')
  await rest(page)
  await press(page, 'rooms-sign')
  await rest(page)
  await goAway()
  if (await page.evaluate(() => window.room.engine.objects.desk.edge !== null)) await goAway()
  const afterFigures = await withOpenCan()
  if (process.env['BUDGET_LOG']) console.log('textures with an open can', { afterDesk, afterFigures })
  expect(afterFigures).toBeLessThanOrEqual(afterDesk)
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

/** The moments of the opening in which the lamp changes: 0 is the first frame, 1 is a thing in front of the reader, and 2 is an open one. */
const MOMENTS = [0, 1] as const
/** `seasons`: a series with so many seasons, or `null` for a book or a film. */
const OPENED: { room: string; thing: string; seasons: number | null }[] = [
  { room: 'books', thing: 'a book', seasons: null },
  { room: 'films', thing: 'a can', seasons: null },
  { room: 'films', thing: 'a long series', seasons: 40 },
]

for (const { room, thing, seasons } of OPENED) {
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
    const most = { drawCalls: new Map<string, number>(), triangles: new Map<string, number>(), shadows: new Map<string, number>(), programs: new Map<string, number>() }
    const keys = Object.keys(most) as (keyof typeof most)[]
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
        for (const key of keys) most[key].set(name, Math.max(...frames.map((frame) => frame[key])))
        if (process.env['BUDGET_LOG']) console.log(thing, name, ...keys.map((key) => `${key}=${String(most[key].get(name))}`))
        await page.keyboard.press('Escape')
        await page.waitForFunction(() => window.room.engine.pulled.awayId === null)
        await rest(page)
      }
    }
    for (const key of keys) expectInBudget(key, most[key], budgets[key])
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
