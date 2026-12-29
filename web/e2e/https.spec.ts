import { expect } from '@playwright/test'
import { invite, newReader } from './api.ts'
import { announced, card, expectAtDesk, expectOpen, expectQuestion, expectWelcome, handIn, item, line, object, openDrawer, ON_CART, press, test, word } from './story.ts'

const https = process.env['E2E_HTTPS_URL'] ?? ''

// The authority of the certificate is only for this run, so no browser knows it.
test.use({ baseURL: https, ignoreHTTPSErrors: true })

test('behind a proxy with TLS, the cookie is only for HTTPS, and the library works', async ({ page }) => {
  const reader = newReader()
  const code = await invite()
  await page.goto('/')
  await expectOpen(page)
  await expectAtDesk(page)
  await page.getByRole('button', { name: 'New reader: pull the blank card forward' }).click()
  await line(page, 'User name').fill(reader.userName)
  await line(page, 'Your name').fill(reader.displayName)
  await line(page, 'Password').fill(reader.password)
  await line(page, 'Invite').fill(code)
  await page.keyboard.press('Enter')
  await expectQuestion(page)
  await press(object(page, 'rooms-books'))
  await expect(announced(page)).toHaveText('You are in the room Books.')
  await expect(page.locator('.mirror section[data-row]').first()).toBeAttached()
  expect(await page.context().cookies(`${https}/api/v1/`)).toEqual([expect.objectContaining({ httpOnly: true, sameSite: 'Strict', path: '/api', secure: true })])
  await openDrawer(page)
  await page.keyboard.type('9780142410370')
  await word(page, ON_CART).click()
  await expect(item(page, 'Matilda')).toBeAttached()
  await page.reload()
  await expectOpen(page)
  await expect(item(page, 'Matilda')).toBeAttached()
})

test('on the server itself, the address without TLS also keeps a session', async ({ page, browserName }) => {
  // The cookie is `Secure` here. WebKit on Linux never sends such a cookie to `http://localhost`, and WebKit on macOS does.
  test.skip(browserName === 'webkit' && process.platform === 'linux', 'WebKit on Linux keeps no Secure cookie for http://localhost.')
  const reader = newReader()
  const { Api } = await import('./api.ts')
  await (await Api.create()).register(reader, await invite())
  await page.goto(process.env['E2E_URL'] ?? '')
  await expectOpen(page)
  await expectAtDesk(page)
  await handIn(page, reader)
  await expectWelcome(page, reader)
  await page.reload()
  await expectOpen(page)
  await expect(page.locator('.mirror section').first()).toBeAttached()
  await expect(card(page)).toBeHidden()
})
