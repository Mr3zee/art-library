import { expect, type Page } from '@playwright/test'
import type { DeskProbe } from '../src/world/deskHook.ts'
import { findPaleWords, readSheet, turnLampOff } from './contrast.ts'
import { openLetterOf } from './letters.ts'
import { announced, expectStill, lift, logDifference, MOST_DIFFERENT, objectOf, pointOf, press, rest, slip, test } from './room.ts'
import { goOn, stopRubberOver } from './rubber.ts'
import { doorAt, heading, isHome, openHome, openWithHeldAnswers, refused, releaseAnswer } from './visits.ts'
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
/** The leaf that turns shows copies of its cards. Only a card on a page has its ID. */
const cardOn = (page: Page, address: string) => book(page).locator('.book-card[data-card]:not([data-empty])').filter({ hasText: address })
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
  await press(page, 'friends')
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

const readCards = (page: Page) => book(page).locator('.book-side:not([inert]) .book-card:not([data-empty])').evaluateAll((cards) => cards.map((card) => ({
  address: card.querySelector('.book-address')?.textContent ?? '',
  name: card.querySelector('.book-name')?.textContent ?? null,
  state: card.querySelector('.book-state')?.textContent ?? null,
})))

test.describe('with the density of a usual screen', () => {
  test.use({ deviceScaleFactor: 2 })
  test('the address book stands in its rack, and its word is readable by day and at night', async ({ page }) => {
    await openHome(page)
    await moveAway(page)
    const { left, right, top, bottom } = await objectOf(page, 'friends')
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

test('the book without friends opens at the empty card, with the pocket beside it', async ({ page }) => {
  await openAt(page, 'friends=0')
  await openBook(page)
  await expect(emptyCard(page)).toBeFocused()
  await expect(pocket(page)).toBeVisible()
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
  await expect(page.locator('[data-object="friends"]')).toHaveCount(0)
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
  // Friends see nothing before the reader confirms the card.
  expect((await seen())?.titles).toEqual([])
  await book(page).getByRole('button', { name: 'It is right', exact: true }).click()
  await expect.poll(async () => (await seen())?.titles.length).toBeGreaterThan(0)
  for (const [label, key] of [['Your ratings', 'hasRatings'], ['Your dates, and where you saw a film', 'hasDates'], ['Your reviews', 'hasReviews'], ['Your wishlist', 'hasWishlist']] as const) {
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
  await book(page).getByRole('button', { name: 'It is right', exact: true }).click()
  await expect.poll(async () => (await titles()).length).toBeGreaterThan(0)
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

/** The list of a room on the page "Only for you". */
const listOf = (page: Page, wing: string) => book(page).locator(`.book-side:not([inert]) .book-list [data-wing="${wing}"]`)
const titlesForFriends = (page: Page, wing: string) => page.evaluate((name) => window.room.titlesForFriends(name), wing)
const turnPage = async (page: Page, key: string) => {
  await page.keyboard.press(key)
  await rest(page)
}
/** The page "Only for you" is behind the first pair of pages. */
async function turnToHidden(page: Page) {
  await turnPage(page, 'Home')
  await turnPage(page, 'ArrowRight')
}

test('the page "Only for you" has the hidden items of each room in the words of their kind, and a press shows each one again', async ({ page }) => {
  await openHome(page, 'hidden=1&wings=VIDEO,BOOKS,GAMES')
  await openBook(page)
  await confirm(page)
  await turnToHidden(page)
  // A small page has the rooms of the card first.
  if ((await listOf(page, 'GAMES').count()) === 0) await turnPage(page, 'ArrowRight')
  const list = book(page).locator('.book-list').filter({ hasText: 'Only for you' })
  await expect(list.getByRole('heading', { level: 3 })).toHaveText(['Books', 'Films', 'Games'])
  await expect(list).toContainText('Friends don’t see any of this.')
  await expect(listOf(page, 'BOOKS').locator('li i')).toHaveText(['Ursula K. Le Guin', 'Jorge Luis Borges'])
  await expect(listOf(page, 'VIDEO').locator('li i')).toHaveText([/^Tobiah Quillfeather, 1938$/, /^Series, 1990–2002$/])
  await expect(listOf(page, 'GAMES').locator('li i').first()).toHaveText('Bent Spoon Arithmetic, 1988')
  for (const wing of ['BOOKS', 'VIDEO', 'GAMES']) {
    for (const row of await listOf(page, wing).locator('li').all()) {
      const title = await row.locator('b').innerText()
      expect(await titlesForFriends(page, wing)).not.toContain(title)
      await row.getByRole('button', { name: `Show ${title} to friends again`, exact: true }).click()
      await expect.poll(() => titlesForFriends(page, wing), title).toContain(title)
      await row.getByRole('button', { name: `Hide ${title} from friends again`, exact: true }).click()
      await expect.poll(() => titlesForFriends(page, wing), title).not.toContain(title)
    }
  }
})

test('a refused press on a hidden film keeps it hidden, and the slip tries it again', async ({ page }) => {
  await openHome(page, 'hidden=1')
  await openBook(page)
  await confirm(page)
  await turnToHidden(page)
  const row = listOf(page, 'VIDEO').locator('li').first()
  const title = await row.locator('b').innerText()
  await page.evaluate(() => { window.room.failNextChange() })
  await row.getByRole('button').click()
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await expect(row).toHaveAttribute('data-struck', 'false')
  expect(await titlesForFriends(page, 'VIDEO')).not.toContain(title)
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(row).toHaveAttribute('data-struck', 'true')
  await expect(slip(page)).toHaveCount(0)
  expect(await titlesForFriends(page, 'VIDEO')).toContain(title)
})

/** The library of the room beside this one comes at rest. No room in the app shows the games, so their library comes only with the address book. */
const WITH_LATE_ROOM = 'wings=BOOKS,GAMES'
/** Lets all answers arrive. A call starts the next one at once, so without a held answer nothing is on its way. */
const releaseAll = async (page: Page) => {
  await releaseAnswer(page)
  await expect.poll(() => page.evaluate(() => (window as unknown as { releaseAnswer: () => number }).releaseAnswer())).toBe(0)
}

test('a room that is still coming has its place on the page, and its list comes with a leaf', async ({ page }) => {
  await openWithHeldAnswers(page, `hidden=1&${WITH_LATE_ROOM}`)
  await openBook(page)
  await turnToHidden(page)
  await expect(listOf(page, 'BOOKS').locator('li')).toHaveCount(2)
  await expect(listOf(page, 'GAMES')).toContainText('This list isn’t written yet.')
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    // Only the leaf has this side.
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof HTMLElement && node.dataset['side'] === 'front') seen.push('leaf')
    }).observe(document.body, { childList: true, subtree: true })
  })
  await releaseAll(page)
  await expect(listOf(page, 'GAMES').locator('li')).toHaveCount(2)
  await rest(page)
  expect(await page.evaluate(() => Reflect.get(window, 'seen') as string[])).toEqual(['leaf'])
  await expect(book(page)).not.toContainText('This list isn’t written yet.')
})

test('a list that comes late leaves the focus on the card that has it', async ({ page }) => {
  await openWithHeldAnswers(page, `hidden=1&${WITH_LATE_ROOM}`)
  await openBook(page)
  await page.keyboard.press('k')
  const kim = cardOn(page, 'kim@b.example')
  await expect(kim).toBeFocused()
  await expect(listOf(page, 'GAMES')).toContainText('This list isn’t written yet.')
  await releaseAll(page)
  await expect(listOf(page, 'GAMES').locator('li')).toHaveCount(2)
  await rest(page)
  await expect(kim).toBeFocused()
})

for (const key of ['ArrowRight', 'ArrowLeft'] as const) {
  test(`a room that came while the reader was at other pages is there after ${key}, and no page is lost`, async ({ page }) => {
    await openWithHeldAnswers(page, `hidden=300&${WITH_LATE_ROOM}`)
    await openBook(page)
    const read = () => book(page).locator('.book-side:not([inert])').allInnerTexts()
    const walkTo = async (direction: typeof key) => {
      const [games, cards] = [new Set<string>(), new Set<string>()]
      for (let count = 0; count < 60; count++) {
        const before = await read()
        for (const title of await listOf(page, 'GAMES').locator('li b').allInnerTexts()) games.add(title)
        for (const { address } of await readCards(page)) cards.add(address)
        await turnPage(page, direction)
        if (before.join() === (await read()).join()) return { games: [...games].sort(), cards: [...cards].sort() }
      }
      throw new Error('The book has no last page.')
    }
    await turnPage(page, key === 'ArrowRight' ? 'Home' : 'End')
    const before = await read()
    await releaseAll(page)
    await rest(page)
    // The pages in front of the reader stay as they are.
    expect(await read()).toEqual(before)
    const found = await walkTo(key)
    // Now all lists have their places, so each way shows the same.
    expect(found).toEqual(await walkTo(key === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight'))
    expect(found.games.length).toBeGreaterThan(20)
    expect(found.cards).toEqual(expect.arrayContaining(Object.keys(CARDS)))
  })
}

for (const query of ['friends=40', 'hidden=1&wings=VIDEO,BOOKS,GAMES']) {
  test(`fast presses turn one leaf each, on every page of the book with ${query}`, async ({ page }) => {
    test.slow()
    await openHome(page, query)
    await openBook(page)
    const read = async () => (await book(page).locator('.book-side:not([inert])').allInnerTexts()).join('\n')
    // One slow press after the other shows what each opening says.
    const openings = [await read()]
    for (let count = 0; count < 60; count++) {
      await turnPage(page, 'ArrowRight')
      const next = await read()
      if (next === openings.at(-1)) break
      openings.push(next)
    }
    expect(openings.length).toBeGreaterThan(2)
    await turnPage(page, 'Home')
    const last = openings.length - 1
    // The three fast presses begin at each opening, in both directions.
    for (const [key, step] of [['ArrowRight', 1], ['ArrowLeft', -1]] as const) {
      for (const start of openings.keys()) {
        await turnPage(page, step > 0 ? 'Home' : 'End')
        for (let count = 0; count < start; count++) await turnPage(page, key)
        // The last page alone doesn't show that a leaf turned, so each leaf on its way is counted by the words on its front.
        await page.evaluate(() => {
          const fronts: string[] = []
          Object.assign(window, { fronts })
          const look = () => {
            const words = document.querySelector('.address-book .book-side[data-side="front"]')?.textContent
            if (typeof words === 'string' && words !== fronts.at(-1)) fronts.push(words)
          }
          const observer = new MutationObserver(look)
          observer.observe(document.querySelector('.address-book') ?? document.body, { subtree: true, childList: true, characterData: true, attributes: true })
          Object.assign(window, { stopLooking: () => { observer.disconnect() } })
        })
        for (let count = 0; count < 3; count++) await page.keyboard.press(key)
        await rest(page)
        const reached = Math.min(last, start + 3)
        const leaves = await page.evaluate(() => {
          (Reflect.get(window, 'stopLooking') as () => void)()
          return (Reflect.get(window, 'fronts') as string[]).length
        })
        expect(leaves, `${key} from opening ${String(start)}`).toBe(reached - start)
        expect(await read()).toBe(openings[step > 0 ? reached : last - reached])
      }
    }
  })
}

test('a room that doesn\'t load says why on the page, and "Try again" brings its list', async ({ page }) => {
  await openHome(page, `hidden=1&${WITH_LATE_ROOM}`)
  await page.evaluate(() => { window.room.failRoom('GAMES', true) })
  await openBook(page)
  await turnToHidden(page)
  await expect(listOf(page, 'BOOKS').locator('li')).toHaveCount(2)
  await expect(listOf(page, 'GAMES')).toContainText('The library doesn\'t answer.')
  await expect(slip(page)).toHaveCount(0)
  await page.evaluate(() => { window.room.failRoom('GAMES', false) })
  await listOf(page, 'GAMES').getByRole('button', { name: 'Try again' }).click()
  await expect(listOf(page, 'GAMES').locator('li')).toHaveCount(2)
})

test('a room that is closed for friends keeps its list', async ({ page }) => {
  await openHome(page, 'hidden=1')
  await openBook(page)
  for (const room of [BOOKS_ROOM, FILMS_ROOM]) await box(page, room).click()
  await expect.poll(async () => (await stored(page)).openRooms).toEqual([])
  await turnToHidden(page)
  for (const wing of ['BOOKS', 'VIDEO']) await expect(listOf(page, wing).locator('li')).toHaveCount(2)
})

for (const [width, height] of [[1150, 650], [820, 460], [390, 844]] as const) {
  test(`the page "Only for you" has space for all its words in the test language, ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openHome(page, 'hidden=12&language=test&wings=BOOKS,VIDEO,GAMES')
    await page.locator('[data-object="friends"]').focus()
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.room.addressBook.isStill)
    await rest(page)
    const items = new Set<string>()
    await walk(page, async (name) => {
      const found = await book(page).locator('.book-side:not([inert]) .book-page[data-kind="hidden"]').evaluateAll((pages) => pages.map((each) => ({
        over: Math.max(each.scrollHeight - each.clientHeight, each.scrollWidth - each.clientWidth),
        cut: [...each.querySelectorAll<HTMLElement>('h2, h3, p, li > span, li button')].filter((word) => word.scrollHeight > word.clientHeight + 1 && word.clientHeight > 0).map((word) => word.textContent),
        // A letter such as "g" reaches below its line, and the browser doesn't count it.
        tight: [...each.querySelectorAll('li > span')].filter((words) => words.getBoundingClientRect().bottom - (words.lastElementChild?.getBoundingClientRect().bottom ?? 0) < 1.5).map((words) => words.textContent),
        items: [...each.querySelectorAll('li button')].map((word) => word.getAttribute('aria-label') ?? ''),
      })))
      for (const { over, cut, tight, items: names } of found) {
        expect.soft(over, name).toBeLessThanOrEqual(0)
        expect.soft([...cut, ...tight], name).toEqual([])
        for (const one of names) items.add(one)
      }
      expect.soft((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
    })
    expect(items.size).toBe(36)
  })
}

test('a hidden item whose title is one very long word has all its letters on the page', async ({ page }) => {
  await openHome(page, 'books=2000&hidden=300')
  await openBook(page)
  await turnToHidden(page)
  await turnPage(page, 'ArrowRight')
  const long = listOf(page, 'BOOKS').locator('li > span', { hasText: 'Donaudampfschifffahrt' }).first()
  await expect(long).toBeVisible()
  expect(await long.evaluate((words) => [words.scrollWidth - words.clientWidth, words.scrollHeight - words.clientHeight])).toEqual([0, 0])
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
  await press(page, 'friends')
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
      found[address] = `${outside}${inside}`.replaceAll(address, 'ADDRESS').replaceAll(address.replace(/@.*/, ''), 'NAME').replaceAll(address.replace(/^[^@]*/, ''), 'DOMAIN').replace(/data-card="[^"]*"/, '').replace(/top: [\d.]+px/, '')
    }
  })
  expect(Object.keys(found)).toHaveLength(3)
  expect(new Set(Object.values(found)).size).toBe(1)
})

test('the keyboard opens the address book, takes a card, and comes back to the rack', async ({ page, browserName }) => {
  await openHome(page)
  await page.locator('[data-object="friends"]').focus()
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
  expect(await focused(page)).toBe('friends')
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
  await press(page, 'friends')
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

test('the words of a turning page are the ones of the page at rest, in each frame', async ({ page }) => {
  await openHome(page)
  await press(page, 'friends')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  const seen = await page.evaluate(async () => {
    /** Without the letters at the edge: most of them stay with the other leaves. */
    const wordsOf = (element: Element | null | undefined) => {
      const copy = element?.cloneNode(true) as Element | undefined
      for (const tab of copy?.querySelectorAll('.book-tab') ?? []) tab.remove()
      return (copy?.textContent ?? '').replace(/\s+/g, ' ')
    }
    const shown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((each) => getComputedStyle(each).visibility === 'visible')
    const strips = () => shown('.book-strip')
    const pages = () => shown('.address-book .book-side').filter((each) => !each.closest('.book-strip'))
    const before = pages().map(wordsOf)
    const frames: { gaps: number[]; words: string[]; pages: string[] }[] = []
    const word = [...document.querySelectorAll<HTMLElement>('.address-book .book-side:not([inert]) button')].find((each) => each.textContent === 'Turn the page')
    word?.click()
    // It looks after the engine, so it sees what the browser paints.
    await new Promise<void>((resolve) => {
      let after = 0
      const look = () => {
        const now = strips()
        const matrix = (strip: HTMLElement) => new DOMMatrix(getComputedStyle(strip).transform)
        const at = (strip: HTMLElement, x: number, y: number) => {
          const point = matrix(strip).transformPoint(new DOMPoint(x, y))
          return { x: point.x / point.w, y: point.y / point.w }
        }
        // Two strips meet at the same place of the window.
        const ends = now.map((strip) => ({ strip, sides: (/inset\((.*)\)/.exec(strip.style.clipPath)?.[1] ?? '').split(' ').map(parseFloat) }))
        const gaps = ends.slice(1).flatMap(({ strip, sides }, index) => {
          const last = ends[index]
          const [left, width, height] = [sides[3] ?? 0, strip.offsetWidth, strip.offsetHeight]
          if (!last || Math.abs(width - (last.sides[1] ?? 0) - left) > 0.02) return []
          return [0, height].map((y) => Math.hypot(at(strip, left, y).x - at(last.strip, left, y).x, at(strip, left, y).y - at(last.strip, left, y).y))
        })
        frames.push({ gaps, words: [...new Set(now.map(wordsOf))], pages: pages().map(wordsOf) })
        if (frames.length > 3 && now.length === 0) after++
        if (after > 12) resolve()
        else requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    return { before, frames, after: pages().map(wordsOf) }
  })
  const turning = seen.frames.filter(({ words }) => words.length > 0)
  expect(turning.length).toBeGreaterThan(3)
  const [front, back] = [seen.before.at(-1), seen.after[0]]
  for (const { words, gaps } of turning) {
    for (const each of words) expect([front, back]).toContain(each)
    for (const gap of gaps) expect(gap).toBeLessThan(0.5)
  }
  expect(turning.some(({ gaps }) => gaps.length > 0)).toBe(true)
  // When the leaf lies, the page has its own words in the same frame, and not the ones of the page below.
  const last = seen.frames.findLastIndex(({ words }) => words.length > 0)
  for (const { pages } of seen.frames.slice(last + 1)) expect(pages).toEqual(seen.after)
})

test('no mark of a hidden page shows while the address book comes, while a leaf turns, and on the way back', async ({ page }) => {
  await openHome(page)
  const seen = () => page.evaluate(() => Reflect.get(window, 'seen') as { hiddenPages: number; inTheAir: string[] })
  await page.evaluate(() => {
    const seen = { hiddenPages: 0, inTheAir: [] as string[] }
    Object.assign(window, { seen })
    const look = () => {
      for (const side of document.querySelectorAll('.book-side, .book-strip, .book-measure')) {
        if (getComputedStyle(side).visibility !== 'hidden') continue
        seen.hiddenPages++
        for (const part of side.querySelectorAll('*')) if (getComputedStyle(part).visibility === 'visible') seen.inTheAir.push(`${side.className}: ${part.parentElement?.closest('[data-box]')?.getAttribute('data-box') ?? ''} ${part.tagName}`)
      }
      requestAnimationFrame(look)
    }
    look()
  })
  await openBook(page)
  await page.keyboard.press('ArrowRight')
  await rest(page)
  await page.keyboard.press('ArrowLeft')
  await rest(page)
  // The pages with the ticks are in front of the reader now, and there the ticks are visible.
  expect(await page.locator('.book-side:not([inert]) .ink-square [data-written="true"] path').evaluateAll((ticks) => ticks.length > 0 && ticks.every((tick) => getComputedStyle(tick).visibility === 'visible'))).toBe(true)
  await page.keyboard.press('Escape')
  await rest(page)
  const { hiddenPages, inTheAir } = await seen()
  expect(hiddenPages).toBeGreaterThan(20)
  expect([...new Set(inTheAir)]).toEqual([])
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

const emptyCard = (page: Page) => book(page).locator('.book-side:not([inert]) [data-card="empty"]')
const pocket = (page: Page) => book(page).locator('.book-side:not([inert]) .pocket')
const line = (page: Page) => taken(page).getByRole('textbox')
const requests = (page: Page) => page.evaluate(() => window.room.requestsOnServer)
const openLinks = (page: Page) => page.evaluate(() => window.room.openInvitesOnServer)

/** Goes to the page with the empty card. The book of the demo opens at the card "What friends see". */
async function toEmptyCard(page: Page) {
  for (let count = 0; count < 4 && (await emptyCard(page).count()) === 0; count++) {
    await page.keyboard.press('ArrowRight')
    await rest(page)
  }
}

/** Writes an address on the empty card, and turns the card over. */
async function write(page: Page, address: string) {
  await toEmptyCard(page)
  await emptyCard(page).click()
  await rest(page)
  await line(page).fill(address)
  await word(page, 'Turn the card over').click()
  await rest(page)
}

/** Sends the card. @returns the time of the page until the pencil card is in its slits, and until the leaf lies */
async function sendCard(page: Page, address: string) {
  await page.evaluate((address) => {
    const times: { card?: number; still?: number } = {}
    Object.assign(window, { times })
    const button = [...document.querySelectorAll<HTMLElement>('.friend-card button')].find((each) => each.textContent === 'Send the card')
    button?.addEventListener('click', () => {
      const start = performance.now()
      const look = () => {
        const card = [...document.querySelectorAll('.book-card:not([data-empty])')].find((each) => each.textContent.startsWith(address))
        if (card && times.card === undefined) times.card = performance.now() - start
        if (card && window.room.addressBook.isStill && !card.closest('[inert]')) times.still = performance.now() - start
        else requestAnimationFrame(look)
      }
      look()
    }, { once: true })
  }, address)
  await word(page, 'Send the card').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { times: { still?: number } }).times.still ?? 0)).toBeGreaterThan(0)
  await rest(page)
  return page.evaluate(() => (window as unknown as { times: { card: number; still: number } }).times)
}

async function rubOut(page: Page, address: string) {
  await cardOn(page, address).click()
  await rest(page)
  await word(page, 'Rub it out').click()
  await rest(page)
  await word(page, 'Rub it all out').click()
  await rest(page)
  await expect(taken(page)).toHaveCount(0)
}

test('a card with an address becomes a pencil card with its two days', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await write(page, ' ben ')
  await expect(taken(page).locator('.friend-address')).toHaveText('ben@a.example')
  await word(page, 'Write it again').click()
  await rest(page)
  await expect(line(page)).toBeFocused()
  await line(page).fill('ben@b.example')
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(taken(page).locator('.friend-address')).toHaveText('ben@b.example')
  await expect(taken(page).getByRole('switch')).toHaveCount(5)
  expect(await requests(page)).not.toContain('ben@b.example')
  await sendCard(page, 'ben@b.example')
  expect(await requests(page)).toContain('ben@b.example')
  await expect(cardOn(page, 'ben@b.example')).toHaveCount(1)
  await expect(cardOn(page, 'ben@b.example').locator('.book-state')).toHaveText(/^Sent on \S+ \d+, goes away on \S+ \d+$/)
  await expect(cardOn(page, 'ben@b.example')).toBeFocused()
  await expect(announced(page)).toHaveText('The card to ben@b.example is sent.')
  // The pile has the next empty card, and the cards are in their order.
  await expect(emptyCard(page)).toContainText('Empty card')
  const names = (await readCards(page)).map(({ name, address }) => name ?? address)
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })))
})

test('no card jumps to another place when a new card comes: only a leaf shows the new places', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await write(page, 'ben@b.example')
  await page.evaluate(() => {
    const jumps: string[] = []
    Object.assign(window, { jumps })
    // What the reader sees at the left and at the right hand. At the start of a turn, the front of the leaf covers the new page at the right. At its end, the
    // back of the leaf covers the old page at the left.
    let [left, right] = ['', '']
    let wasTurning = false
    const placesOf = (side: string) => [...document.querySelectorAll<HTMLElement>(`.book-side[data-side="${side}"] .book-card:not([data-empty])`)].map((card) => `${card.dataset['card'] ?? ''} ${card.style.top}`).join()
    const compare = (when: string, before: string, now: string) => { if (before !== now) jumps.push(`${when}: ${before} | ${now}`) }
    const look = () => {
      const isTurning = document.querySelector('.book-side[data-side="front"], .book-side[data-side="back"]') !== null
      if (isTurning && !wasTurning) {
        compare('start, left', left, placesOf('left'))
        compare('start, right', right, placesOf('front'))
      }
      if (!isTurning && wasTurning) {
        compare('end, left', left, placesOf('left'))
        compare('end, right', right, placesOf('right'))
      }
      if (!isTurning && !wasTurning && left !== '') {
        compare('still, left', left, placesOf('left'))
        compare('still, right', right, placesOf('right'))
      }
      ;[left, right] = isTurning ? [placesOf('back'), placesOf('right')] : [placesOf('left'), placesOf('right')]
      wasTurning = isTurning
      requestAnimationFrame(look)
    }
    look()
    const turns = { count: 0 }
    Object.assign(window, { turns })
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof HTMLElement && node.dataset['side'] === 'front') turns.count++
    }).observe(document.querySelector('.address-book') as Element, { childList: true })
  })
  await sendCard(page, 'ben@b.example')
  expect(await page.evaluate(() => (window as unknown as { jumps: string[] }).jumps)).toEqual([])
  expect(await page.evaluate(() => (window as unknown as { turns: { count: number } }).turns.count)).toBe(1)
})

test.describe('with the same time for each frame', () => {
  test.use({ clock: 'counted' })
  test('the sender sees no difference between a reader who is there, one who blocks, one who declines, nobody, and a silent library', async ({ page }) => {
    test.slow()
    const seen: { address: string; words: string; time: { card: number; still: number } }[] = []
    for (const address of ['ben@b.example', 'olga@a.example', 'rosa@a.example', 'missing@b.example', 'who@offline.example']) {
      await openHome(page)
      await openBook(page)
      await toEmptyCard(page)
      // The demo has a request to Olga already.
      await rubOut(page, 'olga@a.example')
      await page.keyboard.press('Escape')
      await rest(page)
      await openBook(page)
      await write(page, address)
      const time = await sendCard(page, address)
      const said = await announced(page).innerText()
      if (address === 'rosa@a.example') {
        await page.evaluate(() => { window.room.declineRequest('rosa@a.example') })
        await page.keyboard.press('Escape')
        await rest(page)
        await openBook(page)
        await page.keyboard.press('r')
        await rest(page)
      }
      const outside = await cardOn(page, address).evaluate((element) => element.outerHTML)
      await cardOn(page, address).click()
      await rest(page)
      const inside = await page.locator('.friend-card-text').evaluate((element) => element.outerHTML)
      const words = `${said}|${outside}|${inside}`.replace(/data-card="[^"]*"/, '').replace(/top: [\d.]+px/, '').replaceAll(address, 'ADDRESS').replaceAll(address.replace(/@.*/, ''), 'NAME').replaceAll(address.replace(/^[^@]*/, ''), 'DOMAIN')
      seen.push({ address, words, time })
    }
    for (const { address, words } of seen) expect(words, address).toBe(seen[0]?.words)
    for (const part of ['card', 'still'] as const) {
      const times = seen.map(({ time }) => time[part])
      expect(Math.min(...times), part).toBeGreaterThanOrEqual(1000)
      expect(Math.max(...times) - Math.min(...times), `${part}: ${times.join(', ')}`).toBeLessThan(250)
    }
  })
})

test('a wrong address gets a note on the card, and nothing goes out', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await write(page, 'kim@')
  await expect(taken(page).locator('.friend-note')).toHaveAttribute('data-problem', 'true')
  await expect(line(page)).toBeFocused()
  await expect(word(page, 'Send the card')).toHaveCount(0)
  await line(page).fill('reader')
  await page.keyboard.press('Enter')
  await expect(taken(page).locator('.friend-note')).toHaveText('This is your own address.')
  await line(page).fill('https://b.example/invite#to=kim@b.example')
  await page.keyboard.press('Enter')
  await expect(taken(page).locator('.friend-note')).toContainText('invite link')
  expect(await requests(page)).toHaveLength(5)
})

test('a card that the own library refuses comes back with the reason', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await write(page, 'rude@b.example')
  await word(page, 'Send the card').click()
  await expect(taken(page).locator('.friend-note[data-problem]')).toHaveText('You block this address. Remove the block first.')
  await rest(page)
  await expect(taken(page).locator('.friend-address')).toHaveText('rude@b.example')
  expect(await requests(page)).not.toContain('rude@b.example')
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(emptyCard(page)).toBeFocused()
  await expect(book(page)).not.toContainText('rude@b.example')
})

test('only the second press of the rubber takes a sent request back', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await take(page, 'ada', 'ada@b.example')
  await word(page, 'Rub it out').click()
  await rest(page)
  await expect(taken(page).getByRole('alert')).toContainText('You take your request back.')
  expect(await requests(page)).toContain('ada@b.example')
  // Anything else leaves the card as it was.
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(cardOn(page, 'ada@b.example')).toBeFocused()
  expect(await requests(page)).toContain('ada@b.example')
  await rubOut(page, 'ada@b.example')
  expect(await requests(page)).not.toContain('ada@b.example')
  await expect(cardOn(page, 'ada@b.example')).toHaveCount(0)
  await expect(emptyCard(page)).toBeFocused()
})

test.describe('with a clock that the test holds', () => {
  test.use({ clock: 'counted' })
  test('the words "Rub it all out" take a press while the rubber lies over them', async ({ page }) => {
    await openHome(page)
    await openBook(page)
    await take(page, 'ada', 'ada@b.example')
    const { x, y } = await stopRubberOver(page, taken(page).locator('.friend-ways .paper-word').first(), () => word(page, 'Rub it out').click())
    await expect(word(page, 'Rub it all out')).toHaveCount(1)
    await page.mouse.click(x, y)
    await goOn(page)
    await rest(page)
    expect(await requests(page)).not.toContain('ada@b.example')
  })
})

test('a card that is back before the rubber is away leaves no hole in the words of its page', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await take(page, 'ada', 'ada@b.example')
  await word(page, 'Rub it out').click()
  await rest(page)
  await page.evaluate(() => {
    const { rubber, objects: { addressBook } } = window.room.engine
    if (!addressBook) throw new Error('This room has no address book.')
    // The rubber stays, as on a slow computer, and it moves once more in the frame in which the card comes back.
    rubber.withdraw = () => undefined
    const setCovered = addressBook.setCovered.bind(addressBook)
    addressBook.setCovered = (outlines) => {
      setCovered(outlines)
      if (outlines.length === 0) queueMicrotask(() => { rubber.place() })
    }
  })
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(taken(page)).toHaveCount(0)
  await cardOn(page, 'ada@b.example').click()
  await expect(taken(page)).toHaveAttribute('data-still', 'true')
})

/** The clipboard of the page. The test reads the link there, because no part of the page has it. */
const watchClipboard = (page: Page) => page.addInitScript(() => {
  const copied: string[] = []
  Object.assign(window, { copied })
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text: string) => { copied.push(text); return Promise.resolve() } } })
})

async function toPocket(page: Page) {
  await page.keyboard.press('Home')
  await rest(page)
}

async function writeLink(page: Page) {
  await pocket(page).getByRole('button', { name: 'Take a calling card' }).click()
  await rest(page)
  await word(page, 'Write a link').click()
  await expect(word(page, 'Copy the link')).toHaveCount(1)
  await rest(page)
}

test('a calling card gives its link one time, and two pulls stop the link', async ({ page }) => {
  await watchClipboard(page)
  await openHome(page)
  await openBook(page)
  await toPocket(page)
  const before = await openLinks(page)
  // A blank card creates nothing.
  await pocket(page).getByRole('button', { name: 'Take a calling card' }).click()
  await rest(page)
  await word(page, 'Put back').click()
  await rest(page)
  expect(await openLinks(page)).toBe(before)
  await writeLink(page)
  expect(await openLinks(page)).toBe(before + 1)
  await expect(taken(page)).toContainText(/Works one time, until \S+ \d+/)
  await word(page, 'Copy the link').click()
  await expect(taken(page).locator('.friend-print')).toHaveText('Copied')
  const link = await page.evaluate(() => (window as unknown as { copied: string[] }).copied[0] ?? '')
  expect(link).toMatch(/^https:\/\/a\.example\/invite#to=reader@a\.example&key=[a-z2-7]{26}&code=[a-z2-7]{26}$/)
  const code = link.slice(-26)
  expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain(code)
  await expect(taken(page).locator('.friend-link')).toHaveText(`a.example/…${code.slice(-4)}`)
  await word(page, 'Put away').click()
  await rest(page)
  const stub = book(page).getByRole('button', { name: `Calling card with the end ${code.slice(-4)}` })
  await stub.click()
  await rest(page)
  await word(page, 'Tear it up').click()
  await rest(page)
  await expect(taken(page).getByRole('alert')).toContainText('The link stops working at once')
  expect(await openLinks(page)).toBe(before + 1)
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(stub).toBeFocused()
  await stub.click()
  await rest(page)
  await word(page, 'Tear it up').click()
  await rest(page)
  await word(page, 'Tear the card').click()
  await expect.poll(() => openLinks(page)).toBe(before)
  await rest(page)
  await expect(stub).toHaveCount(0)
  await expect(pocket(page).getByRole('button', { name: 'Take a calling card' })).toBeFocused()
  // A used card has no word to tear it.
  await book(page).getByRole('button', { name: 'Somebody used it' }).click()
  await rest(page)
  await expect(word(page, 'Tear it up')).toHaveCount(0)
})

test('without a clipboard, the card shows the complete link, and it is marked', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined }) })
  await openHome(page)
  await openBook(page)
  await toPocket(page)
  await writeLink(page)
  await word(page, 'Copy the link').click()
  const field = taken(page).getByRole('textbox', { name: 'The complete link' })
  await expect(field).toBeFocused()
  const marked = await field.evaluate((element: HTMLTextAreaElement) => element.value.slice(element.selectionStart, element.selectionEnd))
  expect(marked).toMatch(/^https:\/\/a\.example\/invite#to=.+&code=[a-z2-7]{26}$/)
  await page.keyboard.press('Escape')
  await rest(page)
  expect(await page.evaluate(() => [...document.querySelectorAll('textarea')].length)).toBe(0)
})

test('with 20 open links, the pocket has no blank card and says why', async ({ page }) => {
  test.slow()
  await openHome(page)
  await openBook(page)
  await toPocket(page)
  for (let count = await openLinks(page); count < 20; count++) {
    await writeLink(page)
    await page.keyboard.press('Escape')
    await rest(page)
  }
  await expect(pocket(page)).toContainText('20 of your links still work')
  await expect(pocket(page).getByRole('button')).toHaveCount(0)
  // The first card of the list and the last one can be reached, and tearing one brings the blank cards back.
  const last = book(page).locator('.stub').last()
  await last.focus()
  await expect(last).toBeInViewport()
  await book(page).locator('.stub').first().click()
  await rest(page)
  await word(page, 'Tear it up').click()
  await rest(page)
  await word(page, 'Tear the card').click()
  await rest(page)
  await expect(pocket(page).getByRole('button', { name: 'Take a calling card' })).toHaveCount(1)
})

test('without contact to other libraries, the empty card takes only a reader of this library and says it before', async ({ page }) => {
  await openHome(page, 'contact=off')
  await openBook(page)
  await toEmptyCard(page)
  await expect(emptyCard(page)).toContainText('a reader of this library')
  await emptyCard(page).click()
  await rest(page)
  await expect(taken(page).locator('.friend-note')).toContainText('This library has no contact with other libraries.')
  await line(page).fill('ben@b.example')
  await page.keyboard.press('Enter')
  await expect(taken(page).locator('.friend-note')).toHaveAttribute('data-problem', 'true')
  await expect(word(page, 'Send the card')).toHaveCount(0)
  await line(page).fill('rosa')
  await page.keyboard.press('Enter')
  await rest(page)
  await sendCard(page, 'rosa@a.example')
  expect(await requests(page)).toContain('rosa@a.example')
  await toPocket(page)
  await expect(pocket(page)).toContainText('one reader of this library')
})

test('the keyboard sends a card, rubs it out, and steps back one thing at a time', async ({ page }) => {
  await openAt(page, 'friends=1&each=0')
  await page.locator('[data-object="friends"]').focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  await toEmptyCard(page)
  await emptyCard(page).focus()
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(line(page)).toBeFocused()
  // The letters are text now, and no jump to a name.
  await page.keyboard.type('zed@b.example')
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(word(page, 'Send the card')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(cardOn(page, 'zed@b.example')).toBeFocused()
  await rest(page)
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(word(page, 'Rub it out')).toBeFocused()
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(word(page, 'Rub it all out')).toBeFocused()
  await page.keyboard.press('Enter')
  await rest(page)
  expect(await requests(page)).toEqual([])
  await expect(emptyCard(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(emptyCard(page)).toBeFocused()
  await rest(page)
  await expect(book(page)).toHaveCount(1)
  await page.keyboard.press('Escape')
  expect(await focused(page)).toBe('friends')
  await rest(page)
  await expect(book(page)).toHaveCount(0)
})

for (const light of ['day', 'night'] as const) {
  test(`all words of the empty card and of the calling cards are readable by ${light}`, async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined }) })
    await openHome(page)
    if (light === 'night') await turnLampOff(page)
    await openBook(page)
    const look = async (name: string) => {
      expect.soft((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
      expect.soft(await findPaleWords(page, name)).toEqual([])
    }
    await toPocket(page)
    await look('the pocket')
    await writeLink(page)
    await word(page, 'Copy the link').click()
    await look('the calling card')
    await page.keyboard.press('Escape')
    await rest(page)
    await toEmptyCard(page)
    await emptyCard(page).click()
    await rest(page)
    await look('the empty card')
    await line(page).fill('ben@b.example')
    await page.keyboard.press('Enter')
    await rest(page)
    await look('the back of the card')
    await sendCard(page, 'ben@b.example')
    await cardOn(page, 'ben@b.example').click()
    await rest(page)
    await look('the pencil card')
    await word(page, 'Rub it out').click()
    await rest(page)
    // The rubber took a part of the ink of the name.
    expect.soft((await findPaleWords(page, 'the first press')).filter((problem) => !problem.includes('"ben"'))).toEqual([])
  })
}

for (const [width, height] of [[1150, 650], [820, 600], [390, 844]] as const) {
  test(`in the test language, no word of the new cards leaves its paper, ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined }) })
    await openHome(page, 'language=test')
    // On a phone, the rack is in the second bay, so the keyboard goes there.
    await page.locator('[data-object="friends"]').focus()
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.room.addressBook.isStill)
    await rest(page)
    const look = async (name: string) => {
      const crowded = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.book-side:not([inert]) :is(p, h2, span, button:not(.book-card)), .friend-card:not([inert]) :is(p, button, span, input)')].flatMap((element) => {
        const paper = element.closest<HTMLElement>('.pocket, .friend-card, .book-side')
        if (!paper || element.classList.contains('book-tab')) return []
        // A long list scrolls. Nothing else is cut.
        const box = element.closest<HTMLElement>('.friend-says, .stubs')
        // The words can be wider than their element.
        const words = document.createRange()
        words.selectNodeContents(element)
        const [own, edge] = [words.getBoundingClientRect(), paper.getBoundingClientRect()]
        if (own.width === 0) return []
        const isCut = box !== null && box.scrollHeight > box.clientHeight + 2 && !box.classList.contains('stubs')
        return own.left < edge.left - 1 || own.right > edge.right + 1 || own.bottom > edge.bottom + 1 || isCut ? [element.textContent || element.tagName] : []
      }))
      expect.soft(crowded, name).toEqual([])
    }
    const press = async (selector: string) => {
      await page.locator(selector).first().click()
      await rest(page)
    }
    await toPocket(page)
    await look('the pocket')
    await press('.pocket [data-card="calling"]')
    await look('the blank calling card')
    await press('.friend-card .paper-word')
    await expect(taken(page).locator('.friend-link')).toHaveCount(1)
    await rest(page)
    await press('.friend-card .paper-word')
    await look('the calling card with its link')
    await page.keyboard.press('Escape')
    await rest(page)
    await press('.book-side:not([inert]) .stub')
    await press('.friend-card .paper-word')
    await look('the first pull')
    await page.keyboard.press('Escape')
    await rest(page)
    await toEmptyCard(page)
    await emptyCard(page).click()
    await rest(page)
    await look('the empty card')
    await line(page).fill('ben@b.example')
    await page.keyboard.press('Enter')
    await rest(page)
    await look('the back of the card')
    await page.keyboard.press('Escape')
    await rest(page)
    await cardOn(page, 'ada@b.example').click()
    await rest(page)
    await press('.friend-card .paper-word')
    await look('the pencil card')
  })
}

test('nothing goes through another thing while a card is written, sent, and rubbed out', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await page.evaluate(() => { window.room.watchCollisions() })
  await write(page, 'ben@b.example')
  await sendCard(page, 'ben@b.example')
  await rubOut(page, 'ben@b.example')
  await toPocket(page)
  await writeLink(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await book(page).locator('.stub').first().click()
  await rest(page)
  await word(page, 'Tear it up').click()
  await rest(page)
  await word(page, 'Tear the card').click()
  await rest(page)
  const report = await page.evaluate(() => window.room.stopCollisions())
  expect(report?.samples).toBeGreaterThan(50)
  expect(report?.collisions).toEqual([])
})

test('the open pocket and a card in the hand draw no frames', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await toPocket(page)
  await moveAway(page)
  await expectStill(page)
  await writeLink(page)
  await moveAway(page)
  await expectStill(page)
})

test('no address and no link stays after the end of the session', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await toEmptyCard(page)
  await emptyCard(page).click()
  await rest(page)
  await line(page).fill('secret@b.example')
  await page.keyboard.press('Enter')
  await rest(page)
  await page.evaluate(() => {
    window.desk.endSession()
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(book(page)).toHaveCount(0)
  await rest(page)
  expect(await page.evaluate(() => /secret|@(?!keyframes)[a-z]+\.example/.exec(document.body.innerHTML)?.[0] ?? null)).toBeNull()
  expect((await inRack(page)).isHome).toBe(true)
})

/** The script of the open book: in a build, and in a dev server. */
const isBookScript = (url: URL) => /\/BookPages(-[\w-]+\.js|\.tsx)$/.test(url.pathname)
const hasBookScript = (page: Page) => page.evaluate(() => performance.getEntriesByType('resource').some(({ name }) => /\/BookPages(-[\w-]+\.js|\.tsx)/.test(name)))

/** Holds the script of the open book. @returns lets it go */
async function holdBookScript(page: Page) {
  let release: () => void = () => undefined
  const isReleased = new Promise<void>((resolve) => { release = resolve })
  await page.addInitScript(() => { window.holdsLateScript = true })
  await page.route(isBookScript, async (route) => {
    await isReleased
    await route.continue()
  })
  return () => { release() }
}

/** Presses the book and waits until it is in front of the reader, without its pages. */
async function bringShutBook(page: Page) {
  await press(page, 'friends')
  await page.waitForFunction(() => window.room.addressBook.way === 1)
  await rest(page)
}

test('the script of the open book loads by itself after the shutter is gone, so a press doesn\'t wait for the network', async ({ page }) => {
  const early: string[] = []
  await page.route(isBookScript, async (route) => {
    if (await page.evaluate(() => document.getElementById('first') !== null)) early.push(route.request().url())
    await route.continue()
  })
  await openHome(page)
  await expect.poll(() => hasBookScript(page)).toBe(true)
  expect(early).toEqual([])
  // From here on, there is no network.
  await page.waitForLoadState('networkidle')
  await page.route('**/*', (route) => route.abort())
  await openBook(page)
  await expect(book(page).getByRole('heading', { name: 'What friends see' })).toHaveCount(1)
})

test.describe('with the same time for each frame', () => {
  test.use({ clock: 'counted' })
  test('a press before the script is there brings the shut book, and it opens when the script comes', async ({ page }) => {
    const release = await holdBookScript(page)
    await openHome(page)
    await page.evaluate(() => {
      const seen: { way: number; openness: number }[] = []
      Object.assign(window, { seen })
      const look = () => {
        const { way, openness } = window.room.addressBook
        seen.push({ way, openness })
        requestAnimationFrame(look)
      }
      look()
    })
    await bringShutBook(page)
    expect(await inRack(page)).toMatchObject({ way: 1, openness: 0, isStill: false })
    await expect(book(page)).toHaveCount(0)
    await moveAway(page)
    // The book waits without a frame.
    await expectStill(page)
    release()
    await page.waitForFunction(() => window.room.addressBook.isStill)
    await rest(page)
    await expect(book(page)).toHaveCount(1)
    expect(await page.evaluate(() => document.activeElement?.closest('.address-book') !== null)).toBe(true)
    const seen = await page.evaluate(() => (window as unknown as { seen: { way: number; openness: number }[] }).seen)
    // Each part of the motion has its frames, and nothing jumps or goes back.
    for (const part of ['way', 'openness'] as const) {
      const values = seen.map((each) => each[part])
      const steps = values.slice(1).map((value, index) => value - (values[index] ?? 0))
      expect(Math.min(...steps), part).toBeGreaterThanOrEqual(0)
      expect(Math.max(...steps), part).toBeLessThan(0.25)
      expect(values.filter((value) => value > 0 && value < 1).length, part).toBeGreaterThan(8)
    }
    await page.keyboard.press('Escape')
    await rest(page)
    expect((await inRack(page)).isHome).toBe(true)
  })
})

test('the pages come only after the book is in front of the reader, also when the script comes on its way', async ({ page }) => {
  const release = await holdBookScript(page)
  await openHome(page)
  await page.evaluate(() => {
    Object.assign(window, { wayAtPages: null })
    new MutationObserver((_, observer) => {
      if (!document.querySelector('.address-book')) return
      Object.assign(window, { wayAtPages: window.room.addressBook.way })
      observer.disconnect()
    }).observe(document.body, { childList: true, subtree: true })
  })
  await press(page, 'friends')
  await page.waitForFunction(() => window.room.addressBook.way > 0)
  release()
  await page.waitForFunction(() => window.room.addressBook.isStill)
  expect(await page.evaluate(() => (window as unknown as { wayAtPages: number | null }).wayAtPages)).toBe(1)
})

test('Escape puts the shut book back while its script is on its way', async ({ page }) => {
  const release = await holdBookScript(page)
  await openHome(page)
  await bringShutBook(page)
  await page.keyboard.press('Escape')
  expect(await focused(page)).toBe('friends')
  await rest(page)
  expect((await inRack(page)).isHome).toBe(true)
  release()
  await openBook(page)
  await expect(book(page)).toHaveCount(1)
})

test('when the script doesn\'t load, the book goes back and a slip gives the reason', async ({ page }) => {
  let isOffline = true
  await page.route(isBookScript, (route) => (isOffline ? route.abort() : route.continue()))
  await openHome(page)
  await press(page, 'friends')
  const slip = page.locator('.clasp-slip')
  await expect(slip).toContainText('The address book doesn’t open at the moment.')
  await rest(page)
  expect((await inRack(page)).isHome).toBe(true)
  isOffline = false
  await slip.getByRole('button', { name: 'Try again' }).click()
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  await expect(slip).toHaveCount(0)
  await expect(book(page).getByRole('heading', { name: 'What friends see' })).toHaveCount(1)
})

const box = (page: Page, name: string) => book(page).getByRole('switch', { name, exact: true })
const BOOKS_ROOM = 'Books: friends see this room'
const FILMS_ROOM = 'Films: friends see this room'
const PROGRESS = 'Your progress: episodes seen'
const stored = (page: Page) => page.evaluate(() => window.room.readSharing())
const question = (page: Page) => book(page).locator('.sharing-question')
const confirm = async (page: Page) => {
  await book(page).getByRole('button', { name: 'It is right', exact: true }).click()
  await expect(question(page)).toHaveCount(0)
}
/** The boxes on a paper, in their order, with their state. */
const readBoxes = (page: Page, paper: string) => page.locator(`${paper} [role="switch"]:not([data-box="BOOKS"], [data-box="VIDEO"], [data-box="GAMES"])`).evaluateAll((boxes) => boxes.map((each) => `${each.textContent} ${String(each.ariaChecked)}`))

test('a reader with only books has four boxes and one room, and no word about another kind', async ({ page }) => {
  await openHome(page, 'wings=BOOKS')
  await openBook(page)
  await confirm(page)
  const card = book(page).locator('.sharing')
  await expect(card.getByRole('switch')).toHaveText(['Your ratings', 'The dates of your reads', 'Your reviews', 'Your wishlist', BOOKS_ROOM])
  await expect(card.locator('p').first()).toHaveText('The same for all friends. They always see the names of your shelves, and never your private notes. They can copy the text and the cover of a book. What they saw already can’t be taken back.')
  await expect(card).toContainText('Your room')
  await expect(card).not.toContainText(/film|progress|rooms/i)
})

test('the fifth box sets its switch on the server, and each line closes and opens its room', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  const titles = async () => (await page.evaluate(() => window.room.seenByFriends))?.titles.length ?? 0
  // Closing and opening a room isn't the confirmation.
  await box(page, FILMS_ROOM).click()
  await expect.poll(() => stored(page)).toEqual({ isConfirmed: false, hasProgress: true, openRooms: ['BOOKS'] })
  await expect(question(page)).toBeVisible()
  await confirm(page)
  await box(page, PROGRESS).click()
  await expect.poll(() => stored(page)).toEqual({ isConfirmed: true, hasProgress: false, openRooms: ['BOOKS'] })
  expect(await titles()).toBeGreaterThan(0)
  await box(page, BOOKS_ROOM).click()
  await expect.poll(() => stored(page)).toEqual({ isConfirmed: true, hasProgress: false, openRooms: [] })
  expect(await titles()).toBe(0)
  await box(page, FILMS_ROOM).click()
  await box(page, BOOKS_ROOM).click()
  await box(page, PROGRESS).click()
  await expect.poll(() => stored(page)).toEqual({ isConfirmed: true, hasProgress: true, openRooms: ['BOOKS', 'VIDEO'] })
  expect(await titles()).toBeGreaterThan(0)
})

test('friends of a reader who never confirmed the card see empty rooms, and the book opens at the card and says it', async ({ page }) => {
  for (const [query, says] of [['', 'Your friends see empty rooms until'], ['&wings=BOOKS', 'Your friends see an empty room until']] as const) {
    await openHome(page, `each=0${query}`)
    await openBook(page)
    await expect(question(page)).toContainText(says)
    await expect(question(page)).toContainText(`change one of the first ${query ? '4' : '5'} boxes. From then on, they see what has a tick.`)
    expect((await page.evaluate(() => window.room.seenByFriends))?.titles).toEqual([])
    await confirm(page)
    await expect(announced(page)).toHaveText('Friends see now what has a tick.')
    // The answered question moved no other word.
    await expect(book(page).locator('.sharing')).not.toContainText('until you press')
  }
})

test('without a friend, the card says that a friend sees nothing before the confirmation', async ({ page }) => {
  await openAt(page, 'friends=0')
  await openBook(page)
  for (let count = 0; count < 3 && !(await question(page).isVisible()); count++) {
    await page.keyboard.press('ArrowRight')
    await rest(page)
  }
  await expect(question(page)).toContainText('Friends see nothing of your library until you press “It is right” or change one of the first 5 boxes.')
  // A box for the facts is a confirmation too, as the card says.
  await box(page, 'Your ratings').click()
  await expect(question(page)).toHaveCount(0)
  expect((await stored(page)).isConfirmed).toBe(true)
})

for (const [wings, count, seen] of [['BOOKS', 4, 'your books'], ['BOOKS,VIDEO', 5, 'your rooms'], ['BOOKS,VIDEO,GAMES', 5, 'your rooms']] as const) {
  test(`the card, the back of the empty card, the calling card, and a letter have the same boxes: ${wings}`, async ({ page }) => {
    await page.goto(`/?friends=1&wings=${wings}`)
    await page.waitForFunction(() => 'room' in window)
    await page.evaluate(() => document.fonts.ready)
    await rest(page)
    await openLetterOf(page, 'oskar@a.example')
    await expect(page.locator('.letter-text:not([inert]) [role="switch"]')).toHaveCount(count)
    const letter = await readBoxes(page, '.letter-text')
    await expect(page.locator('.letter-text')).toContainText(`sees ${seen}, and what has a tick here for all your friends:`)
    await page.keyboard.press('Escape')
    await rest(page)
    await openBook(page)
    expect(await readBoxes(page, '.book-side:not([inert])')).toEqual(letter)
    await toPocket(page)
    await pocket(page).getByRole('button', { name: 'Take a calling card' }).click()
    await rest(page)
    expect(await readBoxes(page, '.friend-card')).toEqual(letter)
    await expect(taken(page)).toContainText(`this person sees ${seen}, and what has a tick here for all your friends:`)
    await page.keyboard.press('Escape')
    await rest(page)
    await write(page, 'ben@b.example')
    expect(await readBoxes(page, '.friend-card')).toEqual(letter)
    await expect(taken(page)).toContainText(`they see ${seen}, and what has a tick here for all your friends:`)
  })
}

test('the papers for a new friend name only the open rooms', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await box(page, FILMS_ROOM).click()
  await write(page, 'ben@b.example')
  await expect(taken(page)).toContainText('they see your open rooms, and what has a tick here')
  await page.keyboard.press('Escape')
  await rest(page)
  await page.keyboard.press('ArrowLeft')
  await rest(page)
  await box(page, BOOKS_ROOM).click()
  await write(page, 'ben@b.example')
  await expect(taken(page)).toContainText('they see nothing while all your rooms are closed')
})

test('a refused tick goes back with its motion, and the slip says why', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await page.evaluate(() => {
    const motions: string[] = []
    Object.assign(window, { motions })
    const nameOf = (target: EventTarget | null) => (target instanceof Element ? target.closest('[data-box]')?.getAttribute('data-box') : null) ?? ''
    new MutationObserver((changes) => {
      for (const { target } of changes) if (target instanceof Element && target.getAttribute('data-written') === 'false') motions.push(`rubbed out: ${nameOf(target)}`)
    }).observe(document.body, { subtree: true, attributeFilter: ['data-written'] })
    document.addEventListener('transitionrun', ({ target, propertyName }) => {
      if (propertyName === 'stroke-dashoffset') motions.push(`written: ${nameOf(target)}`)
    })
    window.room.failNextChange()
  })
  await box(page, FILMS_ROOM).click()
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await expect(slip(page)).toContainText('confirm the change')
  await expect(box(page, FILMS_ROOM)).toHaveAttribute('aria-checked', 'true')
  // The rubber takes the tick away, and then the pen writes it again.
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'motions') as string[])).toEqual(['rubbed out: VIDEO', 'written: VIDEO'])
  expect((await stored(page)).openRooms).toEqual(['BOOKS', 'VIDEO'])
  // The words of the pages have a hole where the slip is.
  const seenThrough = await page.evaluate(() => {
    const under = document.querySelector('.slip')?.getBoundingClientRect()
    if (!under) return ['no slip']
    const words = [...document.querySelectorAll('.book-side:not([inert]) button')].filter((word) => {
      const { left, right, top, bottom } = word.getBoundingClientRect()
      const [x, y] = [(left + right) / 2, (top + bottom) / 2]
      return x > under.left && x < under.right && y > under.top && y < under.bottom
    })
    return words.map((word) => {
      const { left, right, top, bottom } = word.getBoundingClientRect()
      return `${word.textContent} ${document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).includes(word) ? 'over the slip' : 'cut'}`
    })
  })
  expect(seenThrough.length).toBeGreaterThan(0)
  expect(seenThrough.filter((word) => !word.endsWith(' cut'))).toEqual([])
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(box(page, FILMS_ROOM)).toHaveAttribute('aria-checked', 'false')
  await expect(slip(page)).toHaveCount(0)
  expect((await stored(page)).openRooms).toEqual(['BOOKS'])
  // The rubber takes the tick away again, and it has a hole in the words too. Without the slip and the rubber, no hole is there.
  await rest(page)
  expect(await book(page).locator('.book-side[data-side="right"]').evaluate((side) => (side as HTMLElement).style.clipPath)).toBe('')
  await expect(page.locator('mask[id^="rubber"]')).toHaveCount(0)
})

test.describe('with a clock that the test holds', () => {
  test.use({ clock: 'counted' })
  test('a press on a box below the rubber changes it', async ({ page }) => {
    await openHome(page)
    await openBook(page)
    const { x, y } = await stopRubberOver(page, box(page, FILMS_ROOM), () => box(page, BOOKS_ROOM).click())
    await page.mouse.click(x, y)
    await goOn(page)
    await expect(box(page, FILMS_ROOM)).toHaveAttribute('aria-checked', 'false')
    await rest(page)
    expect((await stored(page)).openRooms).toEqual([])
    await expect(book(page).locator('[data-box="BOOKS"] [data-written="true"], [data-box="VIDEO"] [data-written="true"]')).toHaveCount(0)
  })

  test('a second press on the box below the rubber writes its tick again', async ({ page }) => {
    await openHome(page)
    await openBook(page)
    const { x, y } = await stopRubberOver(page, box(page, BOOKS_ROOM), () => box(page, BOOKS_ROOM).click())
    await page.mouse.click(x, y)
    await goOn(page)
    await expect(box(page, BOOKS_ROOM)).toHaveAttribute('aria-checked', 'true')
    await rest(page)
    expect((await stored(page)).openRooms).toEqual(['BOOKS', 'VIDEO'])
    await expect(book(page).locator('[data-box="BOOKS"] [data-written="true"]')).toHaveCount(1)
  })

  test.describe('with a finger', () => {
    test.use({ hasTouch: true })
    test('a finger reaches a box below the rubber', async ({ page }) => {
      await openHome(page)
      await openBook(page)
      const { x, y } = await stopRubberOver(page, box(page, FILMS_ROOM), () => box(page, BOOKS_ROOM).tap())
      await page.touchscreen.tap(x, y)
      await goOn(page)
      await expect(box(page, FILMS_ROOM)).toHaveAttribute('aria-checked', 'false')
      await rest(page)
      expect((await stored(page)).openRooms).toEqual([])
    })
  })
})

test('the rubber takes a tick away, and the book waits for it', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  const seen = () => page.evaluate(() => Reflect.get(window, 'seen') as { isInWords: boolean; lost: string[]; turned: boolean[] })
  await page.evaluate(() => {
    const seen = { isInWords: false, lost: [] as string[], turned: [] as boolean[] }
    Object.assign(window, { seen })
    const { rubber, objects: { addressBook } } = window.room.engine
    if (!addressBook) throw new Error('This room has no address book.')
    const look = () => {
      const side = document.querySelector<HTMLElement>('.book-side[data-side="right"]')
      if (rubber.group.visible && side?.querySelector<HTMLElement>('.book-page')?.style.mask.includes('rubber')) seen.isInWords = true
      requestAnimationFrame(look)
    }
    look()
    const { turnLeaf } = addressBook
    addressBook.turnLeaf = (...args) => {
      seen.turned.push([...document.querySelectorAll('[data-box="VIDEO"] [data-written="true"]')].length === 0)
      turnLeaf.apply(addressBook, args)
    }
    new MutationObserver((changes) => {
      for (const { target } of changes) if (target instanceof Element && target.getAttribute('data-written') === 'false') seen.lost.push(target.closest('[data-box]')?.getAttribute('data-box') ?? '')
    }).observe(document.body, { subtree: true, attributeFilter: ['data-written'] })
  })
  await box(page, 'Your ratings').click()
  await box(page, FILMS_ROOM).click()
  await expect(box(page, FILMS_ROOM)).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('ArrowRight')
  await rest(page)
  // One mark after the other, and then the leaf turns.
  expect(await seen()).toEqual({ isInWords: true, lost: ['ratings', 'VIDEO'], turned: [true] })
  expect(await page.evaluate(() => window.room.engine.rubber.group.visible)).toBe(false)
  await expect(box(page, 'Your ratings')).toHaveCount(0)
})

test('a room that another device closed shows its state after the next change', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await page.evaluate(() => window.room.shareRoomElsewhere('VIDEO', false))
  await expect(box(page, FILMS_ROOM)).toHaveAttribute('aria-checked', 'true')
  await box(page, BOOKS_ROOM).click()
  await expect(box(page, FILMS_ROOM)).toHaveAttribute('aria-checked', 'false')
  expect((await stored(page)).openRooms).toEqual([])
})

test('the keyboard ticks each box of the card and confirms it', async ({ page, browserName }) => {
  await openHome(page)
  await page.locator('[data-object="friends"]').focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  const next = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  const words = () => page.evaluate(() => document.activeElement?.textContent ?? '')
  for (let count = 0; count < 12 && (await words()) !== 'Your ratings'; count++) await page.keyboard.press(next)
  const found: string[] = []
  for (let count = 0; count < 8; count++) {
    found.push(await words())
    await page.keyboard.press(next)
  }
  expect(found).toEqual(['Your ratings', 'Your dates, and where you saw a film', 'Your reviews', 'Your wishlist', PROGRESS, BOOKS_ROOM, FILMS_ROOM, 'It is right'])
  await box(page, FILMS_ROOM).focus()
  await page.keyboard.press('Space')
  await expect(box(page, FILMS_ROOM)).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press(next)
  await page.keyboard.press('Enter')
  await expect(question(page)).toHaveCount(0)
  // The word that had the focus is gone.
  await expect(box(page, 'Your ratings')).toBeFocused()
  expect(await stored(page)).toEqual({ isConfirmed: true, hasProgress: true, openRooms: ['BOOKS'] })
})

for (const [width, height] of [[1150, 650], [820, 600], [390, 844]] as const) {
  test(`five boxes and three rooms have a place on the pages, ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    for (const query of ['', '&language=test', '&language=test&contact=off']) {
      await openHome(page, `wings=BOOKS,VIDEO,GAMES${query}`)
      await page.locator('[data-object="friends"]').focus()
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => window.room.addressBook.isStill)
      await rest(page)
      // The question is on the page where the book opens. WebKit rounds the edge of the page by a tenth of a pixel.
      await expect(question(page)).toBeInViewport({ ratio: 0.999 })
      const boxes = new Set<string>()
      for (let count = 0; count < 2; count++) {
        const found = await page.evaluate(() => [...document.querySelectorAll('.book-side:not([inert]) .book-page')].filter((each) => each.querySelector('.sharing')).map((each) => ({ rest: each.scrollHeight - each.clientHeight, wide: each.scrollWidth - each.clientWidth, boxes: [...each.querySelectorAll('[data-box]')].map((one) => one.getAttribute('data-box') ?? '') })))
        for (const { rest, wide, boxes: names } of found) {
          expect.soft(rest, `the height, ${query}`).toBeLessThanOrEqual(0)
          expect.soft(wide, `the width, ${query}`).toBeLessThanOrEqual(0)
          for (const name of names) boxes.add(name)
        }
        await page.keyboard.press('ArrowRight')
        await rest(page)
      }
      expect.soft([...boxes]).toEqual(['ratings', 'dates', 'reviews', 'wishlist', 'progress', 'BOOKS', 'VIDEO', 'GAMES'])
    }
  })
}

for (const light of ['day', 'night'] as const) {
  test(`all words of three rooms and of a refused tick are readable by ${light}`, async ({ page }) => {
    await openHome(page, 'wings=BOOKS,VIDEO,GAMES')
    if (light === 'night') await turnLampOff(page)
    await openBook(page)
    const look = async (name: string) => {
      expect.soft((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
      expect.soft(await findPaleWords(page, name)).toEqual([])
    }
    await look('the first page')
    await page.keyboard.press('ArrowRight')
    await rest(page)
    await look('the next pages')
    await page.keyboard.press('ArrowLeft')
    await rest(page)
    await page.evaluate(() => { window.room.failNextChange() })
    await box(page, 'Your ratings').click()
    await expect(slip(page)).toHaveAttribute('data-still', 'true')
    await rest(page)
    await look('the slip')
  })
}

test('the pen draws no frame of the room, the rubber draws only while it works, and the kept picture stays right', async ({ page }) => {
  await openHome(page)
  await openBook(page)
  await moveAway(page)
  await expectStill(page)
  // The rubber is a thing of the room. After its work, the room is still again.
  await box(page, FILMS_ROOM).press('Space')
  await confirm(page)
  await expect.poll(() => stored(page)).toMatchObject({ isConfirmed: true, openRooms: ['BOOKS'] })
  await expectStill(page)
  const frames = await page.evaluate(() => window.room.frames)
  await box(page, FILMS_ROOM).press('Space')
  await expect.poll(() => stored(page)).toMatchObject({ openRooms: ['BOOKS', 'VIDEO'] })
  await expectStill(page)
  expect(await page.evaluate(() => window.room.frames)).toBe(frames)
  const difference = async () => logDifference(await page.evaluate(() => {
    const { engine } = window.room
    engine.draw()
    return engine.comparePicture()
  })).most
  expect(await difference()).toBeLessThanOrEqual(MOST_DIFFERENT)
  // The slip draws itself, and its way back leaves nothing.
  await page.evaluate(() => { window.room.failNextChange() })
  await box(page, BOOKS_ROOM).click()
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await expectStill(page)
  expect(await difference()).toBeLessThanOrEqual(MOST_DIFFERENT)
  await slip(page).getByRole('button', { name: 'Put away' }).click()
  await expect(slip(page)).toHaveCount(0)
  await expectStill(page)
  expect(await difference()).toBeLessThanOrEqual(MOST_DIFFERENT)
})

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })
  test('the address book opens, the answered question goes away at once, and the book goes back', async ({ page }) => {
    await openHome(page)
    await openBook(page)
    await confirm(page)
    await expect(box(page, 'Your ratings')).toBeVisible()
    expect((await stored(page)).isConfirmed).toBe(true)
    await page.keyboard.press('Escape')
    await rest(page)
    await expect(book(page)).toHaveCount(0)
    expect((await inRack(page)).isHome).toBe(true)
  })
})
