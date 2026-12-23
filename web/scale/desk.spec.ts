import { expect, type Page } from '@playwright/test'
import type { DeskProbe } from '../src/world/deskHook.ts'
import { ALONE, announced, expectStill, NIGHTLY, objectOf, open, openBook, press, rest, test, WINDOWS } from './room.ts'

declare global {
  interface Window {
    desk: DeskProbe
  }
}

const PASSWORD = 'art-library-demo'
const card = (page: Page) => page.locator('.reader-card')
const note = (page: Page) => page.locator('.card-note')
const line = (page: Page, name: string) => card(page).getByLabel(name, { exact: true })
const word = (page: Page, name: string) => card(page).getByRole('button', { name })

/** The front desk without a session. */
async function arrive(page: Page, query = 'signedOut=1') {
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  await page.goto(`/?${query}`)
  await page.waitForFunction(() => 'desk' in window)
  await page.evaluate(() => document.fonts.ready)
  await expect(card(page)).toBeVisible()
  await rest(page)
}

async function handIn(page: Page, name: string, password: string) {
  await line(page, 'User name').fill(name)
  await line(page, 'Password').fill(password)
  await page.keyboard.press('Enter')
}

const openLibrary = async (page: Page) => {
  await expect.poll(() => page.evaluate(() => !window.desk.isAway && window.room.books.length > 0 && !window.desk.isMoving)).toBe(true)
  await rest(page)
}
const isClosed = (page: Page) => expect.poll(() => page.evaluate(() => window.desk.isAway && window.room.books.length === 0 && !window.desk.isMoving)).toBe(true)

/** The papers on the desk that aren't at the place of the 3D card, that leave the window, or that have a control or a word outside. */
const findLoose = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = []
    const { left, right, top, bottom } = window.desk.cardOnWindow
    const paper = document.querySelector('.reader-card')?.getBoundingClientRect()
    if (!paper) return ['There is no card.']
    for (const [name, a, b] of [['left', left, paper.left], ['right', right, paper.right], ['top', top, paper.top], ['bottom', bottom, paper.bottom]] as const) {
      if (Math.abs(a - b) > 1.5) problems.push(`The words are ${String(Math.round(a - b))} px away from the card at the ${name}.`)
    }
    if (paper.left < 0 || paper.top < 0 || paper.right > window.innerWidth || paper.bottom > window.innerHeight) problems.push('The card leaves the window.')
    for (const element of document.querySelectorAll<HTMLElement>('button, input, a, .reader-card *')) {
      const style = getComputedStyle(element)
      if (element.closest('.mirror, .visually-hidden, .drawer-list') || style.visibility === 'hidden') continue
      const box = element.getBoundingClientRect()
      if (box.width === 0) continue
      const text = element.textContent.slice(0, 30)
      if (box.left < paper.left - 1 || box.right > paper.right + 1 || box.top < paper.top - 1 || box.bottom > paper.bottom + 1) problems.push(`${element.tagName} "${text}" is outside the card.`)
      if (element.scrollHeight > element.clientHeight + 3 && element.classList.contains('card-note')) problems.push(`"${text}" is cut off.`)
    }
    return problems
  })

/** Records the moving parts of the desk in each frame until `stop`. */
const watchParts = (page: Page) =>
  page.evaluate(() => {
    const samples: DeskProbe['parts'][] = []
    let isOn = true
    const look = () => {
      samples.push(window.desk.parts)
      if (isOn) requestAnimationFrame(look)
    }
    look()
    Object.assign(window, { stopParts: () => { isOn = false; return samples } })
  })
/** The desk top is from Y -12 to 0 and ends at Z 200. The slot is 206 mm wide and 3.4 mm deep. */
const findCrossings = async (page: Page) => {
  const samples = await page.evaluate(() => (Reflect.get(window, 'stopParts') as () => DeskProbe['parts'][])())
  const problems = new Set<string>()
  for (const { card, drawer, cap, turn } of samples) {
    if (turn !== 0 && (card.min[1] ?? 0) < 1.5) problems.add('The card turns in the slot.')
    if ((card.min[1] ?? 0) < 0 && ((card.max[2] ?? 0) > 1.7 || (card.min[2] ?? 0) < -1.7)) problems.add('The card is in the desk top.')
    if ((cap.max[1] ?? 0) > -12 && (cap.min[2] ?? 0) < 200) problems.add('The cap is in the desk top.')
    if ((drawer.max[1] ?? 0) > -12 && (drawer.min[2] ?? 0) + 340 < 200) problems.add('The drawer is in the desk top.')
    const isBeside = (cap.min[0] ?? 0) > -118 + 17
    const isAbove = (cap.min[1] ?? 0) > -42 + 19
    const isOn = Math.abs(((cap.min[0] ?? 0) + (cap.max[0] ?? 0)) / 2 + 118) < 0.6
    if (!isBeside && !isAbove && !isOn) problems.add('The cap goes through the bell.')
  }
  return { frames: samples.length, problems: [...problems] }
}

test('without a session, the reader is at the desk with an empty card, and the bookcase is empty', async ({ page }) => {
  await arrive(page)
  expect(await page.evaluate(() => [window.room.books.length, window.desk.isAway])).toEqual([0, true])
  await expect(line(page, 'User name')).toBeFocused()
  await expect(announced(page)).toHaveText('You are at the front desk. Fill in your reader’s card.')
  expect(await findLoose(page)).toEqual([])
  // A password manager needs these attributes.
  expect(await page.evaluate(() => [...document.querySelectorAll('.reader-card input')].map((each) => [each.getAttribute('type'), each.getAttribute('autocomplete')].join()))).toEqual(['text,username', 'password,current-password'])
  await expect(page.locator('.mirror section')).toHaveCount(0)
  await expectStill(page)
})

test('the keyboard hands in the card, and the library opens', { tag: ALONE }, async ({ page }) => {
  await arrive(page)
  await watchParts(page)
  await page.keyboard.type('reader')
  await page.keyboard.press('Tab')
  await expect(line(page, 'Password')).toBeFocused()
  await page.keyboard.type(PASSWORD)
  // The password is only in its field.
  expect(await page.evaluate((secret) => document.documentElement.outerHTML.replaceAll(`: reader, ${secret}`, '').includes(secret) || JSON.stringify([window.desk.parts, window.desk.cardOnWindow]).includes(secret), PASSWORD)).toBe(false)
  await page.keyboard.press('Enter')
  await openLibrary(page)
  const { frames, problems } = await findCrossings(page)
  expect(frames).toBeGreaterThan(10)
  expect(problems).toEqual([])
  await expect(announced(page)).toHaveText('Welcome, Demo Reader. The library opens.')
  await expect(card(page)).toContainText('Demo Reader')
  expect(await page.evaluate(() => window.room.isLampOn)).toBe(true)
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  // The lowered card is below the drawers of the bookcase.
  const drawers = await page.evaluate(() => Math.max(...window.room.bays.map((bay) => bay.bottom)))
  expect(await page.evaluate(() => window.desk.cardOnWindow.top)).toBeGreaterThan(drawers)
  await expectStill(page)
})

test('the card says why the desk refuses it', async ({ page }) => {
  await arrive(page)
  await page.keyboard.press('Enter')
  await expect(note(page)).toHaveText('Write your user name.')
  await handIn(page, 'reader', 'not-this-one')
  await expect(note(page)).toHaveText('The user name or the password is wrong.')
  await rest(page)
  await expect(line(page, 'Password')).toBeFocused()
  await expect(line(page, 'Password')).toHaveValue('')
  await expect(announced(page)).toHaveText('The user name or the password is wrong.')
  expect(await findLoose(page)).toEqual([])
  for (const [status, code, text] of [
    [429, 'TOO_MANY_REQUESTS', 'Too many attempts. Wait 15 minutes, then try again.'],
    [503, 'SERVICE_UNAVAILABLE', 'The service isn\'t available now. Try again later.'],
    [null, null, 'The server doesn\'t answer. Check the connection.'],
  ] as const) {
    await page.evaluate(([status, code]) => { window.desk.failNextEntry(status, code) }, [status, code] as const)
    await handIn(page, 'reader', PASSWORD)
    await expect(note(page)).toHaveText(text)
    await rest(page)
    expect(await findLoose(page)).toEqual([])
    // The reader tries again without writing everything again.
    await expect(line(page, 'User name')).toHaveValue('reader')
  }
  await expectStill(page)
})

test('a new reader turns the card, fills it in, and gets an empty library', async ({ page }) => {
  await arrive(page)
  await watchParts(page)
  await word(page, 'I am new here').click()
  await expect(line(page, 'Your name')).toBeVisible()
  await rest(page)
  expect((await findCrossings(page)).problems).toEqual([])
  expect(await page.evaluate(() => document.querySelector('.reader-card input[type=password]')?.getAttribute('autocomplete'))).toBe('new-password')
  await expect(line(page, 'User name')).toBeFocused()
  const fill = async (userName: string) => {
    await line(page, 'User name').fill(userName)
    await line(page, 'Your name').fill('Ann Other')
    await line(page, 'Password').fill('a long new password')
    await word(page, 'Hand in the card').click()
  }
  await fill('reader')
  await expect(note(page)).toHaveText('Another reader has this user name.')
  await rest(page)
  await expect(line(page, 'User name')).toBeFocused()
  await page.evaluate(() => { window.desk.failNextEntry(429, 'TOO_MANY_REQUESTS') })
  await fill('ann')
  await expect(note(page)).toHaveText('Too many attempts. Wait an hour, then try again.')
  await rest(page)
  await page.evaluate(() => { window.desk.failNextEntry(null, null) })
  await fill('ann')
  await expect(note(page)).toHaveText('The server didn\'t confirm your account. Try to sign in before you register again.')
  await rest(page)
  expect(await findLoose(page)).toEqual([])
  await fill('ann')
  await expect.poll(() => page.evaluate(() => !window.desk.isAway)).toBe(true)
  await rest(page)
  await expect(card(page)).toContainText('Ann Other')
  await expectStill(page)
})

test('a library can ask for an invite, or have no place for new readers', { tag: NIGHTLY }, async ({ page }) => {
  await arrive(page, 'signedOut=1&registration=INVITE')
  await word(page, 'I am new here').click()
  await expect(line(page, 'Invite')).toBeVisible()
  await rest(page)
  await line(page, 'User name').fill('ann')
  await line(page, 'Your name').fill('Ann Other')
  await line(page, 'Password').fill('a long new password')
  await line(page, 'Invite').fill('NOT-A-CODE')
  await page.keyboard.press('Enter')
  await expect(note(page)).toHaveText('The invite code isn\'t valid. Ask for a new one.')
  await rest(page)
  await expect(line(page, 'Invite')).toBeFocused()
  expect(await findLoose(page)).toEqual([])
  await arrive(page, 'signedOut=1&registration=CLOSED')
  await expect(card(page)).toContainText('No new readers here')
  await expect(word(page, 'I am new here')).toHaveCount(0)
})

test('the first card of a new library belongs to the reader with the keys', async ({ page }) => {
  await arrive(page, 'firstRun=1')
  await expect(note(page)).toHaveText('The first card of this library. Its reader keeps the keys.')
  await expect(word(page, 'I have a card')).toHaveCount(0)
  expect(await findLoose(page)).toEqual([])
  await line(page, 'User name').fill('ann')
  await line(page, 'Your name').fill('Ann Other')
  await line(page, 'Password').fill('a long new password')
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => !window.desk.isAway)).toBe(true)
  await rest(page)
  await press(page, 'desk-card')
  await expect(card(page)).toContainText('Keeps the keys')
})

test('the reader changes the card, writes an invite, and leaves', async ({ page }) => {
  await open(page, 0)
  await watchParts(page)
  await press(page, 'desk-card')
  await expect(word(page, 'Another name')).toBeVisible()
  await rest(page)
  expect(await findLoose(page)).toEqual([])
  await word(page, 'Invite a reader').click()
  await expect(page.locator('.card-code')).toHaveText(/^INVITE\d+$/)
  await expect(announced(page)).toHaveText(/The invite code is INVITE\d+\./)
  await word(page, 'Another name').click()
  await expect(line(page, 'Your name')).toBeFocused()
  await rest(page)
  await page.keyboard.type('Ann Other')
  await page.keyboard.press('Enter')
  await expect(note(page)).toHaveText('Your name is changed.')
  await rest(page)
  await word(page, 'New password').click()
  await expect(line(page, 'Old password')).toBeVisible()
  await rest(page)
  await line(page, 'Old password').fill('not-this-one')
  await line(page, 'New password').fill('a long new password')
  await page.keyboard.press('Enter')
  await expect(note(page)).toHaveText('The current password is wrong.')
  await rest(page)
  expect(await findLoose(page)).toEqual([])
  // Escape goes back one step after the other.
  await page.keyboard.press('Escape')
  await expect(word(page, 'Another name')).toBeVisible()
  await rest(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(page.locator('[data-object="desk-card"]')).toBeFocused()
  await expect(page.locator('[data-object="desk-card"]')).toContainText('Ann Other')
  await page.keyboard.press('Enter')
  await expect(word(page, 'Take the card and leave')).toBeVisible()
  await rest(page)
  await word(page, 'Take the card and leave').click()
  await isClosed(page)
  await rest(page)
  expect((await findCrossings(page)).problems).toEqual([])
  await expect(line(page, 'User name')).toBeFocused()
  await expect(line(page, 'User name')).toHaveValue('')
  await expect(page.locator('.mirror section')).toHaveCount(0)
  await expectStill(page)
})

test('a click into the room puts the card back', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const top = await page.evaluate(() => window.desk.cardOnWindow.top)
  await press(page, 'desk-card')
  await rest(page)
  expect(await page.evaluate(() => window.desk.cardOnWindow.top)).toBeLessThan(top - 100)
  await page.mouse.click(60, 200)
  await rest(page)
  expect(await page.evaluate(() => window.desk.cardOnWindow.top)).toBeCloseTo(top, 0)
  expect(await page.evaluate(() => document.querySelector('.page') === null)).toBe(true)
})

test('the session ends while a book is open: the book goes back first, and the same reader continues', async ({ page }) => {
  await open(page, 0)
  await openBook(page, 'The Hobbit')
  await page.evaluate(() => {
    window.desk.endSession()
    const seen: boolean[] = []
    Object.assign(window, { raisedTooEarly: seen })
    const look = () => {
      if (document.querySelector('.page') && window.desk.parts.card.min[1] !== undefined && window.desk.parts.card.min[1] > -60) seen.push(true)
      requestAnimationFrame(look)
    }
    look()
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await isClosed(page)
  await rest(page)
  expect(await page.evaluate(() => Reflect.get(window, 'raisedTooEarly') as boolean[])).toEqual([])
  await expect(note(page)).toHaveText('Your card has run out. Hand it in again.')
  await expect(line(page, 'User name')).toHaveValue('reader')
  await expect(line(page, 'Password')).toBeFocused()
  await page.keyboard.type(PASSWORD)
  await page.keyboard.press('Enter')
  await openLibrary(page)
})

test('quick hands never push one part of the desk through another one', { tag: ALONE }, async ({ page }) => {
  await open(page, 0)
  await watchParts(page)
  const click = (selector: string, text = '') => page.locator(selector, { hasText: text }).first().dispatchEvent('click')
  await click('[data-object="desk-card"]')
  await click('.reader-card button', 'Another name')
  await expect(line(page, 'Your name')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.desk.parts.turn !== 0)
  await page.keyboard.press('Escape')
  await rest(page)
  await click('[data-object="desk-drawer"]')
  await click('[data-object="desk-bell"]')
  await rest(page)
  await click('[data-object="desk-bell"]')
  // The cap is in the air.
  await page.waitForFunction(() => (window.desk.parts.cap.min[1] ?? 0) > -36)
  await page.keyboard.press('Escape')
  await rest(page)
  expect((await findCrossings(page)).problems).toEqual([])
  await expectStill(page)
})

test('the drawer has the bell and the slide, and the next visit remembers them', { tag: ALONE }, async ({ page }) => {
  await open(page, 0)
  await watchParts(page)
  const audio = () => page.evaluate(() => (Reflect.get(window, 'audioContexts') as AudioContext[]).map((context) => context.state))
  await page.locator('[data-object="desk-drawer"]').focus()
  await page.keyboard.press('Enter')
  await rest(page)
  const bell = page.locator('[data-object="desk-bell"]')
  await expect(bell).toBeChecked()
  await press(page, 'desk-bell')
  await expect(bell).not.toBeChecked()
  await expect.poll(async () => (await audio()).every((state) => state === 'closed')).toBe(true)
  // The drawer waits until the cap is on the bell.
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(page.locator('[data-object="desk-drawer"]')).toBeFocused()
  await page.keyboard.press('Enter')
  await rest(page)
  await page.locator('[data-object="desk-slide"]').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
  await expect(page.locator('.drawer-list [data-chosen=true]')).toHaveText('Calm')
  await rest(page)
  const { frames, problems } = await findCrossings(page)
  expect(frames).toBeGreaterThan(20)
  expect(problems).toEqual([])
  await expectStill(page)
  await page.reload()
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await rest(page)
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
  await page.locator('[data-object="desk-drawer"]').focus()
  await page.keyboard.press('Enter')
  await expect(bell).not.toBeChecked()
  await rest(page)
  await bell.focus()
  await page.keyboard.press('Enter')
  await expect(bell).toBeChecked()
  await expect.poll(async () => (await audio()).includes('running')).toBe(true)
  await page.locator('.drawer-list button', { hasText: 'Lively' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
})

test('the choice of the drawer is stronger than the setting of the device', { tag: NIGHTLY }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, 0)
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
  // The visible part of the desk top, beside the card.
  const { left, bottom } = await page.evaluate(() => window.desk.cardOnWindow)
  await page.mouse.click(left - 60, Math.min(bottom, 650) - 6)
  await rest(page)
  await page.locator('.drawer-list button', { hasText: 'Lively' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
})

test('the card and everything in the drawer are in each window', async ({ page }) => {
  await open(page, 0)
  await press(page, 'desk-card')
  for (const [width, height] of [...WINDOWS, [820, 600], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const name = `${String(width)}x${String(height)}`
    expect(await findLoose(page), name).toEqual([])
    await page.locator('[data-object="desk-drawer"]').focus()
    await page.keyboard.press('Enter')
    await rest(page)
    for (const thing of ['desk-bell', 'desk-slide']) {
      const { left, right, top, bottom } = await objectOf(page, thing)
      expect(left >= -8 && right <= width + 8 && top >= 0 && bottom <= height, `${name}: ${thing} is outside.`).toBe(true)
    }
    const list = await page.evaluate(() => {
      const box = document.querySelector('.drawer-list')?.getBoundingClientRect()
      const words = [...document.querySelectorAll('.drawer-list *')].filter((each) => each.scrollWidth > each.clientWidth + 1 && each.clientWidth > 0)
      return { isInside: !!box && box.left >= 0 && box.right <= window.innerWidth && box.top >= 0 && box.bottom <= window.innerHeight, cut: words.map((each) => each.textContent) }
    })
    expect(list, name).toEqual({ isInside: true, cut: [] })
    await page.keyboard.press('Escape')
    await rest(page)
  }
})
