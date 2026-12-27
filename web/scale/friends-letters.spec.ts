import { expect, type Page } from '@playwright/test'
import type { Mesh } from 'three'
import type { DeskProbe } from '../src/world/deskHook.ts'
import { findPaleWords, turnLampOff } from './contrast.ts'
import { announced, expectStill, lift, objectOf, pointOf, press, rest, slip, test } from './room.ts'
import { goHome, openHome, visit } from './visits.ts'
import { LEAST_SIZE, readSizes } from './words.ts'

declare global {
  interface Window {
    desk: DeskProbe
  }
}

/** The first letter of the demo is a request of a reader of the same library. */
const OSKAR = 'oskar@a.example'
/** The rack shows so many letters, and one more waits in the chute. */
const SHOWN = 9
/** One friend and no request. One letter is there: this demo has no backup of its key. */
const QUIET = 'each=0'

const letter = (page: Page) => page.locator('.letter-text:not([inert])')
const word = (page: Page, name: string) => letter(page).getByRole('button', { name, exact: true })
const rack = (page: Page) => page.evaluate(() => window.room.letters.standing)
const friends = (page: Page) => page.evaluate(() => window.room.friendsOnServer)
const known = (page: Page) => page.evaluate(() => window.room.knownBySender('oskar'))
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-object') ?? document.activeElement?.getAttribute('data-card') ?? document.activeElement?.className ?? null)
const drawsAtRest = (page: Page) => page.evaluate(() => {
  window.room.engine.takePicture()
  return window.room.stats.drawCalls
})

async function openAt(page: Page, query: string) {
  await page.goto(`/?${query}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

/** Takes the front letter. */
async function openLetter(page: Page) {
  await press(page, 'letters')
  await expect(letter(page)).toHaveCount(1)
  await rest(page)
}

/** Puts letters behind the others until the front one is about this. */
async function openLetterOf(page: Page, text: string) {
  for (let count = 0; count < 15; count++) {
    await openLetter(page)
    if ((await letter(page).innerText()).includes(text)) return
    await page.keyboard.press('Escape')
    await rest(page)
  }
  throw new Error(`No letter is about ${text}.`)
}

/** People up to this number ask, and the room learns it. */
const ask = (page: Page, count: number) => page.evaluate((count) => {
  window.room.requestFromMany(count)
  window.room.askForLetters()
}, count)

/** People up to this number ask, and the room says it. The last announcement can have the same words, and only a new one counts. */
const askAndHear = async (page: Page, count: number) => {
  await announced(page).locator('span').evaluate((last) => { last.dataset['heard'] = 'true' })
  await ask(page, count)
  await expect(announced(page).locator('span:not([data-heard])')).toHaveText('A letter came.')
}

const cancel = (page: Page, address: string) => page.evaluate((address) => {
  window.room.simulateFriend('END', address)
  window.room.askForLetters()
}, address)

/** Notes in each frame if a letter moves in the rack while something else has the room. */
const watchLetters = (page: Page) => page.evaluate(() => {
  const seen = { falling: 0, tooEarly: [] as string[] }
  Object.assign(window, { seen })
  const look = () => {
    const { engine, letters } = window.room
    const isFalling = letters.standing.some(({ slot, lift }) => slot < 8 && lift > 1)
    if (isFalling) {
      seen.falling++
      if (engine.papers.all.length > 0) seen.tooEarly.push('a paper is open')
      if (!engine.objects.addressBook.isHome) seen.tooEarly.push('the address book is out')
      if (engine.pulled.awayId !== null) seen.tooEarly.push('a book is out')
    }
    requestAnimationFrame(look)
  }
  look()
})
const seenLetters = (page: Page) => page.evaluate(() => Reflect.get(window, 'seen') as { falling: number; tooEarly: string[] })

test('letters that wait at the start stand in the rack before the shutter goes up', async ({ page }) => {
  await page.addInitScript(() => {
    const falls: number[] = []
    Object.assign(window, { falls })
    const look = () => {
      // Behind the shutter, a letter can be above the window before it has its place. A fall there would make the reader wait.
      const top = document.getElementById('first') ? 500 : Infinity
      if ('room' in window) falls.push(...window.room.letters.standing.filter(({ slot, lift }) => slot < 8 && lift > 0 && lift < top).map(({ lift }) => lift))
      requestAnimationFrame(look)
    }
    look()
  })
  await openHome(page)
  const standing = await rack(page)
  expect(standing).toHaveLength(SHOWN)
  expect(standing.every(({ isNew }) => isNew)).toBe(true)
  expect(await page.evaluate(() => Reflect.get(window, 'falls') as number[])).toEqual([])
})

test('the envelopes in the rack have the same form each time that the room loads', async ({ page }) => {
  const formOfRack = () => page.evaluate(() => ((window.room.engine.objects.letters?.group.children ?? []) as Mesh[]).filter(({ visible }) => visible).map(({ geometry }) => Array.from(geometry.getAttribute('position').array, (value) => value.toFixed(3)).join(' ')))
  await openHome(page)
  expect(await rack(page)).toHaveLength(SHOWN)
  const first = await formOfRack()
  expect(first.length).toBeGreaterThan(0)
  await openHome(page)
  // The complete list is long, so a failure says only whether it is equal.
  expect((await formOfRack()).join() === first.join()).toBe(true)
})

test('the letters that wait at the start are no news, also when their answers come one after the other', async ({ page }) => {
  await page.addInitScript(() => {
    const said: string[] = []
    Object.assign(window, { said })
    new MutationObserver(() => { said.push(document.querySelector('[aria-live]')?.textContent ?? '') }).observe(document, { subtree: true, childList: true, characterData: true })
  })
  for (const query of [QUIET, `${QUIET}&delay=300`]) {
    await openHome(page, query)
    await page.waitForFunction(() => window.room.letters.standing.length === 1)
    await rest(page)
    expect((await page.evaluate(() => Reflect.get(window, 'said') as string[])).filter((text) => text.includes('A letter came.')), query).toEqual([])
  }
  await askAndHear(page, 1)
})

test('a letter falls through the chute into the rack while the room is at rest', async ({ page }) => {
  await openHome(page, QUIET)
  expect(await rack(page)).toHaveLength(1)
  await watchLetters(page)
  await askAndHear(page, 1)
  await rest(page)
  const standing = await rack(page)
  expect(standing).toHaveLength(2)
  expect(standing.map(({ lift }) => lift)).toEqual([0, 0])
  const { falling, tooEarly } = await seenLetters(page)
  expect(falling).toBeGreaterThan(5)
  expect(tooEarly).toEqual([])
})

test('a letter waits for the end of a motion and for a closed paper', async ({ page }) => {
  await openHome(page, QUIET)
  await watchLetters(page)
  await press(page, 'address-book')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  await askAndHear(page, 1)
  await rest(page)
  expect(await rack(page)).toHaveLength(1)
  await page.keyboard.press('Escape')
  await rest(page)
  expect(await rack(page)).toHaveLength(2)
  // The second letter comes while the reader reads the first one.
  await openLetter(page)
  await askAndHear(page, 2)
  await rest(page)
  expect(await rack(page)).toHaveLength(2)
  await page.keyboard.press('Escape')
  await rest(page)
  expect(await rack(page)).toHaveLength(3)
  const { falling, tooEarly } = await seenLetters(page)
  expect(falling).toBeGreaterThan(5)
  expect(tooEarly.filter((reason) => reason !== 'a paper is open')).toEqual([])
})

test('an accepted request becomes a card, and the card goes into the address book', async ({ page }) => {
  await openHome(page)
  await openLetter(page)
  await expect(letter(page)).toContainText(OSKAR)
  await expect(letter(page).getByRole('switch')).toHaveCount(5)
  expect(await friends(page)).not.toContain(OSKAR)
  await word(page, 'Accept').click()
  await expect(announced(page)).toContainText('Oskar Lind is your friend now.')
  const card = page.locator('.book-side:not([inert]) .book-card', { hasText: OSKAR })
  await expect(card).toBeFocused()
  await rest(page)
  await expect(card).toBeVisible()
  await expect(page.locator('.letter')).toHaveCount(0)
  expect(await friends(page)).toContain(OSKAR)
  await page.keyboard.press('Escape')
  await rest(page)
  expect((await rack(page)).map(({ lift }) => lift).filter((lift) => lift > 0)).toHaveLength(1)
})

test('only the second pull declines a request', async ({ page }) => {
  await openHome(page)
  const before = await known(page)
  const first = (await rack(page))[0]?.id
  await openLetter(page)
  await word(page, 'Decline').click()
  await rest(page)
  await expect(letter(page).getByRole('alert')).toHaveText('This letter goes away for good. Oskar Lind isn’t told.')
  await word(page, 'Leave it').click()
  await word(page, 'Decline').click()
  await page.keyboard.press('Escape')
  await expect(word(page, 'Accept')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await rest(page)
  // Nothing changed, and the letter is still among the others.
  await openLetterOf(page, OSKAR)
  await word(page, 'Decline').click()
  await word(page, 'Tear the letter').click()
  await expect(letter(page)).toHaveCount(0)
  expect(await focused(page)).toBe('letters')
  await rest(page)
  expect((await rack(page)).map(({ id }) => id)).not.toContain(first)
  expect(await friends(page)).not.toContain(OSKAR)
  expect(await known(page)).toEqual(before)
})

test('the sender sees the same after a wait, a decline, and a block', async ({ page }) => {
  const seen: Record<string, string[]> = {}
  for (const way of ['wait', 'Decline', 'Block this address']) {
    await openHome(page)
    await openLetter(page)
    if (way === 'wait') await page.keyboard.press('Escape')
    else {
      await word(page, way).click()
      await word(page, 'Tear the letter').click()
    }
    await rest(page)
    await expect(page.locator('.letter')).toHaveCount(0)
    seen[way] = await known(page)
  }
  expect(seen['wait']).toHaveLength(1)
  expect(seen['Decline']).toEqual(seen['wait'])
  expect(seen['Block this address']).toEqual(seen['wait'])
  // The comparison sees the one answer that the sender learns.
  await openHome(page)
  await openLetter(page)
  await word(page, 'Accept').click()
  await rest(page)
  expect(await known(page)).not.toEqual(seen['wait'])
})

test('a block from a letter is on the last page of the address book', async ({ page }) => {
  await openHome(page)
  await openLetterOf(page, 'gus@newkey.example')
  await word(page, 'Block this address').click()
  await expect(letter(page).getByRole('alert')).toContainText('gus@newkey.example')
  await word(page, 'All of newkey.example').click()
  await expect(letter(page).getByRole('alert')).toContainText('anybody at newkey.example')
  await word(page, 'Tear the letter').click()
  await expect(letter(page)).toHaveCount(0)
  await rest(page)
  await press(page, 'address-book')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  await page.keyboard.press('End')
  await rest(page)
  await expect(page.locator('.address-book')).toContainText('all of newkey.example')
})

test('the own library is no choice for a block', async ({ page }) => {
  await openHome(page)
  await openLetter(page)
  await word(page, 'Block this address').click()
  await expect(letter(page).getByRole('button', { name: /^All of/ })).toHaveCount(0)
})

test('a letter goes back behind the others, and a press on the room does the same', async ({ page }) => {
  await openHome(page, `${QUIET}&letters=2`)
  const [first, second, third] = (await rack(page)).map(({ id }) => id)
  await openLetter(page)
  await word(page, 'Put it back').click()
  await rest(page)
  expect((await rack(page)).map(({ id, isNew }) => [id, isNew])).toEqual([[second, true], [third, true], [first, false]])
  await openLetter(page)
  await page.mouse.click(3, 640)
  await rest(page)
  await expect(page.locator('.letter')).toHaveCount(0)
  expect((await rack(page)).map(({ id }) => id)).toEqual([third, first, second])
})

test('a new letter comes in front of the ones that the reader opened', async ({ page }) => {
  await openHome(page, `${QUIET}&letters=8`)
  const before = (await rack(page)).map(({ id }) => id)
  expect(before).toHaveLength(SHOWN)
  for (let count = 0; count < SHOWN; count++) {
    await openLetter(page)
    await page.keyboard.press('Escape')
    await rest(page)
  }
  expect((await rack(page)).map(({ id, isNew }) => [id, isNew])).toEqual(before.map((id) => [id, false]))
  // The rack is full of opened letters, so the last one goes up the chute, and the one before it stands on the lip.
  await askAndHear(page, 9)
  await rest(page)
  const [first, ...others] = await rack(page)
  expect(before).not.toContain(first?.id)
  expect(first).toMatchObject({ isNew: true, lift: 0, state: 'in' })
  expect(others.map(({ id }) => id)).toEqual(before.slice(0, -1))
  expect(others.map(({ lift }) => lift > 0)).toEqual(others.map((_, index) => index === others.length - 1))
})

test('a full rack brings each letter down, also the ones above the window', async ({ page }) => {
  await openHome(page, `${QUIET}&letters=10`)
  const seen = new Set((await rack(page)).map(({ id }) => id))
  // One letter goes up the chute, and the next one comes down in the same place. The chute has space for one.
  await page.evaluate(() => {
    const meetings: string[] = []
    Object.assign(window, { meetings })
    const top = Math.max(...window.room.letters.standing.map(({ lift }) => lift))
    const look = () => {
      const { standing } = window.room.letters
      const isUp = standing.some(({ state }) => state === 'leaving')
      const down = standing.find(({ state, lift }) => state === 'in' && lift > top + 5 && lift < 480)
      if (isUp && down) meetings.push(`${down.id} at ${String(down.lift)}`)
      requestAnimationFrame(look)
    }
    look()
  })
  for (let count = 0; count < 3; count++) {
    await openLetter(page)
    await page.keyboard.press('Escape')
    await rest(page)
    const standing = await rack(page)
    expect(standing).toHaveLength(SHOWN)
    for (const { id } of standing) seen.add(id)
  }
  expect(seen.size).toBe(11)
  expect(await page.evaluate(() => Reflect.get(window, 'meetings') as string[])).toEqual([])
})

test('a letter about a new lock shows both keys and leads to an open friend', async ({ page }) => {
  await openHome(page)
  await openLetterOf(page, 'noor@newlock.example')
  await expect(letter(page).locator('.friend-key')).toHaveCount(2)
  await expect(letter(page)).toContainText('Check with your friend')
  await word(page, 'It is right').click()
  await expect(letter(page)).toHaveCount(0)
  await rest(page)
  await expect(announced(page)).toHaveText('The new lock is right.')
  await press(page, 'address-book')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await page.keyboard.press('n')
  await rest(page)
  await expect(page.locator('.book-card', { hasText: 'noor@newlock.example' }).locator('.book-state')).toHaveCount(0)
})

test('each kind of letter has its words, and only some of them can be put away', async ({ page }) => {
  await openHome(page)
  const found: Record<string, string[]> = {}
  for (let count = 0; count < 12; count++) {
    await openLetter(page)
    const title = (await letter(page).locator('.friend-name').innerText()).trim()
    if (found[title]) break
    found[title] = (await letter(page).locator('.friend-ways button').allInnerTexts()).map((text) => text.trim())
    await page.keyboard.press('Escape')
    await rest(page)
  }
  const request = ['Accept', 'Decline', 'Block this address', 'Put it back']
  expect(found).toEqual({
    'Oskar Lind asks to be your friend': request,
    'Gus asks to be your friend': request,
    'Finn asks to be your friend': request,
    'Asta asks to be your friend': request,
    'Liv used your invite': ['Put away', 'Remove this friend', 'Put it back'],
    'A new lock': ['It is right', 'Remove this friend', 'Put it back'],
    'Not valid': ['Put away', 'Put it back'],
    'You can have friends now': ['Put away', 'Put it back'],
    'A new password': ['Put away', 'Put it back'],
    'The key of this library': ['Put it back'],
  })
})

test('the letter leads to the card "What friends see"', async ({ page }) => {
  await openHome(page)
  await openLetter(page)
  await word(page, 'See the whole card').click()
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
  await expect(page.locator('.book-side:not([inert]) .sharing')).toBeVisible()
  await expect(page.locator('.letter')).toHaveCount(0)
})

test('a refused tick on a letter goes back, and the slip in front of the letter says why', async ({ page }) => {
  await openHome(page)
  await openLetter(page)
  const progress = letter(page).getByRole('switch', { name: 'Your progress: episodes seen' })
  await page.evaluate(() => { window.room.failNextChange() })
  await progress.click()
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await expect(slip(page)).toContainText('confirm the change')
  await expect(progress).toHaveAttribute('aria-checked', 'true')
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(slip(page)).toHaveCount(0)
  await expect(progress).toHaveAttribute('aria-checked', 'false')
  expect(await page.evaluate(() => window.room.readSharing())).toMatchObject({ hasProgress: false, isConfirmed: true })
  await expect(letter(page)).toHaveCount(1)
})

test('a request that the sender takes back leaves the rack, but never the hand of the reader', async ({ page }) => {
  await openHome(page, QUIET)
  await ask(page, 2)
  await rest(page)
  expect(await rack(page)).toHaveLength(3)
  await page.waitForFunction(() => window.room.letters.standing.length === 3)
  await cancel(page, 'asker-1@many.example')
  await expect.poll(async () => (await rack(page)).length).toBe(2)
  await rest(page)
  await openLetterOf(page, 'asker-2@many.example')
  await cancel(page, 'asker-2@many.example')
  await expect(letter(page)).toContainText('There is nothing to answer any more.')
  await rest(page)
  await expect(letter(page)).toContainText('asker-2@many.example')
  await expect(letter(page).getByRole('button')).toHaveText(['Put away'])
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(page.locator('.letter')).toHaveCount(0)
  expect(await rack(page)).toHaveLength(1)
})

test('without a letter, the room has no letters to press, and all letters together cost one draw call and one for their shadow, and the one on the chute has a shadow of its own', async ({ page }) => {
  await openAt(page, 'friends=0&books=2000')
  expect(await rack(page)).toEqual([])
  await expect(page.locator('[data-object="letters"]')).toHaveCount(0)
  const empty = await drawsAtRest(page)
  for (const [letters, draws] of [[1, 2], [200, 3]] as const) {
    await openHome(page, `${QUIET}&books=2000&letters=${String(letters)}`)
    expect(await drawsAtRest(page), `${String(letters)} letters`).toBe(empty + draws)
  }
})

for (const count of [20, 200]) {
  test(`${String(count)} requests are a full rack and one letter in the chute, and the room draws no frames`, async ({ page }) => {
    await openHome(page, `${QUIET}&letters=${String(count)}`)
    const standing = await rack(page)
    expect(standing).toHaveLength(SHOWN)
    expect(standing.filter(({ lift }) => lift > 0)).toHaveLength(1)
    await page.mouse.move(3, 3)
    await expectStill(page)
    // The next letter comes down when the reader answers one.
    await openLetterOf(page, 'asker-1@many.example')
    await word(page, 'Decline').click()
    await word(page, 'Tear the letter').click()
    await rest(page)
    expect(await rack(page)).toHaveLength(SHOWN)
    // Nothing tells the number (P-048).
    await expect(page.locator('[data-object="letters"]')).toHaveAccessibleName('Letters: a letter waits')
  })
}

test('without contact to other libraries, a letter of a reader of this library still comes', async ({ page }) => {
  await openHome(page, 'contact=off')
  await openLetterOf(page, OSKAR)
  await word(page, 'Accept').click()
  await expect(page.locator('.book-side:not([inert]) .book-card', { hasText: OSKAR })).toBeFocused()
  expect(await friends(page)).toContain(OSKAR)
})

test('the keyboard opens a letter, steps back one thing at a time, and comes back to the rack', async ({ page, browserName }) => {
  await openHome(page)
  await page.locator('[data-object="letters"]').focus()
  await page.keyboard.press('Enter')
  await expect(letter(page)).toBeFocused()
  await expect(letter(page)).toHaveAccessibleName('Letter from Oskar Lind')
  await rest(page)
  // A key that stays down doesn't answer the letter.
  await page.keyboard.press('Enter')
  await expect(word(page, 'Accept')).toHaveCount(1)
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  for (let count = 0; count < 12 && (await page.evaluate(() => document.activeElement?.textContent)) !== 'Decline'; count++) await page.keyboard.press(tab)
  await expect(word(page, 'Decline')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(letter(page)).toBeFocused()
  await expect(word(page, 'Tear the letter')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(word(page, 'Accept')).toHaveCount(1)
  await page.keyboard.press('Escape')
  // At once, and not when the letter is in the rack.
  expect(await focused(page)).toBe('letters')
  await rest(page)
  await expect(page.locator('.letter')).toHaveCount(0)
})

test('a friend\'s room has no letters', async ({ page }) => {
  await openHome(page)
  await visit(page, 'kim', 'Kim')
  await expect(page.locator('[data-object="letters"]')).toHaveCount(0)
  expect(await page.evaluate(() => window.room.engine.objects.letters?.group.parent)).toBeNull()
  await goHome(page)
  await expect(page.locator('[data-object="letters"]')).toHaveCount(1)
  expect(await rack(page)).toHaveLength(SHOWN)
})

test('a room without the rack for letters says nothing about them', async ({ page }) => {
  await page.goto('/?room=films&friends=1&each=0&letters=3')
  await page.waitForFunction(() => 'room' in window)
  await rest(page)
  const topOfRack = () => page.evaluate(() => {
    let top = -Infinity
    window.room.engine.objects.friendsRack.group.traverse((object) => {
      const { geometry } = object as Partial<Mesh>
      geometry?.computeBoundingBox()
      top = Math.max(top, geometry?.boundingBox?.max.y ?? -Infinity)
    })
    return top - window.room.engine.room.bookcase.top
  })
  expect(await page.evaluate(() => window.room.engine.objects.letters)).toBeUndefined()
  await expect(page.locator('[data-object="address-book"]')).toHaveCount(1)
  await expect(page.locator('[data-object="letters"]')).toHaveCount(0)
  // A chute would be 560 mm high.
  expect(await topOfRack()).toBeLessThan(60)
  await page.evaluate(() => {
    const said: string[] = []
    Object.assign(window, { said })
    new MutationObserver(() => { said.push(document.querySelector('.world')?.textContent ?? '') }).observe(document.body, { subtree: true, childList: true, characterData: true })
    window.room.requestFromMany(5)
    window.room.askForLetters()
  })
  // The address book opens with the friends of this answer, so the letters are known then.
  await press(page, 'address-book')
  await rest(page)
  expect((await page.evaluate(() => Reflect.get(window, 'said') as string[])).filter((text) => text.includes('A letter came.'))).toEqual([])
  // The browser remembers the last room.
  await openHome(page, `${QUIET}&letters=3&room=books`)
  expect(await topOfRack()).toBeGreaterThan(500)
})

test('nothing of a letter stays after the end of the session', async ({ page }) => {
  await openHome(page)
  await openLetter(page)
  await page.evaluate(() => {
    window.desk.endSession()
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.locator('.letter')).toHaveCount(0)
  await rest(page)
  expect(await page.evaluate(() => /Oskar|@(?!keyframes)[a-z]+\.example/.exec(document.body.innerHTML)?.[0] ?? null)).toBeNull()
  expect(await rack(page)).toEqual([])
})

for (const light of ['day', 'night'] as const) {
  test(`all words of the letters are readable by ${light}`, async ({ page }) => {
    await openHome(page)
    if (light === 'night') await turnLampOff(page)
    for (let count = 0; count < 10; count++) {
      await openLetter(page)
      const name = await letter(page).locator('.friend-name').innerText()
      expect.soft((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
      expect.soft(await findPaleWords(page, name)).toEqual([])
      if (count === 0) {
        await word(page, 'Decline').click()
        await rest(page)
        expect.soft(await findPaleWords(page, 'the first pull')).toEqual([])
        await page.keyboard.press('Escape')
      }
      await page.keyboard.press('Escape')
      await rest(page)
    }
  })
}

for (const [width, height] of [[1150, 650], [820, 600], [390, 844]] as const) {
  test(`in the test language, no word of the letters leaves its paper, ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openHome(page, 'language=test')
    const look = async (name: string) => {
      const crowded = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.letter-text :is(p, button)')].flatMap((element) => {
        const paper = element.closest('.letter')?.getBoundingClientRect()
        const words = document.createRange()
        words.selectNodeContents(element)
        const own = words.getBoundingClientRect()
        const box = element.closest('.friend-says')
        const isCut = box !== null && box.scrollHeight > box.clientHeight + 2
        return paper && (own.left < paper.left - 1 || own.right > paper.right + 1 || own.bottom > paper.bottom + 1 || isCut) ? [element.textContent] : []
      }))
      expect.soft(crowded, name).toEqual([])
    }
    for (let count = 0; count < 10; count++) {
      // On a phone, the rack is in the second bay, so the keyboard goes there.
      await page.locator('[data-object="letters"]').focus()
      await page.keyboard.press('Enter')
      await expect(letter(page)).toHaveCount(1)
      await rest(page)
      await look(`letter ${String(count)}`)
      if (count === 1) {
        await letter(page).locator('.friend-ways button').nth(2).click()
        await look('the question before a block')
        await letter(page).locator('.friend-ways button').nth(1).click()
        await look('the question before a block of a library')
        await page.keyboard.press('Escape')
      }
      await page.keyboard.press('Escape')
      await rest(page)
    }
  })
}

test('nothing goes through another thing while letters come and go', async ({ page }) => {
  await openHome(page, QUIET)
  await page.evaluate(() => { window.room.watchCollisions() })
  await press(page, 'desk-call')
  await page.keyboard.press('Escape')
  await ask(page, 3)
  await rest(page)
  // The book from the hand is on its way to its place when the reader wants a letter.
  await lift(page, await pointOf(page, 'Dune'))
  await page.mouse.up()
  await openLetter(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await openLetterOf(page, 'asker-1@many.example')
  await word(page, 'Accept').click()
  await expect(page.locator('.book-side:not([inert]) .book-card', { hasText: 'asker-1@many.example' })).toBeFocused()
  await rest(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await openLetterOf(page, 'asker-2@many.example')
  await word(page, 'Decline').click()
  await word(page, 'Tear the letter').click()
  await expect(letter(page)).toHaveCount(0)
  await rest(page)
  await ask(page, 14)
  await rest(page)
  await cancel(page, 'asker-3@many.example')
  await expect.poll(async () => (await rack(page)).some(({ state }) => state === 'leaving')).toBe(true)
  await rest(page)
  expect(await rack(page)).toHaveLength(SHOWN)
  const report = await page.evaluate(() => window.room.stopCollisions())
  expect(report?.samples).toBeGreaterThan(50)
  expect(report?.collisions).toEqual([])
})

test('the words of a letter show only when its envelope is open', async ({ page }) => {
  await openHome(page)
  await page.evaluate(() => {
    const seen = { shut: 0, early: [] as string[] }
    Object.assign(window, { words: seen })
    const look = () => {
      const text = document.querySelector<HTMLElement>('.letter-text')
      const { nearness } = window.room.letters
      if (text && nearness > 0 && nearness < 1) {
        seen.shut++
        if (text.style.clipPath !== 'inset(50%)') seen.early.push(`${text.style.clipPath} at ${String(nearness)}`)
      }
      requestAnimationFrame(look)
    }
    look()
  })
  await openLetter(page)
  expect(await letter(page).evaluate((element) => element.style.clipPath)).toBe('')
  await page.keyboard.press('Escape')
  await rest(page)
  const { shut, early } = await page.evaluate(() => Reflect.get(window, 'words') as { shut: number; early: string[] })
  expect(shut).toBeGreaterThan(5)
  expect(early).toEqual([])
})

test('an open letter draws no frames', async ({ page }) => {
  await openHome(page)
  await openLetter(page)
  await page.mouse.move(3, 3)
  await expectStill(page)
})

test('the letters are in the view and beside the address book', async ({ page }) => {
  await openHome(page)
  const [book, letters] = [await objectOf(page, 'address-book'), await objectOf(page, 'letters')]
  expect(letters.left).toBeGreaterThanOrEqual(book.right - 1)
  expect(letters.top).toBeGreaterThan(0)
})
