import { expect, type Page } from '@playwright/test'
import { Api, invite, newReader, type Reader } from './api.ts'
import { announced, card, ENGINE, expectAtDesk, expectOpen, expectQuestion, handIn, isPlain, line, object, press, ringBell, test } from './story.ts'

/** The rooms of the reader on the server, in their order. */
const roomsOf = async (reader: Reader) => (await (await Api.signedIn(reader)).send<{ opened: string[] }>('GET', 'library/wings')).opened

/** A new reader hands in the blank card at the desk. The server has no room for this reader. */
async function register(page: Page): Promise<Reader> {
  const code = await invite()
  const reader = newReader()
  await page.goto('/')
  await expectOpen(page)
  await expectAtDesk(page)
  await page.getByRole('button', { name: 'New reader: pull the blank card forward' }).click()
  await line(page, 'User name').fill(reader.userName)
  await line(page, 'Your name').fill(reader.displayName)
  await line(page, 'Password').fill(reader.password)
  await line(page, 'Invite').fill(code)
  await page.keyboard.press('Enter')
  return reader
}

test('a new reader chooses the films first, stands in this room, and opens the books later at the desk', { tag: ENGINE }, async ({ page }) => {
  const reader = await register(page)
  await expectQuestion(page)
  expect(await roomsOf(reader)).toEqual([])
  await press(object(page, 'rooms-films'))
  await expect(announced(page)).toHaveText('You are in the room Films.')
  expect(await roomsOf(reader)).toEqual(['VIDEO'])
  await expect(page.locator('.mirror section', { hasText: 'My films' }).first()).toBeAttached()

  // The second room opens at the desk, and the reader stays there (P-257).
  await ringBell(page)
  await press(object(page, 'rooms-sign'))
  await press(object(page, 'rooms-books'))
  await expect(announced(page)).toHaveText('The room Books is open.')
  expect(await roomsOf(reader)).toEqual(['VIDEO', 'BOOKS'])
  await expect(object(page, 'rooms-books')).toHaveAccessibleName('Books, open')

  // The next start has no question.
  await page.reload()
  await expectOpen(page)
  await expect(page.locator('.mirror section', { hasText: 'My films' }).first()).toBeAttached()
  await expect(object(page, 'rooms-films')).toHaveCount(0)
})

test('a new reader signs out during the question, and the question comes again at the next sign-in', { tag: ENGINE }, async ({ page }) => {
  const reader = await register(page)
  await expectQuestion(page)
  // Only the two rooms and the way out: no line of the card, no drawer, and no shelf.
  await expect(page.locator('.mirror [data-object]')).toHaveCount(3)
  await expect(page.locator('.mirror section[data-row]')).toHaveCount(0)
  await press(object(page, 'desk-leave'))
  await expectAtDesk(page)
  expect(await roomsOf(reader)).toEqual([])

  await handIn(page, reader)
  await expectQuestion(page)
  expect(await roomsOf(reader)).toEqual([])
  await press(object(page, 'rooms-books'))
  await expect(announced(page)).toHaveText('You are in the room Books.')
  expect(await roomsOf(reader)).toEqual(['BOOKS'])
  // The lists take the card away, and in the room it lies on the desk.
  if (isPlain) await expect(card(page)).toHaveCount(0)
  else await expect(card(page)).toHaveAttribute('inert')
})
