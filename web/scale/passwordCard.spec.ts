import { expect, type Page } from '@playwright/test'
import type { DeskProbe } from '../src/world/deskHook.ts'
import { announced, openWithoutScene, rest, test } from './room.ts'

declare global {
  interface Window {
    desk: DeskProbe
  }
}

/** The demo makes a link with this secret for the reader in `newPassword`, see `makePasswordLink` in `shared/client`. */
const SECRET = 'demo-link'.padEnd(43, '-')
const NEW_PASSWORD = 'a new long password'

const card = (page: Page) => page.locator('.reader-card:not(.card-behind)')
const note = (page: Page) => card(page).locator('.card-note')
const line = (page: Page, name: string) => card(page).getByLabel(name, { exact: true })

/** Opens a password link, as a message with it does. */
async function openLink(page: Page, query: string, secret = SECRET) {
  await page.goto(`/password?${query}#code=${secret}`)
  await page.waitForFunction(() => 'desk' in window)
  await expect(card(page).getByRole('heading', { name: 'New password' })).toBeVisible()
  await rest(page)
}

async function send(page: Page, password = NEW_PASSWORD) {
  await line(page, 'Password').fill(password)
  await page.keyboard.press('Enter')
}

test('a password link sets a new password, and the reader signs in with it', async ({ page }) => {
  await openLink(page, 'signedOut=1&newPassword=reader')
  await expect(line(page, 'Password')).toBeFocused()
  await send(page)
  await expect(note(page)).toHaveText('The new password is set. Sign in with it.')
  await rest(page)
  expect(await page.evaluate(() => window.desk.isAway)).toBe(true)
  await line(page, 'User name').fill('reader')
  await line(page, 'Password').fill(NEW_PASSWORD)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.desk.isAway)).toBe(false)
})

test('the secret of a password link is nowhere on the page, and a password that is too short keeps the card', async ({ page }) => {
  await openLink(page, 'signedOut=1&newPassword=reader')
  await send(page, 'short')
  await expect(note(page)).toHaveText('The password has fewer than 10 characters.')
  const places = await page.evaluate(() => {
    const seen = new WeakSet()
    const words = JSON.stringify([window.room.stats, window.desk], (_key, value: unknown) => {
      if (typeof value !== 'object' || value === null) return value
      if (seen.has(value) || value instanceof Node) return null
      seen.add(value)
      return value
    })
    return [location.href, document.documentElement.outerHTML, JSON.stringify(localStorage), JSON.stringify(sessionStorage), JSON.stringify(history.state), words]
  })
  for (const place of places) expect(place).not.toContain('demo-link')
  expect(places[1]).not.toContain('short"')
  await page.goBack()
  expect(page.url()).not.toContain('demo-link')
})

test('a link without an effect says only that, and Escape puts its card away', async ({ page }) => {
  await openLink(page, 'signedOut=1&newPassword=nobody')
  await send(page)
  const words = 'This link isn\'t valid any more. Ask your administrator for a new one.'
  await expect(note(page)).toHaveText(words)
  await expect(line(page, 'Password')).toHaveCount(0)
  await expect(announced(page)).toHaveText(words)
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(card(page).getByRole('heading', { name: 'Reader’s card' })).toBeVisible()
  await expect(note(page)).not.toContainText('new password')
})

test('a password link for another person leaves the session of this browser alone', async ({ page }) => {
  await openLink(page, 'readers=4&newPassword=reader3')
  await send(page)
  await expect(note(page)).toHaveText('The new password is set.')
  await rest(page)
  expect(await page.evaluate(() => window.desk.isAway)).toBe(false)
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(1)
  await expect(card(page)).toHaveAttribute('data-gone', 'true')
})

test('without the 3D scene, a password link has the same card', async ({ page }) => {
  await openWithoutScene(page, '/?signedOut=1&newPassword=reader')
  await expect(line(page, 'Password')).toBeFocused()
  await send(page)
  await expect(note(page)).toHaveText('The new password is set. Sign in with it.')
})
