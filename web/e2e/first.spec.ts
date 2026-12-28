import { expect } from '@playwright/test'
import { Api, KEEPER } from './api.ts'
import { announced, card, cardNote, ENGINE, expectAtDesk, expectOpen, expectQuestion, line, object, press, ringBell, test } from './story.ts'

test('the first reader of a new library writes the first card and keeps the keys', { tag: ENGINE }, async ({ page }) => {
  await page.goto('/')
  await expectOpen(page)
  await expectAtDesk(page)
  await expect(cardNote(page)).toHaveText('The first card of this library. Its reader keeps the keys.')
  await line(page, 'User name').fill(KEEPER.userName)
  await line(page, 'Your name').fill(KEEPER.displayName)
  await line(page, 'Password').fill(KEEPER.password)
  await page.keyboard.press('Enter')
  // The other stories need the room of the books.
  await expectQuestion(page)
  await press(object(page, 'rooms-books'))
  await expect(announced(page)).toHaveText('You are in the room Books.')
  await ringBell(page)
  await expect(card(page)).toContainText('Keeps the keys')
  expect(await (await Api.signedIn(KEEPER)).send('GET', 'auth/me')).toMatchObject({ userName: KEEPER.userName, role: 'ADMINISTRATOR' })
})
