import { expect, type Page } from '@playwright/test'
import { serve } from './keeperServer.ts'
import { openWithoutScene, press, rest, START_LIMIT, test } from './room.ts'

const half = (page: Page, side: 'left' | 'right') => page.locator(`[data-object="keeper-sign-${side}"]`)
const slip = (page: Page) => page.getByRole('group', { name: 'Slip at the sign “New readers”' })
const word = (page: Page, name: string) => slip(page).getByRole('button', { name, exact: true })
/** The sides of the sign have the order "everybody", "with an invite", "nobody now", and the next one is at the right. */
const expectMode = async (page: Page, now: string, right: string) => {
  await expect(half(page, 'right')).toHaveText(`New readers: ${now}. Turn the sign to “New readers: ${right}”`)
}

/** Walks to the keeper's side with the keyboard, because a narrow window shows the key only in part. */
async function goToSign(page: Page) {
  await page.waitForFunction(() => window.desk.keeper !== null, null, { timeout: START_LIMIT })
  await press(page, 'desk-call')
  await rest(page)
  await page.locator('[data-object="keeper-key"]').focus()
  await page.keyboard.press('Enter')
  await rest(page)
}

test('two motions turn the sign: the first one sends nothing, and the second one changes the mode one time', async ({ page }) => {
  const server = await serve(page)
  await goToSign(page)
  await expectMode(page, 'with an invite', 'nobody now')
  await press(page, 'keeper-sign-right')
  await expect(slip(page)).toContainText('Nobody can make an account')
  await rest(page)
  expect(server.asked).toEqual([])
  await word(page, 'Turn the sign').click()
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  await expectMode(page, 'nobody now', 'everybody')
  await expect(half(page, 'right')).toBeFocused()
  expect(server.asked).toEqual(['CLOSED'])
  await press(page, 'keeper-sign-left')
  await expect(slip(page)).toContainText('needs an invite')
  await rest(page)
  await word(page, 'Turn the sign').click()
  await expect(slip(page)).toHaveCount(0)
  expect(server.asked).toEqual(['CLOSED', 'INVITE'])
})

test('a double click and a held key are only the first motion, and Escape turns the sign back', async ({ page }) => {
  const server = await serve(page)
  await goToSign(page)
  const box = await page.evaluate(() => window.room.object('keeper-sign-left'))
  if (!box) throw new Error('The sign has no place on the window.')
  await page.mouse.dblclick(box.x, box.y)
  await rest(page)
  expect(server.asked).toEqual([])
  await expect(slip(page)).toContainText('can make 20 accounts each day')
  await page.keyboard.press('Escape')
  await expect(slip(page)).toHaveCount(0)
  await expect(half(page, 'left')).toBeFocused()
  await rest(page)
  await page.keyboard.down('Enter')
  await expect(word(page, 'Turn the sign')).toBeFocused()
  for (let count = 0; count < 5; count++) await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await rest(page)
  expect(server.asked).toEqual([])
  await word(page, 'Turn it back').click()
  await expect(slip(page)).toHaveCount(0)
  await expectMode(page, 'with an invite', 'nobody now')
  expect(server.asked).toEqual([])
})

test('after a lost answer, the sign shows what the server has, and nothing is sent again', async ({ page }) => {
  const server = await serve(page)
  await goToSign(page)
  server.turns = 'call lost'
  await press(page, 'keeper-sign-right')
  await rest(page)
  await word(page, 'Turn the sign').click()
  await expect(slip(page).getByRole('alert')).toHaveText('The library didn’t answer. The sign shows what the library knows now.')
  await expect(word(page, 'Turn the sign')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  await expectMode(page, 'with an invite', 'nobody now')
  server.turns = 'answer lost'
  await press(page, 'keeper-sign-right')
  await rest(page)
  await word(page, 'Turn the sign').click()
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  await expectMode(page, 'nobody now', 'everybody')
  expect(server.asked).toEqual(['CLOSED', 'CLOSED'])
})

test('without the 3D scene, the keyboard turns the sign with two presses', async ({ page }) => {
  await openWithoutScene(page, '/?readers=5')
  for (const name of ['desk-call', 'keeper-key', 'keeper-sign-right']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await expect(word(page, 'Turn the sign')).toBeFocused()
  await expectMode(page, 'everybody', 'with an invite')
  await page.keyboard.press('Enter')
  await expect(slip(page)).toHaveCount(0)
  await expectMode(page, 'with an invite', 'nobody now')
  await expect(half(page, 'right')).toBeFocused()
})

const OPEN_LINES = ['User name', 'Your name', 'Password']
for (const { from, side, now, lines } of [
  { from: 'INVITE', side: 'left', now: 'everybody', lines: OPEN_LINES },
  { from: 'CLOSED', side: 'left', now: 'with an invite', lines: [...OPEN_LINES, 'Invite'] },
  { from: 'INVITE', side: 'right', now: 'nobody now', lines: null },
] as const) {
  test(`after the keeper turned the sign to “${now}”, the front desk shows it to a person without an account`, async ({ page }) => {
    await serve(page, 'ADMINISTRATOR', from)
    await goToSign(page)
    await press(page, `keeper-sign-${side}`)
    await rest(page)
    await word(page, 'Turn the sign').click()
    await expect(slip(page)).toHaveCount(0)
    await rest(page)
    await press(page, 'keeper-key')
    await rest(page)
    await page.getByRole('button', { name: 'To leave the library' }).click()
    const card = page.locator('.reader-card:not([inert])')
    /** The same in the page of the keeper after the sign-out, and in a page that opens later. */
    const expectCard = async () => {
      await expect(card.getByLabel('User name')).toBeVisible()
      const blank = page.getByRole('button', { name: 'New reader: pull the blank card forward' })
      const closed = card.getByText('No new readers here.')
      if (!lines) {
        await expect(closed).toBeVisible()
        await expect(blank).toHaveCount(0)
        return
      }
      await expect(closed).toHaveCount(0)
      await blank.click()
      await expect(card.locator('.card-line > span')).toHaveText([...lines])
    }
    await expectCard()
    await page.reload()
    await page.waitForFunction(() => 'desk' in window)
    await rest(page)
    await expectCard()
  })
}

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test('a finger turns the sign on a phone', async ({ page }) => {
    const server = await serve(page)
    await goToSign(page)
    // The focus walks to the stop of the sign.
    await half(page, 'right').focus()
    await rest(page)
    const place = await page.evaluate(() => window.room.object('keeper-sign-right'))
    if (!place) throw new Error('The sign has no place on the window.')
    await page.touchscreen.tap(place.x, place.y)
    await expect(slip(page)).toContainText('Nobody can make an account')
    await rest(page)
    expect(server.asked).toEqual([])
    await word(page, 'Turn the sign').tap()
    await expect(slip(page)).toHaveCount(0)
    await rest(page)
    await expectMode(page, 'nobody now', 'everybody')
    expect(server.asked).toEqual(['CLOSED'])
  })
})

for (const [width, height] of [[1440, 860], [820, 600], [844, 390], [667, 375], [390, 844]] as const) {
  test(`the slip is in the window, beside the sign and not on it: ${String(width)}×${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/?readers=5')
    await page.waitForFunction(() => 'desk' in window)
    await rest(page)
    await goToSign(page)
    await half(page, 'right').focus()
    await rest(page)
    const [left, right] = await page.evaluate(() => ['left', 'right'].map((side) => window.room.object(`keeper-sign-${side}`)))
    if (!left || !right) throw new Error('The sign has no place on the window.')
    await page.keyboard.press('Enter')
    await expect(word(page, 'Turn the sign')).toBeFocused()
    await rest(page)
    const paper = await page.locator('.sign-slip').boundingBox()
    if (!paper) throw new Error('The slip has no place on the window.')
    expect(paper.x).toBeGreaterThanOrEqual(0)
    expect(paper.y).toBeGreaterThanOrEqual(0)
    expect(paper.x + paper.width).toBeLessThanOrEqual(width)
    expect(paper.y + paper.height).toBeLessThanOrEqual(height)
    for (const { x, y } of [left, right]) {
      expect(x > 0 && x < width && y > 0 && y < height, 'the sign is in the window').toBe(true)
      expect(x > paper.x && x < paper.x + paper.width && y > paper.y && y < paper.y + paper.height, 'the slip is on the sign').toBe(false)
    }
    const cut = await page.locator('.sign-slip .slip-text').evaluate((element) => element.scrollHeight - element.clientHeight)
    expect(cut, 'the words are longer than the paper').toBeLessThanOrEqual(0)
  })
}
