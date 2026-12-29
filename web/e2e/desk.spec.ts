import { expect, type Page } from '@playwright/test'
import { Api, invite, KEEPER, keeper, newReader, noteSecret } from './api.ts'
import { announced, card, cardNote, ENGINE, enter, expectAtDesk, expectOpen, expectQuestion, expectWelcome, FAILED_REQUESTS, handIn, item, line, object, openOther, press, ringBell, test } from './story.ts'

test('the keeper writes an invite, and a new reader hands in a blank card with it', { tag: ENGINE }, async ({ page, browser, troubles, extraHTTPHeaders }) => {
  troubles.allowed = FAILED_REQUESTS
  await keeper()
  await page.goto('/')
  await expectOpen(page)
  await expectAtDesk(page)
  await handIn(page, KEEPER)
  await expectWelcome(page, KEEPER)
  await ringBell(page)
  await card(page).getByRole('button', { name: 'Write an invite for one new reader' }).click()
  const code = await card(page).locator('.card-code').innerText()

  const other = await openOther(browser, extraHTTPHeaders)
  await other.goto('/')
  await expectOpen(other)
  const reader = newReader()
  await expectAtDesk(other)
  await other.getByRole('button', { name: 'New reader: pull the blank card forward' }).click()
  await line(other, 'User name').fill(reader.userName)
  await line(other, 'Your name').fill(reader.displayName)
  await line(other, 'Password').fill(reader.password)
  await line(other, 'Invite').fill('not-a-code')
  await other.keyboard.press('Enter')
  await expect(cardNote(other)).toHaveText('The invite code isn\'t valid. Ask for a new one.')
  await line(other, 'Invite').fill(code)
  await other.keyboard.press('Enter')
  await expectQuestion(other)
  expect(await (await Api.signedIn(reader)).send('GET', 'auth/me')).toMatchObject({ role: 'MEMBER', displayName: reader.displayName })
  await other.context().close()
})

/** The keeper takes the strip of a reader out of the ledger, and writes a link for a new password. */
async function linkFromLedger(page: Page, userName: string): Promise<string> {
  await page.goto('/')
  await expectOpen(page)
  await expectAtDesk(page)
  await handIn(page, KEEPER)
  await expectWelcome(page, KEEPER)
  await ringBell(page)
  // Without the clipboard, the sheet shows the complete link in a field.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('No clipboard.')) } })
  })
  for (const name of ['keeper-key', 'keeper-ledger']) await object(page, name).press('Enter')
  const strips = page.locator('.ledger[data-open="true"]')
  await expect(strips).toBeVisible()
  // The strips are in the order of the user names. A typed letter goes to the first reader with it, and the others with this letter come after that one.
  const strip = strips.locator(`[aria-label^="${userName}, "]`)
  const turning = strips.locator('.ledger-side[inert]')
  await page.keyboard.press(userName.charAt(0))
  await expect(turning).toHaveCount(0)
  while (await strip.count() === 0) {
    expect(await strips.getByRole('button', { name: 'Next page', exact: true }).count(), `The ledger has no strip of ${userName}`).toBe(1)
    await page.keyboard.press('PageDown')
    await expect(turning).toHaveCount(0)
  }
  await strip.click()
  await page.getByRole('button', { name: 'New password', exact: true }).click()
  await page.getByRole('button', { name: 'Write the link' }).click()
  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  const link = await page.getByRole('textbox', { name: 'Link for a new password' }).inputValue()
  noteSecret(new URL(link).hash.replace('#code=', ''))
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Cancel the link' })).toBeVisible()
  return link
}

test('the keeper writes a link for a new password in the ledger, and the reader signs in with that password', { tag: ENGINE }, async ({ page, browser, reader, api, troubles, extraHTTPHeaders }) => {
  troubles.allowed = FAILED_REQUESTS
  await api.library()
  await keeper()
  const desk = await openOther(browser, extraHTTPHeaders)
  const link = await linkFromLedger(desk, reader.userName)
  await desk.context().close()
  const { pathname, hash } = new URL(link)
  await page.context().clearCookies()
  await page.goto(`${pathname}${hash}`)
  await expectOpen(page)
  expect(page.url()).not.toContain('code')
  const password = `${reader.password} again`
  noteSecret(password)
  await line(page, 'Password').fill(password)
  await page.keyboard.press('Enter')
  await expect(cardNote(page)).toHaveText('The new password is set. Sign in with it.')
  await handIn(page, { ...reader, password })
  await expectWelcome(page, reader)
  // The same link a second time.
  await page.goto(`${pathname}${hash}`)
  await expectOpen(page)
  await line(page, 'Password').fill('one more new password')
  await page.keyboard.press('Enter')
  await expect(cardNote(page)).toHaveText('This link isn\'t valid any more. Ask your administrator for a new one.')
})

test('a reader without a room comes with a password link, and the question for the first room comes after the sign-in', { tag: ENGINE }, async ({ page, browser, troubles, extraHTTPHeaders }) => {
  troubles.allowed = FAILED_REQUESTS
  await keeper()
  const reader = newReader()
  const api = await Api.create()
  await api.send('POST', 'auth/register', { ...reader, inviteCode: await invite() })
  await api.context.dispose()
  const desk = await openOther(browser, extraHTTPHeaders)
  const { pathname, hash } = new URL(await linkFromLedger(desk, reader.userName))
  await desk.context().close()
  await page.goto(`${pathname}${hash}`)
  await expectOpen(page)
  await expect(object(page, 'rooms-books')).toHaveCount(0)
  const password = `${reader.password} again`
  noteSecret(password)
  await line(page, 'Password').fill(password)
  await page.keyboard.press('Enter')
  await expect(cardNote(page)).toHaveText('The new password is set. Sign in with it.')
  await handIn(page, { ...reader, password })
  await expectQuestion(page)
  await press(object(page, 'rooms-books'))
  await expect(announced(page)).toHaveText('You are in the room Books.')
})

test('a signed-in reader without a room opens a password link for another person, and the desk says that the password is set', async ({ page, browser, troubles, extraHTTPHeaders }) => {
  troubles.allowed = FAILED_REQUESTS
  await keeper()
  const [signedIn, other] = [newReader(), newReader()]
  const api = await Api.create()
  for (const reader of [signedIn, other]) await api.send('POST', 'auth/register', { ...reader, inviteCode: await invite() })
  await api.context.dispose()
  const desk = await openOther(browser, extraHTTPHeaders)
  const { pathname, hash } = new URL(await linkFromLedger(desk, other.userName))
  await desk.context().close()
  await page.goto('/')
  await expectOpen(page)
  await expectAtDesk(page)
  await handIn(page, signedIn)
  await expectQuestion(page)
  await page.goto(`${pathname}${hash}`)
  await expectOpen(page)
  const password = `${other.password} again`
  noteSecret(password)
  await line(page, 'Password').fill(password)
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-group="rooms"] p')).toHaveText('The new password is set.')
})

test('a reader takes the card and leaves, and nothing of the library stays', { tag: ENGINE }, async ({ page, reader, api }) => {
  await api.addBook('A quiet garden', null)
  await enter(page)
  await expect(item(page, 'A quiet garden')).toBeAttached()
  await ringBell(page)
  await card(page).getByRole('button', { name: 'To leave the library, pull the card up out of the slot.' }).click()
  await expectAtDesk(page)
  await expect(page.locator('body')).not.toContainText('A quiet garden')
  expect(await page.context().cookies()).toEqual([])
  await page.reload()
  await expectOpen(page)
  await expectAtDesk(page)
  await handIn(page, reader)
  await expectWelcome(page, reader)
  await expect(item(page, 'A quiet garden')).toBeAttached()
})

test('a wrong password gives no hint, and after ten of them the desk asks the reader to wait', async ({ page, troubles, api, reader }) => {
  troubles.allowed = FAILED_REQUESTS
  await api.library()
  await page.context().clearCookies()
  await page.goto('/')
  await expectOpen(page)
  await expectAtDesk(page)
  for (let attempt = 0; attempt < 10; attempt++) {
    await handIn(page, { ...reader, password: 'not this one' })
    await expect(line(page, 'Password')).toHaveValue('')
    await expect(cardNote(page)).toHaveText('The user name or the password is wrong.')
  }
  await handIn(page, reader)
  await expect(cardNote(page)).toHaveText('Too many attempts. Wait 15 minutes, then try again.')
  await expect(line(page, 'User name')).toHaveValue(reader.userName)
})

test('a new name and a new password count for the next visit', async ({ page, reader, troubles }) => {
  troubles.allowed = FAILED_REQUESTS
  await enter(page)
  await ringBell(page)
  await card(page).getByRole('button', { name: /^Your name/ }).click()
  await line(page, 'Your name').fill('Robin Reads')
  await page.keyboard.press('Enter')
  await expect(cardNote(page)).toHaveText('Your name is changed.')
  await card(page).getByRole('button', { name: 'Write a new password' }).click()
  await line(page, 'Old password').fill('wrong')
  await line(page, 'New password').fill('some other long words')
  await page.keyboard.press('Enter')
  await expect(cardNote(page)).toHaveText('The current password is wrong.')
  await line(page, 'Old password').fill(reader.password)
  await page.keyboard.press('Enter')
  await expect(cardNote(page)).toHaveText('Your password is changed.')
  expect(await (await Api.signedIn({ ...reader, password: 'some other long words' })).send('GET', 'auth/me')).toMatchObject({ displayName: 'Robin Reads' })
  await expect(object(page, 'desk-slot')).toBeAttached()
})

test('an invite works for one reader only', async () => {
  const code = await invite()
  await (await Api.create()).register(newReader(), code)
  await expect((await Api.create()).register(newReader(), code)).rejects.toThrow('INVALID_INVITE')
  await expect((await Api.create()).register(newReader())).rejects.toThrow(/40\d/)
})
