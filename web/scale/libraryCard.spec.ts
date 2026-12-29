import { expect, type Page } from '@playwright/test'
import { serve } from './keeperServer.ts'
import { openWithoutScene, press, rest, START_LIMIT, test } from './room.ts'

const item = (page: Page) => page.locator('[data-object="keeper-library-card"]')
const card = (page: Page) => page.getByRole('group', { name: 'Card of the library' })
const word = (page: Page, name: string) => card(page).getByRole('button', { name, exact: true })

/** Walks to the keeper's side with the keyboard, because a narrow window shows the key only in part. */
async function goToCard(page: Page) {
  await page.waitForFunction(() => window.desk.keeper !== null, null, { timeout: START_LIMIT })
  await press(page, 'desk-call')
  await rest(page)
  await page.locator('[data-object="keeper-key"]').focus()
  await page.keyboard.press('Enter')
  await rest(page)
  await item(page).focus()
  await rest(page)
}

async function openRoom(page: Page, url: string) {
  await page.goto(url)
  await page.waitForFunction(() => 'desk' in window)
  await rest(page)
  await goToCard(page)
}

test('a press takes the card, and Escape and “Put back” put it back', async ({ page }) => {
  await openRoom(page, '/?domain=1')
  const place = await page.evaluate(() => window.room.object('keeper-library-card'))
  if (!place) throw new Error('The card has no place on the window.')
  // The second click of a double click doesn't put it back.
  await page.mouse.dblclick(place.x, place.y)
  await expect(word(page, 'Copy')).toBeFocused()
  await rest(page)
  await expect(card(page)).toContainText('@a.example')
  await expect(card(page)).toContainText('Other libraries connect to a.example:443')
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
  await expect(item(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await rest(page)
  await word(page, 'Put back').click()
  await expect(card(page)).toHaveCount(0)
  await expect(item(page)).toBeFocused()
})

test('“Copy” copies the complete address of the keeper, and it selects this address when the browser has no clipboard', async ({ page }) => {
  await openRoom(page, '/?domain=1')
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text: string) => { document.title = text; return Promise.resolve() } } })
  })
  await page.keyboard.press('Enter')
  await rest(page)
  await word(page, 'Copy').click()
  await expect(word(page, 'Copied')).toBeVisible()
  expect(await page.title()).toBe('reader@a.example')
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('No.')) } }) })
  await word(page, 'Copied').click()
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('reader@a.example')
})

test('the ledger and the walk wait until the card is back in its block', async ({ page }) => {
  await openRoom(page, '/?domain=1&readers=5')
  await page.keyboard.press('Enter')
  await rest(page)
  await page.locator('[data-object="keeper-ledger"]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.ledger[data-open="true"]')).toHaveCount(1)
  await expect(card(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await rest(page)
  await item(page).focus()
  await page.keyboard.press('Enter')
  await rest(page)
  await page.locator('[data-object="keeper-key"]').focus()
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(card(page)).toHaveCount(0)
  await expect(page.locator('.reader-card')).toBeInViewport()
})

test('without contact with other libraries, the card has only the name and the version', async ({ page }) => {
  await serve(page)
  await goToCard(page)
  await page.keyboard.press('Enter')
  await expect(word(page, 'Put back')).toBeFocused()
  await rest(page)
  await expect(card(page)).toContainText('Home')
  await expect(word(page, 'Copy')).toHaveCount(0)
  await expect(card(page)).not.toContainText('@')
})

test('the card tells about a problem with the proxy, and a long address is complete', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 })
  const server = await serve(page)
  server.settings = { domain: 'the-library-of-the-family.books.example.org', endpoint: 'the-library-of-the-family.books.example.org:8443', endpointsVersion: 3, proxy: 'NOT_TRUSTED' }
  await goToCard(page)
  await page.keyboard.press('Enter')
  await expect(word(page, 'Copy')).toBeFocused()
  await rest(page)
  await expect(card(page)).toContainText('GATEWAY_TRUSTED_PROXIES')
  await expect(card(page)).toContainText('endpoint 3')
  const cut = await card(page).evaluate((words) => [...words.querySelectorAll('p')].filter((text) => text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > (text.parentElement?.clientHeight ?? 0) + 3).map((text) => text.textContent))
  expect(cut).toEqual([])
})

test('without the 3D scene, the keyboard takes the card and puts it back', async ({ page }) => {
  await openWithoutScene(page, '/?domain=1')
  for (const name of ['desk-call', 'keeper-key', 'keeper-library-card']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await expect(card(page)).toContainText('@a.example')
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
})

for (const [width, height] of [[1440, 860], [844, 390], [667, 375], [390, 844]] as const) {
  test(`the card is complete in the window, and its words are large enough: ${String(width)}×${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openRoom(page, '/?domain=1')
    await page.keyboard.press('Enter')
    await expect(word(page, 'Copy')).toBeFocused()
    await rest(page)
    const found = await page.locator('.library-card').evaluate((sheet) => {
      const { left, right, top, bottom } = sheet.getBoundingClientRect()
      const texts = [...sheet.querySelectorAll<HTMLElement>('p, button')]
      return {
        isInside: left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight,
        cut: texts.filter((text) => text.scrollWidth > text.clientWidth + 1 || (text.matches('p') && text.scrollHeight > (text.parentElement?.clientHeight ?? 0) + 6)).map((text) => text.textContent),
        least: Math.min(...texts.map((text) => Number.parseFloat(getComputedStyle(text).fontSize))),
      }
    })
    expect(found).toMatchObject({ isInside: true, cut: [] })
    expect(found.least).toBeGreaterThanOrEqual(12)
    // The camera draws the paper below the words.
    expect(await page.evaluate(() => { const [paper] = window.room.engine.papers.all; return paper ? paper.depth < window.room.engine.rig.view.distance - window.room.engine.rig.camera.near : false })).toBe(true)
  })
}
