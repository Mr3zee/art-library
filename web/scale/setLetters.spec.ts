import { expect, type Page } from '@playwright/test'
import { findPaleWords } from './contrast.ts'
import { openLetterOf } from './letters.ts'
import { announced, expectStill, press, rest, test } from './room.ts'
import { goHome, openHome, visit } from './visits.ts'
import { expectSolid } from './watch.ts'
import { LEAST_SIZE, readSizes } from './words.ts'

/** The letters of the reader in the film room: gray cartridges in the row of the television set, see docs/film-friends-set.md. */

const OSKAR = 'oskar@a.example'
/** One friend and no request. One letter is there: this demo has no backup of its key. */
const QUIET = 'each=0'
const KEY = 'Letter: The key of this library'

const set = (page: Page) => page.locator('.friends-set')
const cartridge = (page: Page, name: string) => set(page).locator(`[data-card][aria-label^="${name}"]`).first()
const label = (page: Page) => page.locator('.cartridge-side:not([inert])')
/** The paper with the words and the buttons: the label, or the folded sheet of a letter with many words. */
const paper = (page: Page) => page.locator('.cartridge-side:not([inert]):has(button), .friend-card:not([inert]):has(button)')
const word = (page: Page, name: string) => paper(page).getByRole('button', { name, exact: true })
const friends = (page: Page) => page.evaluate(() => window.room.friendsOnServer)
const known = (page: Page) => page.evaluate(() => window.room.knownBySender('oskar'))
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.getAttribute('data-object') ?? null)
/** The letters in the row, from its first place on. */
const row = (page: Page) => page.evaluate(() => {
  const { friendsSet } = window.room.engine.objects
  if (!friendsSet) throw new Error('The room has no set.')
  return friendsSet.order.filter((id) => id.startsWith('letter '))
})
const isChanging = (page: Page) => page.evaluate(() => window.room.engine.objects.friendsSet?.isChanging ?? false)

async function toSet(page: Page) {
  // On a phone, the set is at the edge of the window, so the keyboard goes there.
  await page.locator('[data-object="friends"]').focus()
  await page.keyboard.press('Enter')
  await expect(set(page)).toHaveAttribute('data-open', 'true')
  await rest(page)
  // The leaflet comes first with its question.
  for (let step = 0; step < 2 && (await page.locator('.friend-card').count()) > 0; step++) {
    await page.keyboard.press('Escape')
    await rest(page)
  }
  await expect(page.locator('.friend-card')).toHaveCount(0)
}

async function openSet(page: Page, options = '') {
  await openHome(page, `room=films${options && `&${options}`}`)
  await toSet(page)
}

async function take(page: Page, name: string) {
  await cartridge(page, name).focus()
  await rest(page)
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(label(page)).toHaveCount(1)
}

async function putBack(page: Page) {
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(label(page)).toHaveCount(0)
}

/** People up to this number ask, and the room learns it. */
const ask = (page: Page, count: number) => page.evaluate((count) => {
  window.room.requestFromMany(count)
  window.room.askForLetters()
}, count)
const cancel = (page: Page, address: string) => page.evaluate((address) => {
  window.room.simulateFriend('END', address)
  window.room.askForLetters()
}, address)

test('letters that wait at the start stand in the row, and nothing says that they came', async ({ page }) => {
  await openHome(page, 'room=films')
  expect(await row(page)).toHaveLength(10)
  await expect(page.locator('[data-object="friends"]')).toHaveAccessibleName('Television: your friends. A letter waits.')
  await expect(announced(page)).not.toContainText('A letter came.')
  await expect(page.locator('[data-object="letters"]')).toHaveCount(0)
  await expectStill(page)
})

test('a letter comes out of the slot into the row while the room is at rest', async ({ page }) => {
  await openHome(page, `room=films&${QUIET}`)
  expect(await row(page)).toHaveLength(1)
  await expectSolid(page, 'out of the slot', async () => {
    await ask(page, 1)
    await expect(announced(page)).toHaveText('A letter came.')
    await expect.poll(() => isChanging(page)).toBe(true)
    await rest(page)
  })
  const letters = await row(page)
  expect(letters).toHaveLength(2)
  await expectStill(page)
})

test('a letter waits while the reader is at the set, and comes when the reader leaves it', async ({ page }) => {
  await openSet(page, QUIET)
  await ask(page, 1)
  await rest(page)
  expect(await row(page)).toHaveLength(1)
  await take(page, 'You')
  expect(await row(page)).toHaveLength(1)
  await putBack(page)
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await row(page)).length).toBe(2)
  await rest(page)
  await expectStill(page)
})

test('a letter waits during a visit', async ({ page }) => {
  await openHome(page, 'room=films')
  await visit(page, 'kim', 'Kim')
  await ask(page, 2)
  await rest(page)
  await goHome(page)
  await expect.poll(async () => (await row(page)).length).toBe(12)
  await rest(page)
})

test('a letter that the reader opened goes back behind the unopened ones', async ({ page }) => {
  await openSet(page)
  const before = await row(page)
  await take(page, 'Letter: Oskar Lind')
  await putBack(page)
  // The first letter is the one that friends exist.
  const [oldest = '', oskar = '', ...others] = before
  expect(await row(page)).toEqual([oldest, ...others, oskar])
  expect(await focused(page)).toMatch(/^Letter: /)
  expect(await friends(page)).not.toContain(OSKAR)
})

test('an accepted request becomes the cartridge of the friend', async ({ page }) => {
  await openSet(page)
  await take(page, 'Letter: Oskar Lind')
  await expect(paper(page)).toContainText(OSKAR)
  await expect(paper(page).getByRole('switch')).toHaveCount(5)
  expect(await friends(page)).not.toContain(OSKAR)
  await expectSolid(page, 'from the hand to its place among the friends', async () => {
    await word(page, 'Accept').click()
    await expect(announced(page)).toContainText('Oskar Lind is your friend now.')
    await rest(page)
  })
  expect(await friends(page)).toContain(OSKAR)
  await expect(label(page)).toHaveCount(0)
  await expect(cartridge(page, 'Oskar Lind')).toBeFocused()
  await expect(cartridge(page, 'Letter: Oskar Lind')).toHaveCount(0)
  await expectStill(page)
})

test('only the second pull declines a request, and the sender sees the same as after a wait', async ({ page }) => {
  await openSet(page)
  const before = await known(page)
  await take(page, 'Letter: Oskar Lind')
  await word(page, 'Decline').click()
  await rest(page)
  await expect(paper(page).getByRole('alert')).toHaveText('This letter goes away for good. Oskar Lind isn’t told.')
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(word(page, 'Accept')).toHaveCount(1)
  await word(page, 'Decline').click()
  await paper(page).locator('.friend-ways button').first().click()
  await rest(page)
  await expect(label(page)).toHaveCount(0)
  await expect(cartridge(page, 'Letter: Oskar Lind')).toHaveCount(0)
  await expect.poll(() => focused(page)).toMatch(/^Letter: /)
  await rest(page)
  expect(await friends(page)).not.toContain(OSKAR)
  expect(await known(page)).toEqual(before)
})

test('each kind of letter has its words, and only some of them can be put away', async ({ page }) => {
  await openSet(page)
  for (const [name, words, ways] of [
    ['Letter: Asta asks', 'asks again', ['Accept', 'Decline', 'Block this address', 'Put it back']],
    ['Letter: Liv used', 'The cartridge is in your row.', ['Put away', 'Remove this friend', 'Put it back']],
    ['Letter: A new lock', 'has a new lock', ['It is right', 'Remove this friend', 'Put it back']],
    ['Letter: A new password', 'Somebody set a new password for you', ['Put away', 'Put it back']],
    ['Letter: Not valid', 'doesn’t work any more', ['Put away', 'Put it back']],
    ['Letter: You can have friends now', 'The cartridges beside the television', ['Put away', 'Put it back']],
    [KEY, 'Nobody confirmed a backup', ['Put it back']],
  ] as const) {
    await take(page, name)
    await expect(paper(page), name).toContainText(words)
    expect(await paper(page).locator('.friend-ways button').allInnerTexts(), name).toEqual(expect.arrayContaining([...ways]))
    await expect(word(page, 'Put away'), name).toHaveCount((ways as readonly string[]).includes('Put away') ? 1 : 0)
    await putBack(page)
  }
})

test('a letter that is put away goes into the slot', async ({ page }) => {
  await openSet(page)
  await take(page, 'Letter: A new password')
  await expectSolid(page, 'from the hand into the slot', async () => {
    await word(page, 'Put away').click()
    await rest(page)
  })
  await expect(label(page)).toHaveCount(0)
  await expect(cartridge(page, 'Letter: A new password')).toHaveCount(0)
  expect(await row(page)).toHaveLength(9)
  expect(await focused(page)).not.toBeNull()
  await expectStill(page)
})

test('a confirmed lock puts the letter away, and the friend has no question any more', async ({ page }) => {
  await openSet(page)
  await expect(cartridge(page, 'Noor')).toHaveAccessibleName(/New lock/)
  await take(page, 'Letter: A new lock')
  await word(page, 'It is right').click()
  await rest(page)
  await expect(label(page)).toHaveCount(0)
  await expect(cartridge(page, 'Letter: A new lock')).toHaveCount(0)
  await expect(cartridge(page, 'Noor')).not.toHaveAccessibleName(/New lock/)
})

test('a request that the sender takes back leaves the row, but never the hand of the reader', async ({ page }) => {
  await openHome(page, `room=films&${QUIET}`)
  await ask(page, 2)
  await expect.poll(async () => (await row(page)).length).toBe(3)
  await rest(page)
  await cancel(page, 'asker-1@many.example')
  await expect.poll(async () => (await row(page)).length).toBe(2)
  await rest(page)
  await toSet(page)
  await set(page).locator('[data-card^="letter "]').first().focus()
  const name = await set(page).locator('[data-card^="letter "]').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label') ?? '').find((text) => text.includes('asks')) ?? '')
  await take(page, name)
  await cancel(page, 'asker-2@many.example')
  await expect(paper(page)).toContainText('There is nothing to answer any more.')
  await rest(page)
  await expect(paper(page).locator('.friend-ways button')).toHaveText(['Put away'])
  await word(page, 'Put away').click()
  await rest(page)
  await expect(label(page)).toHaveCount(0)
  expect(await row(page)).toHaveLength(1)
})

test('the leaflet "What friends see" comes when the letter is at its place', async ({ page }) => {
  await openSet(page)
  await take(page, 'Letter: Oskar Lind')
  await word(page, 'See the whole leaflet').click()
  await rest(page)
  await expect(page.locator('.friend-card:not([inert]):has(.leaflet-page)')).toHaveCount(1)
  expect(await row(page)).toHaveLength(10)
})

test('a letter stays in the hand and says why when the server refuses the answer', async ({ page }) => {
  await openSet(page)
  await take(page, 'Letter: Oskar Lind')
  await page.evaluate(() => { window.room.failFriends(true) })
  await word(page, 'Accept').click()
  await expect(paper(page).locator('[data-problem]')).toBeVisible()
  await rest(page)
  await expect(word(page, 'Accept')).toBeEnabled()
  expect(await friends(page)).not.toContain(OSKAR)
  await page.evaluate(() => { window.room.failFriends(false) })
  await word(page, 'Accept').click()
  await rest(page)
  expect(await friends(page)).toContain(OSKAR)
  await expect(cartridge(page, 'Oskar Lind')).toBeFocused()
})

test('a letter in the hand draws no frames', async ({ page }) => {
  await openSet(page)
  await take(page, 'Letter: A new lock')
  await expectStill(page)
})

test('no letter passes through another thing on its way to the hand and back', async ({ page }) => {
  await openSet(page)
  for (const name of ['Letter: Oskar Lind', 'Letter: A new lock']) await expectSolid(page, name, async () => {
    await take(page, name)
    await putBack(page)
  })
  await expectSolid(page, 'a declined letter falls', async () => {
    await take(page, 'Letter: Finn')
    await word(page, 'Decline').click()
    await paper(page).locator('.friend-ways button').first().click()
    await rest(page)
  })
})

/** Notes in each frame how far the sheet is from its place, in pixels, and the turn of its second leaf in radians. */
const watchSheet = (page: Page) => page.evaluate(() => {
  const seen: { away: number; turn: number }[] = []
  Object.assign(window, { seen })
  const look = () => {
    const paper = window.room.engine.papers.all.find(({ element }) => element.querySelector('.folded-words'))
    const leaf = paper?.group.children[2]
    const [now, place] = paper?.covered ?? []
    const last = Reflect.get(window, 'place') as typeof place
    if (place) Object.assign(window, { place })
    const goal = place ?? last
    if (leaf && now && goal) seen.push({ away: Math.abs(now.left - goal.left) + Math.abs(now.top - goal.top), turn: Math.max(Math.abs(leaf.rotation.x), Math.abs(leaf.rotation.y)) })
    requestAnimationFrame(look)
  }
  look()
})
/** The noted frames, and an empty list for the next ones. */
const seenSheet = (page: Page) => page.evaluate(() => (Reflect.get(window, 'seen') as { away: number; turn: number }[]).splice(0))

for (const [name, viewport] of Object.entries({ 'a wide window': { width: 1280, height: 800 }, 'a narrow window': { width: 390, height: 844 } })) {
  for (const isCalm of [false, true]) test.describe(`${name}${isCalm ? ' with calm motion' : ''}`, () => {
    test.use({ viewport, contextOptions: { reducedMotion: isCalm ? 'reduce' : 'no-preference' } })

    test('a sheet leaves its case folded, unfolds in the hand, and folds before it goes back', async ({ page }) => {
      await openSet(page)
      await watchSheet(page)
      const expectFolds = (frames: { away: number; turn: number }[]) => {
        const folded = Math.PI - 1e-6
        expect(frames.filter(({ away, turn }) => away > 8 && turn < folded), 'The sheet is folded while it is on its way.').toEqual([])
        const between = frames.filter(({ turn }) => turn > 0.1 && turn < 3).length
        if (isCalm) expect(between, 'With calm motion, the sheet is flat or folded at once.').toBe(0)
        else expect(between, 'The sheet unfolds or folds in several pictures.').toBeGreaterThan(2)
      }
      await take(page, 'Letter: A new lock')
      const out = await seenSheet(page)
      expectFolds(out)
      expect(out.at(-1)?.turn).toBeCloseTo(0)
      await expect(page.locator('.leaf-words')).toHaveCount(0)
      await putBack(page)
      const back = await seenSheet(page)
      expectFolds(back)
      expect(back.at(-1)?.turn).toBeCloseTo(Math.PI)
    })
  })

  test.describe(name, () => {
    test.use({ viewport })

    test('the leaflet and a folded sheet touch nothing on their way and while they unfold', async ({ page }) => {
      await openHome(page, 'room=films')
      await expectSolid(page, 'the leaflet', () => toSet(page))
      await expectSolid(page, 'a folded sheet', async () => {
        await take(page, 'Letter: A new lock')
        // The words on the case, and the sheet beside it or above it.
        await expect(page.locator('.friend-card:not([inert])')).toHaveCount(2)
        await putBack(page)
      })
    })
  })
}

test('a letter waits until the cartridge of a refused visit is out of the slot', async ({ page }) => {
  await openSet(page)
  await take(page, 'Lee')
  await word(page, 'Visit').click()
  await expect(page.getByRole('button', { name: 'Knock again at Lee' })).toBeFocused()
  await ask(page, 1)
  await rest(page)
  expect(await row(page)).toHaveLength(10)
  await expectSolid(page, 'the cartridge goes home, and then the letter comes', async () => {
    await page.keyboard.press('Escape')
    await rest(page)
    await expect(cartridge(page, 'Lee')).toBeFocused()
    expect(await row(page)).toHaveLength(10)
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await row(page)).length).toBe(11)
    await rest(page)
  })
})

test('several letters come one after the other, and no two are in each other', async ({ page }) => {
  await openHome(page, `room=films&${QUIET}`)
  await expectSolid(page, 'nine letters', async () => {
    await ask(page, 8)
    await expect.poll(async () => (await row(page)).length, { timeout: 40_000 }).toBe(9)
    await rest(page)
  })
  await expectStill(page)
})

test.describe('with calm motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  test('a letter stands in the row at once, and its answer works', async ({ page }) => {
    await openHome(page, `room=films&${QUIET}`)
    await ask(page, 1)
    await expect.poll(async () => (await row(page)).length).toBe(2)
    await toSet(page)
    await set(page).locator(`[data-card][aria-label^="Letter: "]:not([aria-label^="${KEY}"])`).focus()
    await rest(page)
    await page.keyboard.press('Enter')
    await rest(page)
    await word(page, 'Accept').click()
    await rest(page)
    expect(await row(page)).toHaveLength(1)
    await expectStill(page)
  })
})

test('the letters are the same after the reader answers one in the other room', async ({ page }) => {
  await openHome(page, 'room=books')
  await openLetterOf(page, OSKAR)
  await page.locator('.letter-text:not([inert])').getByRole('button', { name: 'Decline', exact: true }).click()
  await page.locator('.letter-text:not([inert])').getByRole('button', { name: 'Tear the letter', exact: true }).click()
  await expect(page.locator('.letter')).toHaveCount(0)
  await rest(page)
  await press(page, 'way-right')
  await expect.poll(() => page.evaluate(() => window.room.engine.objects.friendsSet !== undefined)).toBe(true)
  await rest(page)
  await expect.poll(async () => (await row(page)).length).toBe(9)
})

test('a letter that the reader answers at the set is gone from the rack in the room of the books', async ({ page }) => {
  await openSet(page)
  const letters = await row(page)
  await take(page, 'Letter: Oskar Lind')
  await word(page, 'Decline').click()
  await paper(page).locator('.friend-ways button').first().click()
  await rest(page)
  // The row changes when the server has the answer.
  await expect.poll(async () => (await row(page)).length).toBe(letters.length - 1)
  await rest(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await press(page, 'way-left')
  await expect.poll(() => page.evaluate(() => window.room.engine.objects.friendsSet === undefined)).toBe(true)
  await rest(page)
  expect(await page.evaluate(() => window.room.letters.standing.length)).toBe(letters.length - 1)
  await press(page, 'letters')
  await rest(page)
  await expect(page.locator('.letter-text:not([inert])')).not.toContainText(OSKAR)
})

for (const [name, size] of Object.entries({ 'a wide window': { width: 1440, height: 900 }, 'a phone': { width: 390, height: 844 }, 'a low window': { width: 844, height: 390 } })) {
  test.describe(name, () => {
    test.use({ viewport: size })

    for (const light of ['day', 'night'] as const) test(`all words of the letters are readable on their papers by ${light}`, async ({ page }) => {
      test.slow()
      await openHome(page, 'room=films')
      if (light === 'night') {
        await page.locator('[data-object="lamp"]').focus()
        await page.keyboard.press('Enter')
        await expect.poll(() => page.evaluate(() => window.room.isLampOn)).toBe(false)
        await rest(page)
      }
      await toSet(page)
      const look = async (what: string) => {
        const over = await paper(page).evaluateAll((all) => all.flatMap((side) => {
          const edge = side.getBoundingClientRect()
          // In a low window, the reader scrolls the words between the title and the buttons.
          const scrolls = (each: Element) => [...side.querySelectorAll('*')].some((box) => box.contains(each) && box !== each && box.scrollHeight > box.clientHeight + 2 && getComputedStyle(box).overflowY === 'auto')
          return [...side.querySelectorAll('p, button, label')].filter((each) => !scrolls(each)).map((each) => ({ text: each.textContent, box: each.getBoundingClientRect() }))
            .filter(({ box }) => box.width > 0 && (box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1)).map(({ text }) => text)
        }))
        expect.soft(over, what).toEqual([])
        expect.soft((await readSizes(page)).filter(({ size }) => size < LEAST_SIZE - 0.05), what).toEqual([])
        expect.soft(await findPaleWords(page, what), what).toEqual([])
      }
      for (const title of ['Letter: Oskar Lind', 'Letter: Gus', 'Letter: Liv used', 'Letter: A new lock', KEY]) {
        await take(page, title)
        await look(title)
        const isLonger = await paper(page).locator('.friend-says').evaluateAll((all) => all.map((words) => {
          words.scrollTop = words.scrollHeight
          return words.scrollTop > 0
        }))
        if (isLonger.includes(true)) await look(`${title}, its last lines`)
        if (title.endsWith('Oskar Lind')) {
          await word(page, 'Block this address').click()
          await rest(page)
          await look('the question before a block')
          await page.keyboard.press('Escape')
          await rest(page)
        }
        await putBack(page)
      }
    })
  })
}
