import { expect } from '@playwright/test'
import { Api, invite, KEEPER, keeper, newReader } from './api.ts'
import { card, cardNote, ENGINE, enter, expectAtDesk, expectOpen, expectWelcome, FAILED_REQUESTS, handIn, item, line, object, ringBell, test } from './story.ts'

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

  const other = await (await browser.newContext({ ...(extraHTTPHeaders ? { extraHTTPHeaders } : {}) })).newPage()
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
  await expectWelcome(other, reader)
  expect(await (await Api.signedIn(reader)).send('GET', 'auth/me')).toMatchObject({ role: 'MEMBER', displayName: reader.displayName })
  await other.context().close()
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
