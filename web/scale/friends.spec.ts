import { expect, type Page } from '@playwright/test'
import type { DeskProbe } from '../src/world/deskHook.ts'
import { findPaleWords, readSheet, turnLampOff } from './contrast.ts'
import { expectStill, lift, objectOf, pointOf, press, rest, test } from './room.ts'
import { doorAt, heading, isHome, openHome, refused } from './visits.ts'
import { LEAST_SIZE, readSizes } from './words.ts'

declare global {
  interface Window {
    desk: DeskProbe
  }
}

/** Friends in each state, and also sent requests and blocks. See `addDemoFriends` in `shared/client`. */
const CARDS: Record<string, { name: string | null; state: RegExp | null }> = {
  'kim@b.example': { name: 'Kim', state: null },
  'noor@newlock.example': { name: 'Noor', state: /^New lock: check with your friend$/ },
  'ron@waiting.example': { name: 'Ron', state: /^Waits for the other library$/ },
  'ada@b.example': { name: null, state: /^Sent on .+, goes away on .+$/ },
}

const book = (page: Page) => page.locator('.address-book')
const cardOn = (page: Page, address: string) => book(page).locator('.book-card').filter({ hasText: address })
const taken = (page: Page) => page.locator('.friend-card:not([inert])')
const word = (page: Page, name: string) => taken(page).getByRole('button', { name, exact: true })
const inRack = (page: Page) => page.evaluate(() => window.room.addressBook)
const servers = (page: Page) => page.evaluate(() => window.room.friendsOnServer)
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-object') ?? document.activeElement?.getAttribute('data-card') ?? document.activeElement?.textContent ?? null)

async function openAt(page: Page, query: string) {
  await page.goto(`/?${query}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

async function openBook(page: Page) {
  await press(page, 'address-book')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
}

/** The mouse is at no thing of the room. */
const moveAway = (page: Page) => page.mouse.move(3, 3)

/** Turns to the page of a friend with the letter, and takes the card. */
async function take(page: Page, name: string, address: string) {
  await page.keyboard.press(name.charAt(0).toLowerCase())
  await rest(page)
  await cardOn(page, address).click()
  await expect(taken(page)).toHaveAttribute('data-still', 'true')
  await rest(page)
}

/** Turns all pages from the front to the back. */
async function walk(page: Page, look: (name: string) => Promise<void>) {
  await page.keyboard.press('Home')
  await rest(page)
  const read = () => book(page).locator('.book-side:not([inert])').allInnerTexts()
  for (let count = 0; count < 60; count++) {
    const before = await read()
    await look(`the pages ${String(count)}`)
    await page.keyboard.press('ArrowRight')
    await rest(page)
    if (before.join() === (await read()).join()) return
  }
  throw new Error('The book has no last page.')
}

const readCards = (page: Page) => book(page).locator('.book-side:not([inert]) .book-card').evaluateAll((cards) => cards.map((card) => ({
  address: card.querySelector('.book-address')?.textContent ?? '',
  name: card.querySelector('.book-name')?.textContent ?? null,
  state: card.querySelector('.book-state')?.textContent ?? null,
})))

test.describe('with the density of a usual screen', () => {
  test.use({ deviceScaleFactor: 2 })
  test('the address book stands in its rack, and its word is readable by day and at night', async ({ page }) => {
    await openHome(page)
    await moveAway(page)
    const { left, right, top, bottom } = await objectOf(page, 'address-book')
    const bell = await objectOf(page, 'desk-call')
    expect(left).toBeGreaterThan(bell.right)
    expect(top).toBeGreaterThan(0)
    const [width, height] = [right - left, bottom - top]
    // The label is the upper part of the cover.
    const label = { x: left + width * 0.2, y: top + height * 0.21, width: width * 0.6, height: height * 0.14 }
    expect((await readSheet(page, label)).contrast).toBeGreaterThan(4.5)
    await turnLampOff(page)
    await moveAway(page)
    expect((await readSheet(page, label)).contrast).toBeGreaterThan(2)
  })
})

test('the address book lists each friend with the name, the complete address, and the state', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  const cards: Awaited<ReturnType<typeof readCards>> = []
  await walk(page, async () => { cards.push(...(await readCards(page))) })
  const names = cards.map(({ name, address }) => name ?? address)
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })))
  for (const address of await servers(page)) expect(cards.filter((card) => card.address === address), address).toHaveLength(1)
  for (const [address, { name, state }] of Object.entries(CARDS)) {
    const card = cards.find((each) => each.address === address)
    expect(card?.name, address).toBe(name)
    if (state) expect(card?.state, address).toMatch(state)
    else expect(card?.state, address).toBeNull()
  }
})

for (const count of [0, 1, 12, 200]) {
  test(`${String(count)} friends: each one is in the book, and no card leaves its page`, async ({ page }) => {
    await openAt(page, count === 0 ? 'friends=0' : `friends=${String(count)}&each=0`)
    await openBook(page)
    const seen: string[] = []
    await walk(page, async (name) => {
      seen.push(...(await readCards(page)).map(({ address }) => address))
      const outside = await book(page).locator('.book-side:not([inert])').evaluateAll((sides) =>
        sides.flatMap((side) => [...side.querySelectorAll<HTMLElement>('.book-card')].filter((card) => (card.lastElementChild?.getBoundingClientRect().bottom ?? 0) > card.getBoundingClientRect().bottom || card.getBoundingClientRect().bottom > (side.querySelector('.book-foot')?.getBoundingClientRect().top ?? 0)).map((card) => card.textContent)))
      expect(outside, name).toEqual([])
    })
    expect(new Set(seen).size).toBe(count)
    expect(seen).toHaveLength(count)
    expect([...seen].sort()).toEqual((await servers(page)).sort())
    if (count !== 200) return
    // A letter goes to the next name with it, and a tab goes to its page.
    await page.keyboard.press('Home')
    await rest(page)
    await page.keyboard.press('m')
    await rest(page)
    const first = await focused(page)
    await expect(book(page).locator('.book-card:focus .book-name')).toHaveText(/^M/)
    await page.keyboard.press('m')
    await rest(page)
    expect(await focused(page)).not.toBe(first)
    await book(page).getByRole('button', { name: 'Friends with A', exact: true }).click()
    await rest(page)
    expect((await readCards(page)).some(({ name }) => name?.startsWith('A'))).toBe(true)
  })
}

test('the book without friends opens at its inviting page', async ({ page }) => {
  await openAt(page, 'friends=0')
  await openBook(page)
  await expect(book(page).getByRole('heading', { name: 'Nobody yet' })).toBeVisible()
  await expect(book(page).locator('.book-tab')).toHaveCount(0)
})

test('a visit starts from a card, and the door comes only after the book is in its rack', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await take(page, 'Kim', 'kim@b.example')
  await page.evaluate(() => {
    const early: number[] = []
    Object.assign(window, { earlyDoor: early })
    const { engine } = window.room
    const look = () => {
      const door = engine.extras.get('door')
      if (door && 'progress' in door && !window.room.addressBook.isHome) early.push(Number(door.progress))
      requestAnimationFrame(look)
    }
    look()
  })
  await word(page, 'Visit').click()
  await expect(heading(page, 'Kim')).toHaveCount(1, { timeout: 60_000 })
  await expect.poll(() => doorAt(page), { timeout: 60_000 }).toBe(1)
  await rest(page)
  expect(await page.evaluate(() => (window as unknown as { earlyDoor: number[] }).earlyDoor)).toEqual([])
  // A friend's room has no address book.
  expect((await inRack(page)).isThere).toBe(false)
  await expect(page.locator('[data-object="address-book"]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await isHome(page)
  expect(await inRack(page)).toMatchObject({ isThere: true, isHome: true })
})

test('a refused visit from a card shows its reason on the door', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await take(page, 'Lee', 'lee@offline.example')
  await word(page, 'Visit').click()
  expect(await refused(page)).not.toBe('')
  expect((await inRack(page)).isHome).toBe(true)
})

test('only the second pull removes a friend', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await take(page, 'Kim', 'kim@b.example')
  await word(page, 'Remove').click()
  await rest(page)
  await expect(taken(page).getByRole('alert')).toHaveText('Kim can’t visit you any more, and you can’t visit Kim. Kim isn’t told.')
  expect(await servers(page)).toContain('kim@b.example')
  // Anything else puts the card back.
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(taken(page)).toHaveCount(0)
  await expect(cardOn(page, 'kim@b.example')).toBeFocused()
  expect(await servers(page)).toContain('kim@b.example')
  await cardOn(page, 'kim@b.example').click()
  await rest(page)
  // The first pull was forgotten.
  await expect(taken(page).getByRole('alert')).toHaveCount(0)
  await word(page, 'Remove').click()
  await rest(page)
  await word(page, 'Tear the card').click()
  await expect.poll(() => servers(page)).not.toContain('kim@b.example')
  await rest(page)
  await expect(page.locator('.friend-card')).toHaveCount(0)
  await expect(cardOn(page, 'kim@b.example')).toHaveCount(0)
  expect(await focused(page)).not.toBeNull()
})

test('a press beside the card puts it back, and the next one puts the book away', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await take(page, 'Kim', 'kim@b.example')
  await word(page, 'Block').click()
  await rest(page)
  await page.mouse.click(20, 400)
  await rest(page)
  await expect(taken(page)).toHaveCount(0)
  await expect(book(page)).toHaveCount(1)
  expect(await servers(page)).toContain('kim@b.example')
  await page.mouse.click(20, 400)
  await rest(page)
  await expect(book(page)).toHaveCount(0)
  expect((await inRack(page)).isHome).toBe(true)
})

test('a blocked friend goes to the last page, and a stroke takes the address off it', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await take(page, 'Kim', 'kim@b.example')
  await word(page, 'Block').click()
  await rest(page)
  await word(page, 'Tear the card').click()
  await expect.poll(() => servers(page)).not.toContain('kim@b.example')
  await rest(page)
  await page.keyboard.press('End')
  await rest(page)
  const strike = book(page).getByRole('button', { name: 'Strike out kim@b.example' })
  await expect(strike).toHaveCount(1)
  await strike.click()
  await expect(strike).toHaveCount(0)
})

test('a new lock needs the word of the reader', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await take(page, 'Noor', 'noor@newlock.example')
  await expect(taken(page)).toContainText('Check with your friend')
  await expect(taken(page).locator('.friend-key')).toHaveCount(2)
  await expect(word(page, 'Visit')).toHaveCount(0)
  await word(page, 'It is right').click()
  await rest(page)
  await expect(cardOn(page, 'noor@newlock.example').locator('.book-state')).toHaveCount(0)
})

test('friends see what the card "What friends see" says', async ({ page }) => {
  await openAt(page, 'friends=switches')
  await openBook(page)
  const seen = () => page.evaluate(() => window.room.seenByFriends)
  for (const [label, key] of [['Your ratings', 'hasRatings'], ['The dates of your reads', 'hasDates'], ['Your reviews', 'hasReviews'], ['Your wishlist', 'hasWishlist']] as const) {
    const box = book(page).getByRole('switch', { name: label })
    await expect(box).toHaveAttribute('aria-checked', 'true')
    expect((await seen())?.[key], label).toBe(true)
    await box.click()
    await expect(box).toHaveAttribute('aria-checked', 'false')
    await expect.poll(async () => (await seen())?.[key], label).toBe(false)
  }
  await book(page).getByRole('switch', { name: 'Your reviews' }).click()
  await expect.poll(async () => (await seen())?.hasReviews).toBe(true)
})

test('a hidden book is in the list, and friends see it again after a press', async ({ page }) => {
  await openHome(page, 'hidden=1')
  const titles = async () => (await page.evaluate(() => window.room.seenByFriends))?.titles ?? []
  await openBook(page)
  await page.keyboard.press('Home')
  await rest(page)
  await page.keyboard.press('ArrowRight')
  await rest(page)
  const row = book(page).locator('.book-list li').first()
  const title = await row.locator('b').innerText()
  expect(await titles()).not.toContain(title)
  await row.getByRole('button', { name: `Show ${title} to friends again` }).click()
  await expect.poll(titles).toContain(title)
  // The line stays, so the reader can take the press back.
  await row.getByRole('button', { name: `Hide ${title} from friends again` }).click()
  await expect.poll(titles).not.toContain(title)
})

test('without contact to other libraries, the book is there and says it', async ({ page }) => {
  await openHome(page, 'contact=off')
  await openBook(page)
  await page.keyboard.press('Home')
  await rest(page)
  await expect(book(page)).toContainText('only readers of this library can be friends now')
  await openHome(page)
  await openBook(page)
  await page.keyboard.press('Home')
  await rest(page)
  await expect(book(page)).not.toContainText('only readers of this library can be friends now')
})

test('a book that didn\'t load stays closed and says it', async ({ page }) => {
  await openHome(page, 'friendsFail=1')
  await press(page, 'address-book')
  await rest(page)
  const slip = page.getByRole('group', { name: 'Slip at the address book' })
  await expect(slip.getByRole('alert')).toContainText('doesn’t open at the moment')
  expect((await inRack(page)).isHome).toBe(true)
  await page.evaluate(() => { window.room.failFriends(false) })
  await slip.getByRole('button', { name: 'Try again' }).click()
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await expect(book(page)).toHaveCount(1)
})

test('nothing of the friends stays after the end of the session', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await take(page, 'Kim', 'kim@b.example')
  await page.evaluate(() => {
    window.desk.endSession()
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(book(page)).toHaveCount(0)
  await rest(page)
  expect(await page.evaluate(() => /@(?!keyframes)[a-z]+\.example/.exec(document.body.innerHTML)?.[0] ?? null)).toBeNull()
  expect((await inRack(page)).isHome).toBe(true)
})

test('the book shows no difference between a request to a reader who blocks, to nobody, and to a silent library', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  const found: Record<string, string> = {}
  await walk(page, async () => {
    for (const address of ['olga@a.example', 'nobody@b.example', 'ada@b.example']) {
      const card = cardOn(page, address)
      if ((await card.count()) === 0) continue
      const outside = await card.evaluate((element) => element.outerHTML)
      await card.click()
      await rest(page)
      const inside = await page.locator('.friend-card-text').evaluate((element) => element.outerHTML)
      await page.keyboard.press('Escape')
      await rest(page)
      found[address] = `${outside}${inside}`.replaceAll(address, 'ADDRESS').replace(/data-card="[^"]*"/, '').replace(/top: [\d.]+px/, '')
    }
  })
  expect(Object.keys(found)).toHaveLength(3)
  expect(new Set(Object.values(found)).size).toBe(1)
})

test('the keyboard opens the address book, takes a card, and comes back to the rack', async ({ page, browserName }) => {
  await openHome(page)
  await page.locator('[data-object="address-book"]').focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  await page.keyboard.press('k')
  await rest(page)
  await expect(cardOn(page, 'kim@b.example')).toBeFocused()
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(word(page, 'Visit')).toBeFocused()
  // Safari goes to a button only with the option key.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
  await expect(word(page, 'Remove')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(word(page, 'Tear the card')).toBeFocused()
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(cardOn(page, 'kim@b.example')).toBeFocused()
  // The focus is at the rack at once, before the book is there.
  await page.keyboard.press('Escape')
  expect(await focused(page)).toBe('address-book')
  await rest(page)
  await expect(book(page)).toHaveCount(0)
})

test('the mirror has the friends of the other pages only while the book is open', async ({ page }) => {
  await openHome(page)
  const list = page.getByRole('list', { name: 'Friends on other pages' })
  await expect(list).toHaveCount(0)
  await openBook(page)
  await page.keyboard.press('Home')
  await rest(page)
  await expect(list.getByRole('listitem').filter({ hasText: 'kim@b.example' })).toHaveText('Kim, kim@b.example. A friend')
  await page.keyboard.press('k')
  await rest(page)
  // The card on the open page isn't there two times.
  await expect(list.getByRole('listitem').filter({ hasText: 'kim@b.example' })).toHaveCount(0)
  await expect(cardOn(page, 'kim@b.example')).toHaveAccessibleName('Kim, kim@b.example. A friend')
})

for (const light of ['day', 'night'] as const) {
  test(`all words of the address book are readable by ${light}`, async ({ page }) => {
    await openHome(page, 'hidden=1')
    if (light === 'night') await turnLampOff(page)
    await openBook(page)
    const look = async (name: string) => {
      expect.soft((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
      expect.soft(await findPaleWords(page, name)).toEqual([])
    }
    await walk(page, look)
    await take(page, 'Noor', 'noor@newlock.example')
    await look('the card of Noor')
    await word(page, 'Remove').click()
    await rest(page)
    await look('the first pull')
  })
}

test('in the test language, no word of the address book leaves its paper', async ({ page }) => {
  await openHome(page, 'hidden=1&language=test')
  await openBook(page)
  const look = async (name: string) => {
    const crowded = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.book-side:not([inert]) :is(p, h2, b, i, span, button:not(.book-card), li), .friend-card:not([inert]) :is(p, button)')].flatMap((element) => {
      const paper = element.closest<HTMLElement>('.book-side, .friend-card')?.getBoundingClientRect()
      const { left, right, bottom } = element.getBoundingClientRect()
      const isTab = element.classList.contains('book-tab')
      return !isTab && paper && (left < paper.left - 1 || right > paper.right + 1 || bottom > paper.bottom + 1 || element.scrollWidth > element.clientWidth + 2 && element.clientWidth > 0) ? [element.textContent] : []
    }))
    expect.soft(crowded, name).toEqual([])
  }
  await walk(page, look)
  await page.keyboard.press('n')
  await rest(page)
  await cardOn(page, 'noor@newlock.example').click()
  await rest(page)
  await look('the card of Noor')
})

test('nothing goes through another thing while the address book comes and goes', async ({ page }) => {
  await openHome(page)
  await page.evaluate(() => { window.room.watchCollisions() })
  // The bell still shakes.
  await press(page, 'desk-call')
  await page.keyboard.press('Escape')
  await rest(page)
  // The book from the hand is still on its way to its place when the reader wants the address book.
  await lift(page, await pointOf(page, 'Dune'))
  await page.mouse.up()
  await press(page, 'address-book')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  await page.keyboard.press('ArrowRight')
  await rest(page)
  await page.keyboard.press('Escape')
  await rest(page)
  expect((await inRack(page)).isHome).toBe(true)
  const report = await page.evaluate(() => window.room.stopCollisions())
  expect(report?.samples).toBeGreaterThan(50)
  expect(report?.collisions).toEqual([])
})

test('the front desk waits until the address book is in its rack', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await page.evaluate(() => {
    window.room.watchCollisions()
    const early: boolean[] = []
    Object.assign(window, { early })
    const look = () => {
      if (window.desk.isMoving && !window.room.addressBook.isHome) early.push(true)
      requestAnimationFrame(look)
    }
    look()
  })
  await page.keyboard.press('Escape')
  await page.locator('[data-object="desk-call"]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.reader-card:not(.card-behind)')).toHaveCount(1)
  await rest(page)
  expect(await page.evaluate(() => (window as unknown as { early: boolean[] }).early)).toEqual([])
  const report = await page.evaluate(() => window.room.stopCollisions())
  expect(report?.collisions).toEqual([])
})

test('the open address book draws no frames', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await moveAway(page)
  await expectStill(page)
})
