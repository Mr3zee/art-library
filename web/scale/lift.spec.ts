import { expect, type Page } from '@playwright/test'
import { TURNS } from '../src/world/objects/liftPlan.ts'
import { FRAME_BUDGETS, installRecorder, record } from './recorder.ts'
import { announced, expectOnShelf, isbnOf, item, NIGHTLY, open, openBook, pointOf, press, rest, START_LIMIT, test } from './room.ts'
import { goTo, heading, openHome } from './visits.ts'

const MATILDA = '9780142410370'
const DRAWER = 'drawer-2'
const WHEEL = 'On the wishlist wheel'
const SHELF = 'On a shelf, unread'
/** At least so many looks at the way, otherwise the test saw nothing. */
const ENOUGH = 20

interface Ride {
  /** The looks at the new books on their way: one after each step of the motions, so a slow computer has them all too. */
  frames: number
  /** The titles of the new books that the platform carried. */
  carried: string[]
  /** The least turns of the winch while a new book was between the flaps or below them. */
  least: number
  /** The most turns of the winch. */
  most: number
  /** The smallest and the largest size of a new book on its way. */
  sizes: [least: number, most: number]
}

interface Rider { isEmerging: boolean; isOnLift: boolean; size: { height: number }; pose: { y: number; size: number }; place: { book: { itemId: string; title: string } } }

const card = (page: Page) => page.locator('.catalog-card:not([inert])')
const word = (page: Page, name: string | RegExp) => card(page).getByRole('button', { name })

/** Looks for contacts and at the lift after each step of the motions. */
async function watch(page: Page) {
  await page.evaluate(() => {
    const ride: Ride = { frames: 0, carried: [], least: Infinity, most: 0, sizes: [1, 1] }
    Object.assign(window, { ride })
    window.room.watchCollisions()
    const { motor, field, objects: { lift } } = window.room.engine
    const tick = motor.tick.bind(motor)
    motor.tick = (...values) => {
      tick(...values)
      const { turns } = lift.run.winch
      ride.most = Math.max(ride.most, turns)
      for (const { isEmerging, isOnLift, size, pose, place } of (Reflect.get(field, 'actors') as Map<string, Rider>).values()) {
        if (!isEmerging) continue
        ride.frames++
        ride.sizes = [Math.min(ride.sizes[0], pose.size), Math.max(ride.sizes[1], pose.size)]
        if (!isOnLift) continue
        if (!ride.carried.includes(place.book.title)) ride.carried.push(place.book.title)
        // A flap is 5 mm thick and lies in the top of the counter.
        if (pose.y < lift.place.counter.top - 1 && pose.y + size.height > lift.place.counter.top - 6) ride.least = Math.min(ride.least, turns)
      }
    }
  })
  return () => page.evaluate(() => {
    const report = window.room.stopCollisions()
    const contacts = report?.collisions.map(({ first, second, depth, samples, at, phases, place }) => `${first} | ${second}: ${depth.toFixed(1)} mm, ${String(samples)} samples at ${at.toFixed(2)} s (${phases}) near ${place.join()}`)
    return { ...(window as unknown as { ride: Ride }).ride, contacts, isShut: window.room.engine.objects.lift.run.isShut }
  })
}

async function find(page: Page, isbn: string, drawer = DRAWER) {
  await press(page, drawer)
  await card(page).getByLabel('ISBN, title, or author').fill(isbn)
  await expect(word(page, WHEEL)).toBeVisible()
}

/** @param shelf without it, the book goes to the wheel */
async function put(page: Page, shelf?: string) {
  if (shelf === undefined) return word(page, WHEEL).click()
  await word(page, SHELF).click()
  await word(page, new RegExp(`^${shelf}$`)).click()
}

/** Writes the card of a film, or of a series with this number of seasons, and waits until the card asks for its place. */
async function write(page: Page, title: string, seasons: number) {
  const line = (name: string) => card(page).getByRole('textbox', { name, exact: true })
  await press(page, 'drawer-7')
  await expect(card(page)).toHaveAttribute('data-still', 'true')
  if (seasons > 0) await page.getByRole('group', { name: 'Kinds of cards' }).getByRole('button', { name: 'Series', exact: true }).click()
  await line('Title').fill(title)
  if (seasons > 0) {
    await word(page, 'Seasons…').click()
    await word(page, 'Many…').click()
    await line('Number of seasons').fill(String(seasons))
    await line('Episodes in each season').fill('8')
    await word(page, 'Fill in').click()
  }
  await word(page, 'Write it down').click()
  await expect(word(page, 'On the wishlist trolley')).toBeVisible()
}

for (const books of [0, 2000]) {
  // The case of 20 seasons is the longest one. On the trolley it is folded, and on a shelf it has its full width.
  for (const [thing, seasons] of [['a new can', 0], ['the case of one season', 1], ['the longest case', 20]] as const) {
    test(`the film lift brings ${thing} to the trolley and to a shelf with ${String(books)} more films`, async ({ page }) => {
      await page.goto(`/?room=films${books > 0 ? `&books=${String(books)}` : ''}`)
      await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
      await rest(page)
      for (const place of ['trolley', 'shelf']) {
        const title = `Tin Harbor for the ${place}`
        await write(page, title, seasons)
        const there = await watch(page)
        if (place === 'trolley') await word(page, 'On the wishlist trolley').click()
        else {
          await word(page, 'On a shelf, not watched').click()
          await card(page).locator('.card-shelves button').first().click()
        }
        await expect(announced(page)).toContainText(title)
        await rest(page)
        const ride = await there()
        expect(ride.contacts).toEqual([])
        expect(ride.frames).toBeGreaterThan(ENOUGH)
        expect(ride.carried).toEqual([title])
        expect(ride.sizes).toEqual([1, 1])
        expect(ride.least, 'the flaps are open while the thing is between them').toBeGreaterThanOrEqual(TURNS.flaps)
        expect(ride.isShut).toBe(true)
      }
    })
  }
}

for (const [shelf, books] of [[undefined, 0], ['Other worlds', 0], [undefined, 2000], ['Shelf 3', 2000]] as const) {
  test(`the lift brings a new book for ${shelf ?? 'the wheel'} with ${String(books)} more books`, async ({ page }) => {
    await open(page, books)
    await find(page, MATILDA)
    const there = await watch(page)
    await put(page, shelf)
    await expectOnShelf(page, 'Matilda')
    await rest(page)
    const ride = await there()
    expect(ride.contacts).toEqual([])
    expect(ride.frames).toBeGreaterThan(ENOUGH)
    expect(ride.carried).toEqual(['Matilda'])
    expect(ride.sizes).toEqual([1, 1])
    expect(ride.least, 'the flaps are open while the book is between them').toBeGreaterThanOrEqual(TURNS.flaps)
    expect(ride.isShut).toBe(true)
    await expect(page.locator(`[data-object="${DRAWER}"]`)).toHaveAttribute('aria-expanded', 'false')
  })
}

for (const room of ['books', 'films']) {
  test(`the lift keeps the budgets of a frame in the room of the ${room}`, { tag: NIGHTLY }, async ({ page }) => {
    await page.goto(`/?room=${room}&books=2000`)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await rest(page)
    await installRecorder(page)
    const budgets = { ...(await page.evaluate(() => window.room.engine.description.budgets)), ...FRAME_BUDGETS }
    if (room === 'books') await find(page, MATILDA)
    else await write(page, 'Tin Harbor', 20)
    await rest(page)
    const { frames } = await record(page, async () => {
      if (room === 'books') await word(page, WHEEL).click()
      else {
        // One more board on the trolley makes all its boards again in one frame, see D-LIFT-1 in docs/tech-debt.md.
        await word(page, 'On a shelf, not watched').click()
        await card(page).locator('.card-shelves button').first().click()
      }
      await page.waitForFunction(() => window.room.engine.objects.lift.isUp)
    }, rest)
    expect(frames.length).toBeGreaterThan(ENOUGH)
    for (const key of ['drawCalls', 'triangles', 'shadows', 'bufferBytes', 'textureBytes', 'programs'] as const) {
      const most = Math.max(...frames.map((frame) => frame[key]))
      if (process.env['BUDGET_LOG']) console.log(`lift ${room}`, key, most)
      expect.soft(most, key).toBeLessThanOrEqual(budgets[key])
    }
  })
}

test('the drawer shuts before the lift has brought its book', async ({ page }) => {
  await open(page, 0)
  await find(page, MATILDA)
  await page.evaluate(() => { window.room.engine.field.isWayFree = (depth) => depth === 0 })
  await put(page)
  await page.waitForFunction(() => window.room.engine.objects.lift.isUp)
  await expect(page.locator(`[data-object="${DRAWER}"]`)).toHaveAttribute('aria-expanded', 'false')
})

test('the lift brings several single books one after the other', async ({ page }) => {
  await open(page)
  const there = await watch(page)
  for (const [index, shelf] of ['Shelf 3', undefined, 'Shelf 3'].entries()) {
    await find(page, isbnOf(index))
    await put(page, shelf)
    // The next card can come while the last book is still on its way.
    await expect(page.locator('.catalog-card')).toHaveCount(0)
  }
  await rest(page)
  const ride = await there()
  expect(ride.contacts).toEqual([])
  expect(ride.carried).toHaveLength(3)
  expect(ride.isShut).toBe(true)
})

test('in a narrow window, the reader sees the book come up, and then its place', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 600 })
  await open(page, 0)
  await find(page, MATILDA)
  const there = await watch(page)
  await page.evaluate(() => {
    const { motor, rig, objects: { lift } } = window.room.engine
    const tick = motor.tick.bind(motor)
    const seen: { middle: number }[] = []
    Object.assign(window, { seen })
    motor.tick = (...values) => {
      tick(...values)
      // The middle of the lift, from -1 at the left edge of the window to 1 at the right one.
      if (lift.run.load !== null && lift.isUp) seen.push({ middle: rig.camera.position.clone().set(lift.space.x, lift.region.top, lift.space.front).project(rig.camera).x })
    }
  })
  await put(page)
  await expectOnShelf(page, 'Matilda')
  await rest(page)
  const middles = await page.evaluate(() => (window as unknown as { seen: { middle: number }[] }).seen.map(({ middle }) => middle))
  expect(middles.length).toBeGreaterThan(0)
  expect(Math.max(...middles.map(Math.abs)), 'the lift is in the window while its book is up').toBeLessThan(0.9)
  const { x } = await pointOf(page, 'Matilda')
  expect(x).toBeGreaterThan(0)
  expect(x).toBeLessThan(820)
  expect(await there()).toMatchObject({ contacts: [], carried: ['Matilda'], isShut: true })
})

test('the card of the last drawer stands over the counter of the lift', async ({ page }) => {
  await open(page, 0)
  const there = await watch(page)
  await find(page, MATILDA, 'drawer-5')
  await rest(page)
  await put(page)
  await expectOnShelf(page, 'Matilda')
  await rest(page)
  expect(await there()).toMatchObject({ contacts: [], carried: ['Matilda'], isShut: true })
})

test('a book from the lift can go into the crate', async ({ page }) => {
  await open(page, 0)
  await find(page, MATILDA)
  const there = await watch(page)
  await put(page)
  await expectOnShelf(page, 'Matilda')
  await rest(page)
  const from = await pointOf(page, 'Matilda')
  const to = await page.evaluate(() => {
    const { engine } = window.room
    const { x, y } = engine.project(engine.room.crate.x, engine.room.floor + 150, 0)
    return { x, y }
  })
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await rest(page)
  await page.mouse.up()
  await expect(page.locator('[data-object^="crate-book "]')).toHaveCount(1)
  await rest(page)
  const ride = await there()
  expect(ride.contacts).toEqual([])
  expect(ride.carried).toEqual(['Matilda'])
})

for (const [room, title, thing] of [['books', 'Matilda', MATILDA], ['films', 'Tin Harbor', 'Tin Harbor']] as const) {
  test(`a new thing from another device comes up with the lift in the room of the ${room}, and it waits while another thing is open`, async ({ page }) => {
    await page.goto(`/?room=${room}`)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await rest(page)
    const isShut = () => page.evaluate(() => window.room.engine.objects.lift.run.isShut)
    const awayId = () => page.evaluate(() => window.room.engine.pulled.awayId)
    const there = await watch(page)
    await page.locator('.mirror [data-item]').first().press('Enter')
    await expect.poll(awayId).not.toBeNull()
    await rest(page)
    await page.evaluate((thing) => window.room.addElsewhere(thing), thing)
    await expect(item(page, title)).toBeAttached()
    // A thing that waits counts as a motion for "rest", but the room draws no frames for it.
    await expect.poll(() => page.evaluate(() => window.room.engine.motor.isMoving)).toBe(false)
    expect(await isShut(), 'the lift waits while a thing is open').toBe(true)
    await page.keyboard.press('Escape')
    await expect.poll(isShut).toBe(false)
    await rest(page)
    expect(await there()).toMatchObject({ contacts: [], carried: [title], sizes: [1, 1], isShut: true })
  })
}

test('with calm motion, the new book is at its place and the lift stays shut', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, 0)
  await find(page, MATILDA)
  const there = await watch(page)
  await put(page)
  await expectOnShelf(page, 'Matilda')
  await rest(page)
  expect(await there()).toMatchObject({ contacts: [], most: 0, isShut: true })
})

test('a correction of a record doesn\'t move the lift', async ({ page }) => {
  await open(page, 0)
  await press(page, DRAWER)
  await page.getByRole('group', { name: 'Kinds of cards' }).getByRole('button', { name: 'By hand' }).click()
  await card(page).getByLabel('Title', { exact: true }).fill('Quiet Rooms')
  await word(page, 'Write it down').click()
  await put(page, 'Ideas')
  await expect(item(page, 'Quiet Rooms')).toBeFocused()
  await rest(page)
  const there = await watch(page)
  await (await openBook(page, 'Quiet Rooms')).getByRole('button', { name: 'Correct the record' }).click()
  await card(page).getByLabel('Title', { exact: true }).fill('Loud Rooms')
  await word(page, 'Write it down').click()
  await expect(page.locator('.catalog-card')).toHaveCount(0)
  await rest(page)
  expect(await there()).toMatchObject({ contacts: [], carried: [], most: 0 })
})

test('the lift stays shut in the library of a friend', async ({ page }) => {
  await openHome(page)
  const there = await watch(page)
  await goTo(page, 'kim')
  await expect(heading(page, 'Kim')).toBeAttached()
  await rest(page)
  expect(await there()).toMatchObject({ contacts: [], carried: [], most: 0 })
})

test('the reader hears where the new book of the lift is', async ({ page }) => {
  await open(page, 0)
  await find(page, MATILDA)
  await put(page)
  await expect(announced(page)).toContainText('On the wishlist wheel: Matilda')
  await rest(page)
  await expect(item(page, 'Matilda')).toBeFocused()
})
