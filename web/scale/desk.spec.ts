import { expect, type Locator, type Page } from '@playwright/test'
import type { DeskProbe } from '../src/world/deskHook.ts'
import { announced, expectStill, failMove, focusFrame, labelOf, lift, NIGHTLY, objectOf, open, openBook, pass, press, rest, slip, someBook, test, WINDOWS } from './room.ts'

declare global {
  interface Window {
    desk: DeskProbe
  }
}

const PASSWORD = 'art-library-demo'
/** The card in front, that the reader writes on. */
const card = (page: Page) => page.locator('.reader-card:not(.card-behind)')
const note = (page: Page) => card(page).locator('.card-note')
const line = (page: Page, name: string) => card(page).getByLabel(name, { exact: true })
const word = (page: Page, name: string) => card(page).getByRole('button', { name })
/** The title of the card behind the front one. */
const behind = (page: Page) => page.locator('.card-behind .card-tab')

/** The front desk without a session. */
async function arrive(page: Page, query = 'signedOut=1') {
  await page.goto(`/?${query}`)
  await page.waitForFunction(() => 'desk' in window)
  await page.evaluate(() => document.fonts.ready)
  await expect(card(page)).toBeVisible()
  await rest(page)
}

async function fillIn(page: Page, name: string, password: string) {
  await line(page, 'User name').fill(name)
  await line(page, 'Password').fill(password)
}

async function handIn(page: Page, name: string, password: string) {
  await fillIn(page, name, password)
  await page.keyboard.press('Enter')
}

async function ringBell(page: Page) {
  await press(page, 'desk-call')
  await rest(page)
}

/** The server ends the session, and the page asks for it. */
const endSession = (page: Page) =>
  page.evaluate(() => {
    window.desk.endSession()
    document.dispatchEvent(new Event('visibilitychange'))
  })

/** Moves the front card with the mouse, from a place without a line. @param distance down in CSS pixels */
async function dragCard(page: Page, distance: number, isReleased = true) {
  const { left, top } = await page.evaluate(() => window.desk.cardOnWindow)
  const [x, y] = [left + 6, top + 90]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + distance, { steps: 6 })
  if (isReleased) await page.mouse.up()
}

/** A press on the right end of the slide. */
async function pressLively(page: Page) {
  const { right, y } = await objectOf(page, 'desk-slide')
  await page.mouse.click(right - 40, y)
}

const openLibrary = async (page: Page) => {
  await expect.poll(() => page.evaluate(() => !window.desk.isAway && window.room.books.length > 0 && !window.desk.isMoving)).toBe(true)
  await rest(page)
}
const isClosed = (page: Page) => expect.poll(() => page.evaluate(() => window.desk.isAway && window.room.books.length === 0 && !window.desk.isMoving)).toBe(true)

/** The words that a reader sees on the papers in front of the room, also when a click doesn't reach them. */
const readWords = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.paper')].flatMap((paper) => {
      const { visibility, clipPath } = getComputedStyle(paper)
      return visibility === 'hidden' || paper.dataset['gone'] === 'true' ? [] : [`${paper.className} ${paper.textContent} ${[...paper.querySelectorAll('input')].map((each) => each.value).join()} ${clipPath}`]
    }),
  )

/** The cards on the desk that aren't at the place of the 3D card, that leave the window, or that have a control or a word outside. */
const findLoose = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = []
    const { left, right, top, bottom } = window.desk.cardOnWindow
    const slot = window.desk.slotLine
    const paper = document.querySelector('.reader-card:not(.card-behind)')?.getBoundingClientRect()
    if (!paper || slot === null) return ['There is no card.']
    for (const [name, a, b] of [['left', left, paper.left], ['right', right, paper.right], ['top', top, paper.top], ['bottom', bottom, paper.bottom]] as const) {
      if (Math.abs(a - b) > 2) problems.push(`The words are ${String(Math.round(a - b))} px away from the card at the ${name}.`)
    }
    if (paper.left < 0 || paper.top < 0 || paper.right > window.innerWidth || slot > window.innerHeight) problems.push('The card leaves the window.')
    for (const element of document.querySelectorAll<HTMLElement>('button, input, a, .reader-card:not(.card-behind) *')) {
      const style = getComputedStyle(element)
      if (element.closest('.mirror, .visually-hidden, .drawer-list, .card-behind, .card-rules') || style.visibility === 'hidden') continue
      const box = element.getBoundingClientRect()
      if (box.width === 0) continue
      const text = element.textContent.slice(0, 30)
      if (box.left < paper.left - 1 || box.right > paper.right + 1 || box.top < paper.top - 1) problems.push(`${element.tagName} "${text}" is outside the card.`)
      if (box.bottom > slot && !element.matches('form, .card-side')) problems.push(`${element.tagName} "${text}" is in the slot.`)
      if (element.scrollHeight > element.clientHeight + 3 && element.classList.contains('card-note')) problems.push(`"${text}" is cut off.`)
    }
    return problems
  })

/** The texts that are smaller than 12 CSS pixels on the window. */
const findSmall = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.desk-paper *')].flatMap((element) => {
      const paper = element.closest<HTMLElement>('.desk-paper')
      const hasText = element.tagName === 'INPUT' || [...element.childNodes].some((each) => each.nodeType === Node.TEXT_NODE && each.textContent?.trim())
      if (!paper || !hasText || paper.inert || element.closest('.visually-hidden, .card-tab') || getComputedStyle(element).opacity === '0') return []
      const size = (parseFloat(getComputedStyle(element).fontSize) * paper.getBoundingClientRect().width) / paper.offsetWidth
      return size >= 11.95 ? [] : [`${size.toFixed(1)} px: ${element.textContent.slice(0, 30)}`]
    }),
  )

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
/** The desk top is from Y -12 to 0 and ends at Z 200. The slot is 206 mm wide and 9.2 mm deep. */
const findCrossings = async (page: Page) => {
  const samples = await page.evaluate(() => (Reflect.get(window, 'stopParts') as () => DeskProbe['parts'][])())
  const problems = new Set<string>()
  for (const { cards, drawer, cap } of samples) {
    const { reader, new: blank } = cards
    for (const each of [reader, blank]) {
      // The lean of the card moves its lower end by less than a millimeter in the slot.
      if (each.isThere && each.bottom < 0 && Math.abs(each.z) + each.thickness / 2 + 0.8 > 4.6) problems.add('A card is in the desk top.')
    }
    const areSideBySide = Math.abs(reader.z - blank.z) >= reader.thickness
    if (reader.isThere && blank.isThere && !areSideBySide && reader.bottom < blank.top && blank.bottom < reader.top) problems.add('A card goes through the other one.')
    if (cap.max[1] > -12 && cap.min[2] < 200) problems.add('The cap is in the desk top.')
    if (drawer.max[1] > -12 && drawer.min[2] + 340 < 200) problems.add('The drawer is in the desk top.')
    const isBeside = cap.min[0] > -118 + 17
    const isAbove = cap.min[1] > -42 + 19
    const isOn = Math.abs((cap.min[0] + cap.max[0]) / 2 + 118) < 3
    if (!isBeside && !isAbove && !isOn) problems.add('The cap goes through the bell.')
  }
  return { frames: samples.length, problems: [...problems] }
}

test('without a session, the reader is at the desk with an empty card, and the bookcase is empty', async ({ page }) => {
  await arrive(page)
  expect(await page.evaluate(() => [window.room.books.length, window.desk.isAway])).toEqual([0, true])
  await expect(line(page, 'User name')).toBeFocused()
  await expect(announced(page)).toHaveText('You are at the front desk. Fill in your reader’s card.')
  await expect(behind(page)).toHaveText('New reader: pull the blank card forward')
  expect(await findLoose(page)).toEqual([])
  expect(await findSmall(page)).toEqual([])
  // A password manager needs these attributes.
  expect(await page.evaluate(() => [...document.querySelectorAll('.reader-card input')].map((each) => [each.getAttribute('type'), each.getAttribute('autocomplete')].join()))).toEqual(['text,username', 'password,current-password'])
  await expect(page.locator('.mirror section')).toHaveCount(0)
  await expectStill(page)
})

test('the keyboard hands in the card, and the library opens without the desk', async ({ page }) => {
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
  expect(await page.evaluate(() => window.room.isLampOn)).toBe(true)
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  expect(await page.evaluate(() => window.desk.slotLine)).toBeNull()
  expect(await readWords(page)).toEqual([])
  await expectStill(page)
})

test('the hand pushes the card into the slot, in three ways', async ({ page }) => {
  await arrive(page)
  await fillIn(page, 'reader', 'not-this-one')
  const isRefused = async () => {
    // Each refusal takes the password from the card.
    await expect(line(page, 'Password')).toHaveValue('')
    await expect(note(page)).toHaveText('The user name or the password is wrong.')
    await rest(page)
    await line(page, 'Password').fill('not-this-one')
  }
  // A small move of the hand does nothing.
  await dragCard(page, 12)
  await rest(page)
  await expect(note(page)).toHaveText(/^To look around/)
  await press(page, 'desk-slot')
  await isRefused()
  await dragCard(page, 60)
  await isRefused()
  const { left, top } = await page.evaluate(() => window.desk.cardOnWindow)
  await page.mouse.click(left + 40, top + 7)
  await isRefused()
  // Without a session, the desk holds the card.
  await dragCard(page, -120, false)
  await rest(page)
  expect(top - (await page.evaluate(() => window.desk.cardOnWindow.top))).toBeLessThan(14)
  await page.mouse.up()
  await rest(page)
  await expect(card(page)).toBeVisible()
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
  // A stranger must not learn which names exist.
  await handIn(page, 'nobody-has-this', 'not-this-one')
  await expect(line(page, 'Password')).toHaveValue('')
  await expect(note(page)).toHaveText('The user name or the password is wrong.')
  await rest(page)
  for (const [status, code, text] of [
    [429, 'TOO_MANY_REQUESTS', 'Too many attempts. Wait 15 minutes, then try again.'],
    [503, 'SERVICE_UNAVAILABLE', 'The library doesn\'t answer. Try again later.'],
    [null, null, 'The library doesn\'t answer. Check the connection.'],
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

test('a new reader pulls the blank card forward, fills it in, and gets an empty library', async ({ page }) => {
  await arrive(page)
  await watchParts(page)
  await line(page, 'User name').fill('ann')
  await behind(page).click()
  await expect(line(page, 'Your name')).toBeVisible()
  await expect(line(page, 'User name')).toHaveValue('ann')
  // The hand changes its mind while the cards are on their way.
  await page.waitForFunction(() => window.desk.parts.order > 0.3)
  await behind(page).click()
  await rest(page)
  await expect(behind(page)).toHaveText('New reader: pull the blank card forward')
  await behind(page).click()
  await rest(page)
  await expect(behind(page)).toHaveText('Reader’s card: pull it forward')
  const { frames, problems } = await findCrossings(page)
  expect(frames).toBeGreaterThan(20)
  expect(problems).toEqual([])
  expect(await findSmall(page)).toEqual([])
  expect(await page.evaluate(() => document.querySelector('.reader-card input[type=password]')?.getAttribute('autocomplete'))).toBe('new-password')
  const fill = async (userName: string) => {
    await line(page, 'User name').fill(userName)
    await line(page, 'Your name').fill('Ann Other')
    await line(page, 'Password').fill('a long new password')
    await dragCard(page, 60)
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
  await expect(note(page)).toHaveText('The library didn\'t confirm the account. Try to sign in.')
  await rest(page)
  expect(await findLoose(page)).toEqual([])
  await fill('ann')
  await expect.poll(() => page.evaluate(() => !window.desk.isAway)).toBe(true)
  await rest(page)
  await ringBell(page)
  await expect(card(page)).toContainText('Ann Other')
  await expect(behind(page)).toHaveCount(0)
  await expectStill(page)
})

test('a library can ask for an invite, or have no place for new readers', { tag: NIGHTLY }, async ({ page }) => {
  await arrive(page, 'signedOut=1&registration=INVITE')
  await behind(page).click()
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
  await expect(behind(page)).toHaveCount(0)
})

test('the first card of a new library belongs to the reader with the keys', async ({ page }) => {
  await arrive(page, 'firstRun=1')
  await expect(note(page)).toHaveText('The first card of this library. Its reader keeps the keys.')
  await expect(behind(page)).toHaveCount(0)
  expect(await findLoose(page)).toEqual([])
  await line(page, 'User name').fill('ann')
  await line(page, 'Your name').fill('Ann Other')
  await line(page, 'Password').fill('a long new password')
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => !window.desk.isAway)).toBe(true)
  await rest(page)
  await ringBell(page)
  await expect(card(page)).toContainText('Keeps the keys')
})

test('the reader writes on the own card, invites a reader, and takes the card out to leave', async ({ page }) => {
  await open(page, 0)
  await watchParts(page)
  await page.locator('[data-object="desk-call"]').focus()
  await page.keyboard.press('Enter')
  await expect(word(page, 'Write another name')).toBeFocused()
  await rest(page)
  expect(await findLoose(page)).toEqual([])
  expect(await findSmall(page)).toEqual([])
  await word(page, 'Write an invite').click()
  await expect(page.locator('.card-code')).toHaveText(/^INVITE\d+$/)
  await expect(announced(page)).toHaveText(/The invite code is INVITE\d+\./)
  await word(page, 'Write another name').click()
  await expect(line(page, 'Your name')).toBeFocused()
  await page.keyboard.type('Ann Other')
  await page.keyboard.press('Enter')
  await expect(note(page)).toHaveText('Your name is changed.')
  await rest(page)
  await word(page, 'Write a new password').click()
  await expect(line(page, 'Old password')).toBeFocused()
  // A password manager must know the account.
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>('.reader-card input')].map((each) => [each.type, each.getAttribute('autocomplete'), each.value].join()))).toEqual(['text,username,reader', 'password,current-password,', 'password,new-password,'])
  await line(page, 'Old password').fill('not-this-one')
  await line(page, 'New password').fill('a long new password')
  await page.keyboard.press('Enter')
  await expect(note(page)).toHaveText('The current password is wrong.')
  await rest(page)
  expect(await findLoose(page)).toEqual([])
  expect(await findSmall(page)).toEqual([])
  // Escape goes back one step after the other.
  await page.keyboard.press('Escape')
  await expect(word(page, 'Write another name')).toBeVisible()
  // A card without a change only goes back.
  await word(page, 'Write another name').click()
  await press(page, 'desk-slot')
  await expect(word(page, 'Write another name')).toBeVisible()
  await rest(page)
  await dragCard(page, 60)
  await expect(page.locator('[data-object="desk-call"]')).toBeFocused()
  await rest(page)
  expect(await page.evaluate(() => window.desk.slotLine)).toBeNull()
  // The invite code isn't on the page anymore.
  expect(await page.evaluate(() => /INVITE\d/.test(document.body.innerText))).toBe(false)
  await ringBell(page)
  await expect(card(page)).toContainText('Ann Other')
  await dragCard(page, -30)
  await rest(page)
  await expect(word(page, 'To leave the library')).toBeVisible()
  await dragCard(page, -90)
  await isClosed(page)
  await rest(page)
  expect((await findCrossings(page)).problems).toEqual([])
  await expect(line(page, 'User name')).toBeFocused()
  await expect(line(page, 'User name')).toHaveValue('')
  await expect(page.locator('.mirror section')).toHaveCount(0)
  await expectStill(page)
})

test('the bell calls the desk, and a click into the room, the bell, and Escape send it away', async ({ page }) => {
  await open(page, 0)
  for (const away of ['room', 'bell', 'Escape']) {
    await ringBell(page)
    await expect(word(page, 'Write another name')).toBeVisible()
    if (away === 'room') await page.mouse.click(60, 200)
    else if (away === 'bell') await press(page, 'desk-call')
    else await page.keyboard.press('Escape')
    await rest(page)
    expect(await page.evaluate(() => window.desk.slotLine), away).toBeNull()
    expect(await readWords(page), away).toEqual([])
    expect(await page.evaluate(() => document.querySelector('.page') === null)).toBe(true)
    await expect(page.locator('[data-object="desk-call"]')).toBeFocused()
  }
})

test('the note about the library leaves the bell free', async ({ page }) => {
  await open(page, 0)
  const boxes = await page.evaluate(() => {
    const { objects } = window.room.engine
    const { left, right } = window.room.engine.room.bookcase
    return { bell: [objects.deskBell.hotspot.box.min.x, objects.deskBell.hotspot.box.max.x], note: [objects.note.hotspot.box.min.x, objects.note.hotspot.box.max.x], left, right }
  })
  const [from = 0, to = 0] = boxes.note
  expect(to).toBeLessThan(boxes.bell[0] ?? 0)
  expect(from).toBeGreaterThan(boxes.left)
})

test('the bell and the closed drawer show the focus of the keyboard', async ({ page }) => {
  await open(page, 0)
  for (const name of ['desk-call', 'desk-drawer']) {
    await page.keyboard.press('Tab')
    await page.locator(`[data-object="${name}"]`).focus()
    await rest(page)
    const isMarked = await page.evaluate((name) => {
      const [mark, object] = [window.room.focusMark, window.room.object(name)]
      return !!mark && !!object && mark.left < object.left && mark.right > object.right && mark.top >= 0 && mark.top < object.top && mark.bottom > object.bottom && mark.bottom <= window.innerHeight + 4
    }, name)
    expect(isMarked, name).toBe(true)
    if (name === 'desk-call') {
      await page.keyboard.press('Enter')
      await rest(page)
    }
  }
})

test('the slip about a problem goes away before the desk comes, and it is back after it', async ({ page }) => {
  await open(page, 0)
  const order = () => page.evaluate(() => [...document.querySelectorAll('.mirror section')].map((each) => each.getAttribute('aria-label')?.split(',')[0]))
  const before = await order()
  await failMove(page, 'Classics', 'Other worlds')
  // In each frame, the words of the slip are above the edge of the desk.
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { covered: seen })
    const look = () => {
      const words = document.querySelector<HTMLElement>('.slip')
      if (words && window.desk.edgeLine !== null && words.style.clipPath === 'none') seen.push(words.style.transform)
      requestAnimationFrame(look)
    }
    look()
  })
  await page.locator('[data-object="desk-call"]').focus()
  await page.keyboard.press('Enter')
  await expect(slip(page)).toHaveCount(0)
  await expect(word(page, 'Write another name')).toBeVisible()
  expect(await page.evaluate(() => Reflect.get(window, 'covered') as string[])).toEqual([])
  expect((await readWords(page)).filter((text) => text.includes('slip'))).toEqual([])
  await pass(page, 12_000)
  await page.keyboard.press('Escape')
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await rest(page)
  expect(await order()).not.toEqual(before)
  await expect(slip(page)).toHaveCount(0)
})

test('nothing of a reader stays in the room after the end of the session', async ({ page }) => {
  await open(page, 0)
  await press(page, await labelOf(page, 'Classics'))
  const label = page.getByLabel('Name of the shelf')
  await label.fill('Half a name')
  await endSession(page)
  await isClosed(page)
  await rest(page)
  await expect(line(page, 'Password')).toBeFocused()
  expect((await readWords(page)).filter((text) => !text.includes('reader-card'))).toEqual([])
  expect(await page.evaluate(() => document.body.innerText.includes('Half a name'))).toBe(false)
  await page.keyboard.type(PASSWORD)
  await page.keyboard.press('Enter')
  await openLibrary(page)
  // The text is there again for the same reader.
  await expect(label).toHaveValue('Half a name')
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(label).toHaveCount(0)
})

test('no private note stays in the room for another reader', async ({ page }) => {
  await open(page, 0)
  const [saved, unsaved] = ['A saved secret', 'Half a secret']
  /** All texts of the page, also the hidden ones and the ones in fields. */
  const secrets = () =>
    page.evaluate((texts) => {
      const all = [document.documentElement.outerHTML, ...[...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].map(({ value }) => value)].join('\n')
      return texts.filter((text) => all.includes(text))
    }, [saved, unsaved])
  const words = (book: Locator) => book.getByRole('button', { name: 'Private note', exact: true })
  const book = await openBook(page, 'Neuromancer')
  await words(book).click()
  await page.keyboard.type(saved)
  await page.keyboard.press('Control+Enter')
  await expect(book.getByRole('button', { name: /^Open the private note/ })).toBeEnabled()
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(book).toHaveCount(0)
  await rest(page)
  await words(await openBook(page, 'The Hobbit')).click()
  await page.keyboard.type(unsaved)
  expect(await secrets()).toEqual([unsaved])
  expect(await page.evaluate(() => window.room.hasPagePicture)).toBe(true)
  await endSession(page)
  await isClosed(page)
  await rest(page)
  expect(await secrets()).toEqual([])
  expect(await page.evaluate(() => window.room.hasPagePicture)).toBe(false)

  await behind(page).click()
  await rest(page)
  await line(page, 'User name').fill('ann')
  await line(page, 'Your name').fill('Ann Other')
  await line(page, 'Password').fill('a long new password')
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => !window.desk.isAway && !window.desk.isMoving)).toBe(true)
  await rest(page)
  expect(await secrets()).toEqual([])

  // The first reader gets the saved note again, but not the draft: another reader was here.
  await endSession(page)
  await isClosed(page)
  await rest(page)
  await handIn(page, 'reader', PASSWORD)
  await openLibrary(page)
  await expect(words(await openBook(page, 'The Hobbit'))).toBeVisible()
  expect(await secrets()).toEqual([])
  await page.keyboard.press('Escape')
  await rest(page)
  await openBook(page, 'Neuromancer')
  await page.getByRole('button', { name: /^Open the private note/ }).click()
  await expect(page.getByRole('textbox', { name: 'Private note' })).toHaveValue(saved)
})

test('the card of the catalog goes into its drawer before the desk comes, and at the end of a session', async ({ page }) => {
  await open(page, 0)
  const catalogCard = page.locator('.catalog-card')
  const text = catalogCard.getByLabel('ISBN, title, or author')
  await press(page, 'drawer-2')
  await expect(text).toBeFocused()
  await page.keyboard.type('half a title')
  await rest(page)
  // The card stays over its drawer while the camera goes down.
  await page.evaluate(() => { window.room.watchCollisions() })
  await page.locator('[data-object="desk-call"]').focus()
  await page.keyboard.press('Enter')
  await expect(word(page, 'Write another name')).toBeVisible()
  await rest(page)
  expect(await page.evaluate(() => window.room.stopCollisions()?.collisions)).toEqual([])
  await expect(catalogCard).toHaveCount(0)
  await page.keyboard.press('Escape')
  await rest(page)
  await press(page, 'drawer-2')
  await expect(text).toHaveValue('half a title')
  await rest(page)
  await page.evaluate(() => { window.room.watchCollisions() })
  await endSession(page)
  await isClosed(page)
  await rest(page)
  expect(await page.evaluate(() => window.room.stopCollisions()?.collisions)).toEqual([])
  await expect(catalogCard).toHaveCount(0)
  expect((await readWords(page)).filter((each) => !each.includes('reader-card'))).toEqual([])
  await expect(line(page, 'Password')).toBeFocused()
})

test('nothing goes through another thing at the desk, at a sign-out, and at the end of a session', async ({ page }) => {
  await open(page, 0)
  const watch = async (name: string, action: () => Promise<unknown>) => {
    await page.evaluate(() => { window.room.watchCollisions() })
    await action()
    await rest(page)
    const report = await page.evaluate(() => window.room.stopCollisions())
    expect(report?.samples, name).toBeGreaterThan(20)
    expect.soft(report?.collisions.map(({ first, second, depth, place }) => `${first} | ${second}: ${depth.toFixed(1)} mm near ${place.join()}`), name).toEqual([])
  }
  await watch('the desk comes', () => press(page, 'desk-call'))
  await watch('the drawer opens', () => press(page, 'desk-drawer'))
  await watch('the cap goes on the bell', () => press(page, 'desk-bell'))
  await watch('the drawer and the desk go away', async () => {
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
  })
  await watch('the end of a session with an open book', async () => {
    await openBook(page, (await someBook(page)).title)
    await endSession(page)
    await isClosed(page)
  })
  await watch('the shelves come', async () => {
    await line(page, 'Password').fill(PASSWORD)
    await page.keyboard.press('Enter')
    await openLibrary(page)
  })
  const crate = await objectOf(page, 'crate')
  await watch('the end of a session with a book on its way into the crate', async () => {
    const { itemId } = await someBook(page)
    await lift(page, await someBook(page))
    await page.mouse.move(crate.x, crate.y - 60, { steps: 5 })
    await page.mouse.up()
    await page.evaluate((itemId) => {
      const look = () => {
        const book = window.room.books.find((each) => each.itemId === itemId)
        if (!book) return
        Object.assign(window, { lastY: book.y })
        requestAnimationFrame(look)
      }
      look()
    }, itemId)
    await endSession(page)
    await isClosed(page)
  })
  // The book isn't cut off on its way: it goes down to the bottom of the crate.
  expect(await page.evaluate(() => (Reflect.get(window, 'lastY') as number) - window.room.engine.room.floor)).toBeLessThan(-120)
  await line(page, 'Password').fill(PASSWORD)
  await page.keyboard.press('Enter')
  await openLibrary(page)
  await rest(page)
  await watch('the end of a session with a book on its way to another shelf, and the reader is back at once', async () => {
    const [from, to] = await page.evaluate(() => {
      const books = window.room.books.filter(({ mode, area, top, bottom }) => mode === 'shelf' && area === 'bookcase' && top > 0 && bottom < innerHeight).sort((a, b) => a.top - b.top)
      return [books[0], books.at(-1)].map((book) => ({ x: book ? (book.left + book.right) / 2 : 0, y: book ? (book.top + book.bottom) / 2 : 0 }))
    })
    if (!from || !to) throw new Error('There are no books.')
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
    await endSession(page)
    await line(page, 'Password').fill(PASSWORD)
    await page.keyboard.press('Enter')
    await openLibrary(page)
  })
  await press(page, 'desk-call')
  await rest(page)
  await watch('the reader takes the card out', async () => {
    await dragCard(page, -90)
    await isClosed(page)
  })
})

test('a book that sinks in the crate finishes its way, also when the library is gone before', async ({ page }) => {
  await open(page, 0)
  const { itemId } = await someBook(page)
  await lift(page, await someBook(page))
  const crate = await objectOf(page, 'crate')
  await page.mouse.move(crate.x, crate.y - 60, { steps: 5 })
  await page.mouse.up()
  await page.waitForFunction((id) => window.room.books.find((book) => book.itemId === id)?.mode === 'crate', itemId)
  const left = await page.evaluate(() => {
    const { field } = window.room.engine
    field.sinkAll()
    field.forget()
    return window.room.books.map((book) => book.itemId)
  })
  expect(left).toEqual([itemId])
  await expect.poll(() => page.evaluate(() => window.room.books.length)).toBe(0)
})

test('the end of a session closes the drawer and shows the card', async ({ page }) => {
  await open(page, 0)
  await ringBell(page)
  await press(page, 'desk-drawer')
  await rest(page)
  await endSession(page)
  await isClosed(page)
  await rest(page)
  await expect(page.locator('[data-object="desk-drawer"]')).toHaveAttribute('aria-expanded', 'false')
  await expect(note(page)).toHaveText('Your card has run out. Hand it in again.')
  await expect(line(page, 'Password')).toBeFocused()
  expect(await findLoose(page)).toEqual([])
})

test('a name that the end of the session lost isn’t shown as saved', async ({ page }) => {
  await open(page, 0)
  await ringBell(page)
  await word(page, 'Write another name').click()
  await line(page, 'Your name').fill('Ann Other')
  await endSession(page)
  await isClosed(page)
  await handIn(page, 'reader', PASSWORD)
  await openLibrary(page)
  await expect(line(page, 'Your name')).toHaveValue('Ann Other')
  await expect(note(page)).toHaveText('This name isn’t written down yet.')
  expect(await findLoose(page)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(card(page)).toContainText('Demo Reader')
  await expect(card(page)).not.toContainText('Ann Other')
})

test('the session ends while a book is open: the book goes back first, and the same reader continues', async ({ page }) => {
  await open(page, 0)
  await openBook(page, 'The Hobbit')
  await page.evaluate(() => {
    window.desk.endSession()
    const seen: boolean[] = []
    Object.assign(window, { raisedTooEarly: seen })
    const look = () => {
      if (document.querySelector('.page') && window.desk.slotLine !== null) seen.push(true)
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

test('a press on the own name puts the pen behind the name, and nothing of it is selected', async ({ page }) => {
  await open(page, 0)
  await ringBell(page)
  await word(page, 'Write another name').click()
  const name = line(page, 'Your name')
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('Demo Reader')
  expect(await name.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([11, 11])
})

test('quick hands never push one part of the desk through another one', async ({ page }) => {
  await open(page, 0)
  await watchParts(page)
  const click = (selector: string, text = '') => page.locator(selector, { hasText: text }).first().dispatchEvent('click')
  await click('[data-object="desk-call"]')
  await click('.reader-card button', 'Demo Reader')
  await expect(line(page, 'Your name')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await click('[data-object="desk-call"]')
  await click('[data-object="desk-drawer"]')
  await click('[data-object="desk-bell"]')
  await rest(page)
  await click('[data-object="desk-bell"]')
  // The cap is in the air.
  await page.waitForFunction(() => window.desk.parts.cap.min[1] > -36)
  await page.keyboard.press('Escape')
  await rest(page)
  expect((await findCrossings(page)).problems).toEqual([])
  await expectStill(page)
})

test('the drawer has the bell and the slide, and the next visit remembers them', async ({ page }) => {
  await open(page, 0)
  await watchParts(page)
  const audio = () => page.evaluate(() => (Reflect.get(window, 'audioContexts') as AudioContext[]).map((context) => context.state))
  await ringBell(page)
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
  await expect(page.locator('[data-object="desk-slide"]')).toHaveAttribute('aria-valuetext', /^Calm/)
  // The floor of the room doesn't lie in front of the desk.
  expect(await page.evaluate(() => { const { materials, objects } = window.room.engine; return Math.abs(materials.floorEnd.value - objects.desk.group.position.z) })).toBeLessThan(1)
  const releases = page.locator('.drawer-list a')
  await expect(releases).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(releases).toHaveAttribute('target', '_blank')
  await rest(page)
  const { frames, problems } = await findCrossings(page)
  expect(frames).toBeGreaterThan(20)
  expect(problems).toEqual([])
  await expectStill(page)
  await page.reload()
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await rest(page)
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
  await ringBell(page)
  await page.locator('[data-object="desk-drawer"]').focus()
  await page.keyboard.press('Enter')
  await expect(bell).not.toBeChecked()
  await rest(page)
  await bell.focus()
  await page.keyboard.press('Enter')
  await expect(bell).toBeChecked()
  await expect.poll(async () => (await audio()).includes('running')).toBe(true)
  await pressLively(page)
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
})

test('the words of the printed sheet stay behind the front of the drawer while it opens and closes', async ({ page }) => {
  await open(page, 0)
  await ringBell(page)
  // The upper edge of the front board, in the desk's millimeters: 330 mm wide, at Y -12.8, and 180 mm in front of the slot when it is closed.
  await page.evaluate(() => {
    const { rig, objects } = window.room.engine
    const { group, parts } = objects.desk
    const samples: { slide: number; below: number; shown: number }[] = []
    let isOn = true
    const look = () => {
      const paper = document.querySelector<HTMLElement>('.drawer-list')
      if (paper) {
        const slide = parts.drawer.position.z
        const edge = group.position.clone()
        edge.set(edge.x + 88, edge.y - 12.8, edge.z + 180 + slide).project(rig.camera)
        const front = ((1 - edge.y) / 2) * window.innerHeight
        const { clipPath } = getComputedStyle(paper)
        const height = paper.offsetHeight
        const numbers = [...clipPath.matchAll(/-?[\d.]+(?=px)/g)].map(Number)
        // An inset has its lower part third. A polygon starts with the four corners of the sheet.
        const [from = 0, to = height] = clipPath === 'none' ? [] : clipPath.startsWith('inset') ? [numbers[0] ?? 0, height - (numbers[2] ?? numbers[0] ?? 0)] : [numbers[1] ?? 0, numbers[5] ?? 0]
        const box = paper.getBoundingClientRect()
        const isGone = paper.dataset['gone'] === 'true'
        samples.push({ slide, below: isGone ? -1 : box.top + (to / height) * box.height - front, shown: isGone ? 0 : (to - from) / height })
      }
      if (isOn) requestAnimationFrame(look)
    }
    look()
    Object.assign(window, { stopWords: () => { isOn = false; return samples } })
  })
  await press(page, 'desk-drawer')
  await rest(page)
  await press(page, 'desk-drawer')
  await rest(page)
  const samples = await page.evaluate(() => (Reflect.get(window, 'stopWords') as () => { slide: number; below: number; shown: number }[])())
  expect(samples.filter(({ slide }) => slide > 0 && slide < 162).length).toBeGreaterThan(10)
  expect(Math.max(...samples.map(({ shown }) => shown))).toBeGreaterThan(0.9)
  // The sheet leans by some degrees, so its box is up to 2 px larger than the sheet.
  expect(samples.filter(({ below }) => below > 2)).toEqual([])
  expect(samples.filter(({ slide, shown }) => slide === 0 && shown > 0)).toEqual([])
})

test('the choice of the drawer is stronger than the setting of the device', { tag: NIGHTLY }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, 0)
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
  await ringBell(page)
  await press(page, 'desk-drawer')
  await rest(page)
  await pressLively(page)
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
})

test('the card and everything in the drawer are in each window', async ({ page }) => {
  await open(page, 0)
  for (const [width, height] of [...WINDOWS, [820, 600], [600, 800], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const name = `${String(width)}x${String(height)}`
    const stops = await page.evaluate(() => window.desk.stops)
    for (let stop = 0; stop < stops; stop++) {
      // The keyboard calls the desk from each place of the camera.
      await page.evaluate((stop) => { window.desk.goTo(stop) }, stop)
      await rest(page)
      await page.locator('[data-object="desk-call"]').evaluate((element) => { (element as HTMLElement).click() })
      await rest(page)
      expect(await findLoose(page), `${name}, stop ${String(stop)}`).toEqual([])
      expect(await findSmall(page), name).toEqual([])
      if (stop < stops - 1) {
        await page.keyboard.press('Escape')
        await rest(page)
      }
    }
    expect(await page.evaluate(() => window.desk.printSizes.label), name).toBeGreaterThanOrEqual(12)
    await page.locator('[data-object="desk-drawer"]').focus()
    await page.keyboard.press('Enter')
    await rest(page)
    for (const thing of ['desk-bell', 'desk-slide']) {
      const { left, right, top, bottom } = await objectOf(page, thing)
      expect(left >= -8 && right <= width + 8 && top >= 0 && bottom <= height, `${name}: ${thing} is outside.`).toBe(true)
    }
    const list = await page.evaluate(() => {
      const paper = document.querySelector('.drawer-list')
      const box = paper?.getBoundingClientRect()
      const words = [...document.querySelectorAll('.drawer-list, .drawer-list *')].filter((each) => (each.scrollWidth > each.clientWidth + 1 || each.scrollHeight > each.clientHeight + 1) && each.clientWidth > 0)
      return { isInside: !!box && box.left >= 0 && box.right <= window.innerWidth && box.top >= 0 && box.bottom <= window.innerHeight, cut: words.map((each) => each.textContent) }
    })
    expect(list, name).toEqual({ isInside: true, cut: [] })
    expect(await findSmall(page), name).toEqual([])
    expect(await page.evaluate(() => window.desk.printSizes.slide), name).toBeGreaterThanOrEqual(12)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await rest(page)
  }
})

test('a click on a thing of the desk leaves no focus ring', async ({ page, browserName }) => {
  await open(page)
  const step = async (name: string, act: () => Promise<unknown>) => {
    await act()
    await rest(page)
    expect.soft(await focusFrame(page), name).toBeNull()
  }
  await step('the desk comes', () => press(page, 'desk-call'))
  await step('the drawer opens', () => press(page, 'desk-drawer'))
  await step('the slide moves', () => pressLively(page))
  await step('the cap goes on the bell', () => press(page, 'desk-bell'))
  await step('the drawer closes', () => press(page, 'desk-drawer'))
  await step('the form for a new name', () => word(page, 'Write another name').click())
  await step('the reader clicks a line', () => card(page).locator('input').first().click())
  await step('the card goes back', () => press(page, 'desk-slot'))
  await step('the desk goes', async () => {
    if (await page.evaluate(() => !window.desk.isAway)) await press(page, 'desk-slot')
  })
  // With the keyboard, the mark is there. On a Mac, WebKit goes to a button only with the option key.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
  await expect.poll(() => page.evaluate(() => window.room.focusMark !== null)).toBe(true)
})
