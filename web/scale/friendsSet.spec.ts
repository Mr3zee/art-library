import { expect, type Page } from '@playwright/test'
import { findPaleWords } from './contrast.ts'
import { announced, expectStill, press, rest, test } from './room.ts'
import { goOn, stopRubberOver } from './rubber.ts'
import { heading, isHome, openHome, openWithHeldAnswers, releaseAnswer } from './visits.ts'
import { expectSolid } from './watch.ts'
import { LEAST_SIZE, readSizes } from './words.ts'

/** The television set for friends in the room of the films. It has each function of the address book, see docs/film-friends-set.md. */
const set = (page: Page) => page.locator('.friends-set')
const row = (page: Page) => set(page).getByRole('group', { name: 'Your friends', exact: true })
const cartridge = (page: Page, name: string) => set(page).locator(`[data-card][aria-label^="${name}"]`).first()
const label = (page: Page) => page.locator('.cartridge-side:not([inert])')
const leaflet = (page: Page) => page.locator('.friend-card:not([inert]):has(.leaflet-page)')
const word = (page: Page, name: string) => label(page).getByRole('button', { name, exact: true })
const onServer = (page: Page) => page.evaluate(() => window.room.friendsOnServer)
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-object') ?? document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? null)
const stateOf = (page: Page) => page.evaluate(() => {
  const set = window.room.engine.objects.friendsSet
  if (!set) throw new Error('The room has no set.')
  return { names: set.openNames, order: set.order.length, isHome: set.isHome, isChanging: set.isChanging }
})

async function openSet(page: Page, options = '', { answersFirst } = { answersFirst: true }) {
  await openHome(page, `room=films${options && `&${options}`}`)
  await toSet(page, answersFirst)
}

/** @param answersFirst the leaflet comes with its question, and it goes back without an answer */
async function toSet(page: Page, answersFirst: boolean) {
  if ((page.viewportSize()?.width ?? 0) > 500) await press(page, 'friends')
  else {
    // On a phone, the set is at the edge of the window, so the keyboard goes there.
    await page.locator('[data-object="friends"]').focus()
    await page.keyboard.press('Enter')
  }
  await expect(set(page)).toHaveAttribute('data-open', 'true')
  await rest(page)
  if (!answersFirst || (await leaflet(page).count()) === 0) return
  for (let step = 0; step < 2; step++) {
    await page.keyboard.press('Escape')
    await rest(page)
  }
  await expect(page.locator('.friend-card')).toHaveCount(0)
}

/** Brings a friend with the letter, and takes the cartridge. The same letter again goes to the next friend with it. */
async function take(page: Page, name: string) {
  await expect(async () => {
    await page.keyboard.press(name.charAt(0).toLowerCase())
    expect(await focused(page)).toMatch(new RegExp(`^${name}`))
  }).toPass()
  await rest(page)
  await cartridge(page, name).click()
  await rest(page)
  await expect(label(page)).toBeVisible()
}

async function takeNew(page: Page) {
  await page.keyboard.press('End')
  await rest(page)
  await page.locator('[data-card="new"]').click()
  await rest(page)
}

const pressWord = async (page: Page, name: string) => {
  await word(page, name).click()
  await rest(page)
}

test('a press on the set brings the reader near, and Escape brings the reader back', async ({ page }) => {
  await openSet(page)
  await expectStill(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(set(page)).toHaveCount(0)
  expect(await focused(page)).toBe('friends')
  await expectStill(page)
})

test('a press on a cartridge in the usual view brings the reader near and takes nothing', async ({ page }) => {
  // Without friends, the leaflet doesn't come by itself.
  await openHome(page, 'room=films&friends=0')
  const at = await page.evaluate(() => {
    const { engine } = window.room
    const box = engine.objects.friendsSet?.boxOf(9)
    return box && engine.project((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.max.z)
  })
  if (!at) throw new Error('The room has no set.')
  await page.mouse.click(at.x, at.y)
  await expect(set(page)).toHaveAttribute('data-open', 'true')
  await rest(page)
  await expect(label(page)).toHaveCount(0)
  await page.locator('[data-card="new"]').click()
  await expect(label(page)).toHaveCount(1)
  await rest(page)
})

test('the film room has no address book', async ({ page }) => {
  await openHome(page, 'room=films')
  await expect(page.locator('[data-object="friends"]')).toHaveCount(1)
  expect(await page.evaluate(() => 'addressBook' in window.room.engine.objects)).toBe(false)
})

test('the keyboard goes from cartridge to cartridge, and the row moves with it', async ({ page }) => {
  await openSet(page, 'friends=40&each=0')
  const first = (await stateOf(page)).names
  await page.keyboard.press('Home')
  await rest(page)
  expect(await focused(page)).toMatch(/^You/)
  // One letter, the seven friends beside it, and two more.
  for (let step = 0; step < 10; step++) await page.keyboard.press('ArrowRight')
  await rest(page)
  expect((await stateOf(page)).names).not.toEqual(first)
  await page.keyboard.press('End')
  await rest(page)
  expect(await focused(page)).toMatch(/^New friend/)
  // Each friend is in the page, also the ones in the closed half.
  await expect(set(page).locator('[data-card]')).toHaveCount(43)
  await page.keyboard.press('k')
  await rest(page)
  const name = await focused(page)
  expect(name).toMatch(/^K/)
  expect((await stateOf(page)).names).toContain(name?.split(',')[0])
})

test('the thumb wheel moves the row by one place', async ({ page }) => {
  await openSet(page, 'friends=40&each=0')
  const { names } = await stateOf(page)
  const wheel = await row(page).locator('.cartridge-button[aria-hidden]').boundingBox()
  if (!wheel) throw new Error('The set has no wheel.')
  await page.mouse.click(wheel.x + wheel.width * 0.8, wheel.y + wheel.height / 2)
  await rest(page)
  // The letter in the first place goes, and one more friend comes.
  const after = (await stateOf(page)).names
  expect(after).toHaveLength(names.length + 1)
  expect(after.slice(0, -1)).toEqual(names)
})

test('a cartridge comes to the hand, and its place gets the focus again', async ({ page }) => {
  await openSet(page)
  await take(page, 'Kim')
  await expect(label(page)).toContainText('kim@b.example')
  await expect(word(page, 'Visit')).toBeFocused()
  await expectStill(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(label(page)).toHaveCount(0)
  await expect(cartridge(page, 'Kim')).toBeFocused()
  expect((await stateOf(page)).isHome).toBe(true)
})

test('a press beside the cartridge puts it back, and the next one ends the near view', async ({ page }) => {
  await openSet(page)
  await take(page, 'Kim')
  await page.mouse.click(20, 400)
  await rest(page)
  await expect(label(page)).toHaveCount(0)
  await page.mouse.click(20, 400)
  await rest(page)
  await expect(set(page)).toHaveCount(0)
})

test('two pulls remove a friend, and the first one is forgotten when the cartridge goes back', async ({ page }) => {
  await openSet(page)
  await take(page, 'Kim')
  await pressWord(page, 'Remove')
  await expect(label(page).getByRole('alert')).toContainText('Kim')
  await expect(word(page, 'Pull again')).toBeFocused()
  await page.keyboard.press('Escape')
  await rest(page)
  expect(await onServer(page)).toContain('kim@b.example')
  await take(page, 'Kim')
  await expect(label(page).getByRole('alert')).toHaveCount(0)
  await pressWord(page, 'Remove')
  const { order } = await stateOf(page)
  await pressWord(page, 'Pull again')
  await expect.poll(() => onServer(page)).not.toContain('kim@b.example')
  await expect.poll(async () => (await stateOf(page)).order).toBe(order - 1)
  await rest(page)
  await expect(cartridge(page, 'Kim')).toHaveCount(0)
  // The neighbor has the focus, so the next key works.
  expect(await focused(page)).toMatch(/^Lee/)
})

test('a friend comes back into the row when the server refuses the end', async ({ page }) => {
  await openSet(page)
  await take(page, 'Kim')
  await pressWord(page, 'Remove')
  await page.evaluate(() => { window.room.failFriends(true) })
  await pressWord(page, 'Pull again')
  await expect(page.locator('.set-slip')).toContainText('didn’t confirm')
  await rest(page)
  await expect(cartridge(page, 'Kim')).toHaveCount(1)
  expect((await stateOf(page)).names).toContain('Kim')
  await page.evaluate(() => { window.room.failFriends(false) })
  await page.locator('.set-slip').getByRole('button', { name: 'Put away' }).click()
  await rest(page)
})

test('a blocked friend is on the leaflet, and a stroke takes the address off it', async ({ page }) => {
  await openSet(page)
  await take(page, 'Kim')
  await pressWord(page, 'Block')
  await pressWord(page, 'Pull again')
  await expect(cartridge(page, 'Kim')).toHaveCount(0)
  await page.keyboard.press('Home')
  await rest(page)
  await page.locator('[data-card="you"]').click()
  await rest(page)
  await pressWord(page, 'Not welcome')
  const strike = leaflet(page).getByRole('button', { name: 'Strike out kim@b.example' })
  await strike.click()
  await expect(strike).toHaveCount(0)
})

test('a new lock needs the word of the reader', async ({ page }) => {
  await openSet(page)
  await take(page, 'Noor')
  await expect(label(page)).toContainText('The new lock')
  await pressWord(page, 'It is right')
  await expect(label(page)).toHaveCount(0)
  await expect(cartridge(page, 'Noor')).not.toHaveAttribute('aria-label', /New lock/)
})

test('a request goes into the row in pencil, and two presses with the rubber take it back', async ({ page }) => {
  await openSet(page)
  await takeNew(page)
  await page.keyboard.type('zoe@b.example')
  await page.keyboard.press('Enter')
  await expect(word(page, 'Send the request')).toBeVisible()
  await rest(page)
  await pressWord(page, 'Send the request')
  await expect(announced(page)).toHaveText('The request to zoe@b.example is sent.')
  const sent = cartridge(page, 'Request to zoe@b.example')
  await expect(sent).toBeFocused()
  await rest(page)
  expect((await stateOf(page)).names).toContain('zoe@b.example')
  await sent.click()
  await rest(page)
  await pressWord(page, 'Rub it out')
  await pressWord(page, 'Rub it all out')
  await expect(sent).toHaveCount(0)
  await rest(page)
  expect(await page.evaluate(() => window.room.requestsOnServer)).not.toContain('zoe@b.example')
  expect((await stateOf(page)).names).not.toContain('zoe@b.example')
})

test.describe('with a clock that the test holds', () => {
  test.use({ clock: 'counted' })
  test('a press on the rubber doesn\'t reach the space behind the cartridge', async ({ page }) => {
    await openSet(page)
    // The letters fill the open row, so the request of the reader comes out with the focus.
    await cartridge(page, 'Request to ada').focus()
    await rest(page)
    await page.keyboard.press('Enter')
    await rest(page)
    const { x, y } = await stopRubberOver(page, label(page).locator('[data-first]'), () => word(page, 'Rub it out').click())
    await page.mouse.click(x, y)
    await goOn(page)
    await rest(page)
    await expect(word(page, 'Rub it all out')).toBeVisible()
    await page.keyboard.press('Escape')
    await rest(page)
    await expect(page.locator('mask[id^="rubber"]')).toHaveCount(0)
  })
})

test('an address that isn\'t one stays on the label with its reason', async ({ page }) => {
  await openSet(page)
  await takeNew(page)
  await page.keyboard.type('kim@')
  await page.keyboard.press('Enter')
  await expect(label(page).locator('.friend-note[data-problem="true"]')).not.toBeEmpty()
  await expect(label(page).getByRole('textbox')).toBeFocused()
  await rest(page)
})

test('an invite is written, stands in the row, and two pulls take it back', async ({ page }) => {
  await openSet(page)
  const links = () => page.evaluate(() => window.room.openInvitesOnServer)
  const before = await links()
  await takeNew(page)
  await pressWord(page, 'Invite')
  await pressWord(page, 'Write a link')
  await expect.poll(links).toBe(before + 1)
  await expect(label(page)).toContainText('Copy it now.')
  await page.keyboard.press('Escape')
  await rest(page)
  expect(await focused(page)).toMatch(/^Invite with the end/)
  await page.keyboard.press('Enter')
  await rest(page)
  await pressWord(page, 'Take it back')
  await pressWord(page, 'Pull again')
  await expect.poll(links).toBe(before)
  await rest(page)
})

test('a new invite has the focus also when its cartridge stands in the row at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openSet(page)
  await takeNew(page)
  await pressWord(page, 'Invite')
  await pressWord(page, 'Write a link')
  await expect(label(page)).toContainText('Copy it now.')
  await page.keyboard.press('Escape')
  await rest(page)
  expect(await focused(page)).toMatch(/^Invite with the end/)
})

test('the leaflet stands out of "You" until the reader says what friends see', async ({ page }) => {
  await openSet(page, '', { answersFirst: false })
  await expect(leaflet(page)).toContainText('Is this leaflet right for you?')
  expect((await page.evaluate(() => window.room.readSharing())).isConfirmed).toBe(false)
  await leaflet(page).getByRole('button', { name: 'It is right' }).click()
  await rest(page)
  expect((await page.evaluate(() => window.room.readSharing())).isConfirmed).toBe(true)
  for (const page_ of ['Only for you', 'Not welcome', 'What friends see']) {
    await leaflet(page).getByRole('button', { name: page_, exact: true }).click()
    await rest(page)
  }
  await page.keyboard.press('Escape')
  await rest(page)
  // The first step back folds the leaflet, and the second one puts "You" back.
  await expect(word(page, 'Copy the address')).toBeVisible()
  await expect(word(page, 'What friends see')).toBeFocused()
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(label(page)).toHaveCount(0)
  await expect(cartridge(page, 'You')).toBeFocused()
})

test('the leaflet says when the server refuses a tick', async ({ page }) => {
  await openSet(page, '', { answersFirst: false })
  await page.evaluate(() => { window.room.failNextChange() })
  await leaflet(page).getByRole('switch', { name: 'Your reviews' }).click()
  const note = leaflet(page).locator('.sharing-note')
  await expect(note).toBeVisible()
  await expect(leaflet(page).getByRole('switch', { name: 'Your reviews' })).toBeChecked()
  // The slip of the room would be behind the eye of the near view.
  await expect(page.locator('.slip')).toHaveCount(0)
  await note.getByRole('button', { name: 'Try again' }).click()
  await expect(leaflet(page).getByRole('switch', { name: 'Your reviews' })).not.toBeChecked()
  await expect(note).toHaveCount(0)
  await rest(page)
})

test('without the friends, a slip says that they don\'t come, and a second try opens the set', async ({ page }) => {
  await openHome(page, 'room=films&friendsFail=1')
  await press(page, 'friends')
  await expect(page.locator('.clasp-slip')).toContainText('Your friends don’t come at the moment.')
  await rest(page)
  await page.evaluate(() => { window.room.failFriends(false) })
  await page.locator('.clasp-slip').getByRole('button', { name: 'Try again' }).click()
  await expect(set(page)).toHaveAttribute('data-open', 'true')
  await rest(page)
})

const firstCan = (page: Page) => page.evaluate(() => {
  const can = window.room.books.find(({ area, itemId }) => area === 'bookcase' && !window.room.engine.field.bookOf(itemId)?.case)
  if (!can) throw new Error('There is no can.')
  return can.itemId
})
/** Presses one thing after the other, with no frame between them. */
const pressTogether = (page: Page, selectors: readonly string[]) => page.evaluate((selectors) => {
  for (const selector of selectors) document.querySelector<HTMLElement>(selector)?.click()
}, selectors)
const itemOf = (id: string) => `[data-item="${id}"]`
const SET = '[data-object="friends"]'

test('the set doesn\'t open while a can opens, is open, or goes back', async ({ page }) => {
  await openHome(page, 'room=films')
  const id = await firstCan(page)
  await pressTogether(page, [itemOf(id), SET])
  await expect(page.locator('.film-page')).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await pressTogether(page, [SET])
  await rest(page)
  await expect(page.locator('.film-page')).toHaveCount(1)
  await expect(set(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await pressTogether(page, [SET])
  await rest(page)
  await expect(page.locator('.film-page')).toHaveCount(0)
  await expect(set(page)).toHaveCount(0)
})

test('a can doesn\'t open while the set opens or is open', async ({ page }) => {
  await openHome(page, 'room=films')
  const id = await firstCan(page)
  await pressTogether(page, [SET])
  // The set is on its way now.
  await expect(set(page)).toHaveCount(1)
  await pressTogether(page, [itemOf(id)])
  await expect(set(page)).toHaveAttribute('data-open', 'true')
  await rest(page)
  await pressTogether(page, [itemOf(id)])
  await rest(page)
  await expect(set(page)).toHaveCount(1)
  expect(await page.evaluate(() => window.room.engine.pulled.awayId)).toBeNull()
})

test('friends that come late don\'t open the set over a can', async ({ page }) => {
  await openHome(page, 'room=films&friendsFail=1')
  await press(page, 'friends')
  await expect(page.locator('.clasp-slip')).toBeVisible()
  await pressTogether(page, [itemOf(await firstCan(page))])
  await expect(page.locator('.film-page')).toHaveAttribute('data-ready', 'true')
  await expect(page.locator('.clasp-slip')).toHaveCount(0)
  await page.evaluate(() => {
    window.room.failFriends(false)
    window.room.askForLetters()
  })
  await rest(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await expect.poll(async () => (await stateOf(page)).order).toBeGreaterThan(0)
  await expect(set(page)).toHaveCount(0)
})

test('late friends come into the rack one after the other', async ({ page }) => {
  await openHome(page, 'room=films&friendsFail=1')
  // Letters of the server itself don't need the friends.
  const letters = (await stateOf(page)).order
  expect(letters).toBe(3)
  await page.evaluate(() => {
    window.room.failFriends(false)
    window.room.askForLetters()
  })
  await expect.poll(async () => (await stateOf(page)).isChanging).toBe(true)
  // The complete row at once would be a pop.
  expect((await stateOf(page)).order).toBeLessThan(6)
  await rest(page)
  expect((await stateOf(page)).order).toBeGreaterThan(20)
  await expectStill(page)
})

test('the reader learns that the friends can be out of date', async ({ page }) => {
  await openSet(page)
  await page.evaluate(() => {
    window.room.failFriends(true)
    window.room.askForLetters()
  })
  await expect(page.locator('.set-slip')).toContainText('This list can be out of date.')
  await rest(page)
  await page.locator('.set-slip').getByRole('button', { name: 'Put away' }).click()
  await rest(page)
  await expect(page.locator('.set-slip')).toHaveCount(0)
})

test('without friends, "You" and "+ New" stand in the rack', async ({ page }) => {
  await openHome(page, 'room=films&friends=0')
  await toSet(page, false)
  await expect(set(page).locator('[data-card]')).toHaveCount(2)
  expect((await stateOf(page)).names).toEqual([])
})

test('without contact to other libraries, "+ New" says who can get a request', async ({ page }) => {
  await openSet(page, 'contact=off')
  await takeNew(page)
  await expect(label(page)).toContainText('This library has no contact with other libraries.')
})

test('the set shows the wait of a visit, and then the door opens to the room of the friend', async ({ page }) => {
  await openWithHeldAnswers(page, 'room=films&each=0&friends=1')
  await toSet(page, true)
  const name = (await stateOf(page)).names[0] ?? ''
  await take(page, name)
  await word(page, 'Visit').click()
  await expect(label(page)).toHaveCount(0)
  await expect(page.locator('.door-card')).not.toBeInViewport()
  await releaseAnswer(page)
  await expect(async () => {
    await page.evaluate(() => (window as unknown as { releaseAnswer: () => number }).releaseAnswer())
    await expect(heading(page, name)).toHaveCount(1, { timeout: 500 })
  }).toPass()
  await rest(page)
  await page.keyboard.press('Escape')
  await isHome(page)
  await rest(page)
  expect((await stateOf(page)).isHome).toBe(true)
})

test('a refused visit shows the reason on the glass, and the cartridge can knock again', async ({ page }) => {
  await openSet(page)
  await take(page, 'Lee')
  await word(page, 'Visit').click()
  const knock = page.getByRole('button', { name: 'Knock again at Lee' })
  await expect(knock).toBeFocused()
  await rest(page)
  await expect(page.locator('.door-card')).not.toBeInViewport()
  await expect(announced(page)).not.toBeEmpty()
  await expectStill(page)
  await knock.click()
  await expect(knock).toBeFocused()
  await rest(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(cartridge(page, 'Lee')).toBeFocused()
  expect((await stateOf(page)).isHome).toBe(true)
})

test('Escape during the wait brings the cartridge back', async ({ page }) => {
  await openWithHeldAnswers(page, 'room=films')
  await toSet(page, true)
  await take(page, 'Kim')
  await word(page, 'Visit').click()
  await expect(label(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await stateOf(page)).isHome).toBe(true)
  await rest(page)
  await expect(cartridge(page, 'Kim')).toBeFocused()
})

test('no cartridge passes through another thing', async ({ page }) => {
  test.slow()
  await openSet(page)
  await expectSolid(page, 'out of the row and back', async () => {
    await take(page, 'Kim')
    await page.keyboard.press('Escape')
    await rest(page)
  })
  await expectSolid(page, 'into the slot and out by a half', async () => {
    await take(page, 'Lee')
    await word(page, 'Visit').click()
    await expect(page.getByRole('button', { name: 'Knock again at Lee' })).toBeFocused()
    await rest(page)
  })
  await expectSolid(page, 'from the slot to the row', async () => {
    await page.keyboard.press('Escape')
    await rest(page)
  })
  await expectSolid(page, 'the row goes to its end and back', async () => {
    for (const key of ['End', 'Home']) {
      await page.keyboard.press(key)
      await rest(page)
    }
  })
  await expectSolid(page, 'the blank goes into the closed half', async () => {
    // The friends to the left of it make room at the first opening.
    await page.keyboard.press('n')
    await rest(page)
    await cartridge(page, 'Request to nobody').click()
    await rest(page)
    await pressWord(page, 'Rub it out')
    await pressWord(page, 'Rub it all out')
    await rest(page)
  })
})

for (const [name, size] of Object.entries({ 'a wide window': { width: 1440, height: 900 }, 'a phone': { width: 390, height: 844 }, 'a low window': { width: 844, height: 390 } })) {
  test.describe(name, () => {
    test.use({ viewport: size })

    test('no word leaves its label, by day and at night', async ({ page }) => {
      test.slow()
      await openSet(page, 'hidden=2')
      const look = async (what: string) => {
        const over = await page.locator('.cartridge-side').evaluateAll((all) => all.flatMap((side) => {
          const edge = side.getBoundingClientRect()
          return [...side.querySelectorAll('p, button, input, label')].map((each) => ({ text: each.textContent, box: each.getBoundingClientRect() }))
            .filter(({ box }) => box.width > 0 && (box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1)).map(({ text }) => text)
        }))
        expect(over, what).toEqual([])
        const small = (await readSizes(page)).filter(({ size }) => size < LEAST_SIZE)
        expect(small, what).toEqual([])
      }
      const walk = async (light: string) => {
        for (const friend of ['Kim', 'Noor', 'Ron']) {
          await take(page, friend)
          await look(`${friend}, ${light}`)
          expect(await findPaleWords(page, `${friend}, ${light}`), `${friend}, ${light}`).toEqual([])
          await page.keyboard.press('Escape')
          await rest(page)
        }
        await takeNew(page)
        await look(`+ New, ${light}`)
        await page.keyboard.press('Escape')
        await rest(page)
      }
      await walk('by day')
      await page.keyboard.press('Escape')
      await rest(page)
      // On a phone, the lamp is out of the window now, so the keyboard goes there.
      await page.locator('[data-object="lamp"]').focus()
      await page.keyboard.press('Enter')
      await expect.poll(() => page.evaluate(() => window.room.isLampOn)).toBe(false)
      await rest(page)
      await toSet(page, true)
      await walk('at night')
    })
  })
}

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('a finger draws the narrow view to "+ New", and a short press takes it', async ({ page }) => {
    await openSet(page)
    const blank = page.locator('[data-card="new"]')
    const isInView = async () => {
      const box = await blank.boundingBox()
      return box !== null && box.x >= 0 && box.x + box.width <= 390
    }
    expect(await isInView()).toBe(false)
    await page.mouse.move(340, 200)
    await page.mouse.down()
    await page.mouse.move(40, 200, { steps: 8 })
    await page.mouse.up()
    await rest(page)
    if (!(await isInView())) {
      await page.mouse.move(340, 200)
      await page.mouse.down()
      await page.mouse.move(40, 200, { steps: 8 })
      await page.mouse.up()
      await rest(page)
    }
    expect(await isInView()).toBe(true)
    await blank.click()
    await rest(page)
    await expect(label(page).getByRole('textbox')).toBeFocused()
  })
})
