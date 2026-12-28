import { expect, type Page } from '@playwright/test'
import { serve } from './keeperServer.ts'
import { openWithoutScene, press, rest, START_LIMIT, test } from './room.ts'

const face = (page: Page) => page.getByRole('group', { name: 'Other libraries', exact: true })
const lever = (page: Page) => page.getByRole('slider', { name: 'Who reaches this library' })
const crank = (page: Page) => face(page).getByRole('button', { name: 'Test the connection' })
const lamps = (page: Page) => face(page).getByRole('listitem')
const slip = (page: Page) => page.getByRole('group', { name: 'Slip at the signal box' })
const strip = (page: Page) => page.getByRole('group', { name: 'Strip of the last test' })
const word = (page: Page, name: string) => slip(page).getByRole('button', { name, exact: true })
const isAt = (page: Page, mode: string) => expect(lever(page)).toHaveAttribute('aria-valuetext', mode)
const box = (page: Page) => page.evaluate(() => (window.desk.keeper as unknown as { near: number; box: { lever: number; guard: number; strip: number; cover: number; lamps: { light: string }[] } }))

/** Walks to the keeper's side, and goes near to the signal box. */
async function goNear(page: Page) {
  await page.waitForFunction(() => 'desk' in window && window.desk.keeper !== null, null, { timeout: START_LIMIT })
  await rest(page)
  await press(page, 'desk-call')
  await rest(page)
  for (const name of ['keeper-key', 'keeper-signal-box']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
    await rest(page)
  }
}

async function open(page: Page, query: string) {
  await page.goto(`/?readers=5&${query}`)
  await goNear(page)
}

/** Another library that answers with these settings. @returns the calls that change something */
async function serveBox(page: Page) {
  const changes: string[] = []
  const settings = { domain: 'books.example', mode: 'OPEN', rules: [], knownInstances: [], endpoint: 'books.example:443', endpointsVersion: 1, proxy: 'NO_PROBLEM' }
  await serve(page)
  await page.route('**/api/v1/admin/federation**', (route) => route.fulfill({ json: settings }))
  await page.route('**/api/v1/admin/federation/mode', (route) => {
    const { mode } = route.request().postDataJSON() as { mode: string }
    changes.push(mode)
    settings.mode = mode
    return route.fulfill({ json: settings })
  })
  await page.reload()
  return changes
}

test('the lever needs two motions: the first one sends nothing, and Escape takes it back', async ({ page }) => {
  const changes = await serveBox(page)
  await goNear(page)
  await expect(lever(page)).toBeFocused()
  await isAt(page, 'All')
  await page.keyboard.press('ArrowDown')
  await expect(slip(page)).toContainText('Your list is empty')
  await rest(page)
  expect((await box(page)).box).toMatchObject({ lever: 1.5, guard: 1 })
  await page.keyboard.press('Escape')
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  expect((await box(page)).box).toMatchObject({ lever: 2, guard: 0 })
  await isAt(page, 'All')
  expect(changes).toEqual([])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await isAt(page, 'Listed')
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  expect((await box(page)).box).toMatchObject({ lever: 1, guard: 0 })
  expect(changes).toEqual(['ALLOWLIST'])
  await page.keyboard.press('Escape')
  await expect(face(page)).toHaveCount(0)
  await rest(page)
  expect((await box(page)).near).toBe(0)
  await expect(page.locator('[data-object="keeper-signal-box"]')).toBeFocused()
})

test('the pointer moves the lever: a press on a position, and then a press on the slip', async ({ page }) => {
  await open(page, 'domain=1')
  const area = await lever(page).boundingBox()
  if (!area) throw new Error('The lever has no place on the window.')
  await page.mouse.click(area.x + area.width / 2, area.y + area.height * 0.9)
  await expect(slip(page)).toContainText('No other library reaches this one')
  await isAt(page, 'None, not confirmed yet. Enter confirms.')
  await rest(page)
  await word(page, 'Move the lever').click()
  await isAt(page, 'None')
  await rest(page)
  expect((await box(page)).box).toMatchObject({ lever: 0, guard: 0 })
  await page.mouse.click(8, 8)
  await expect(face(page)).toHaveCount(0)
  await rest(page)
  expect((await box(page)).near).toBe(0)
})

test('the crank tests the connection, and the strip has the words for each lamp that isn\'t green', async ({ page }) => {
  await open(page, 'domain=1')
  await expect(lamps(page).filter({ hasText: 'no result yet' })).toHaveCount(10)
  await crank(page).click()
  await expect(face(page).getByRole('status')).toHaveText('8 good, 2 to look at')
  await rest(page)
  expect((await box(page)).box.lamps.filter(({ light }) => light === 'GREEN')).toHaveLength(8)
  await expect(lamps(page).filter({ hasText: 'Good' })).toHaveCount(8)
  await face(page).getByRole('button', { name: 'Read the strip' }).click()
  await rest(page)
  await expect(strip(page).getByRole('term')).toHaveText([/^Callers/, /^CAA record/])
  await expect(strip(page)).toContainText('The lever is at All.')
  await expect(strip(page)).toContainText('curl --fail https://')
  await page.keyboard.press('Escape')
  await expect(strip(page)).toHaveCount(0)
  await expect(face(page).getByRole('button', { name: 'Read the strip' })).toBeFocused()
  await lever(page).focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await isAt(page, 'Listed')
  await rest(page)
  expect((await box(page)).box.lamps.filter(({ light }) => light !== 'DARK'), 'the old results are for another mode').toEqual([])
  await expect(face(page).getByRole('button', { name: 'Read the strip' })).toHaveCount(0)
})

test('a test without a result says why on a slip, and a slow one says on a strip that it can take longer', async ({ page }) => {
  await serveBox(page)
  let answer: () => void = () => undefined
  const isHeld = new Promise<void>((resolve) => { answer = resolve })
  await page.route('**/api/v1/admin/federation/self-test', async (route) => {
    await isHeld
    await route.fulfill({ status: 429, json: { code: 'TOO_MANY_REQUESTS', message: 'No.' } })
  })
  await goNear(page)
  await crank(page).click()
  // The box waits 10 seconds before it says something.
  await expect.poll(async () => (await box(page)).box.strip, { timeout: 25_000 }).toBe(1)
  await expect(face(page).getByRole('button', { name: 'Read the strip' })).toHaveCount(0)
  answer()
  await expect(slip(page).getByRole('alert')).toHaveText('The box needs a rest. Try again in 10 minutes.')
  await page.keyboard.press('Escape')
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  expect((await box(page)).box.strip).toBe(0)
  await expect(face(page)).toHaveCount(1)
})

test('without an address, the lever and the crank only say what to do', async ({ page }) => {
  await open(page, '')
  await isAt(page, 'None')
  await expect(slip(page)).toHaveCount(0)
  await crank(page).click()
  await expect(slip(page)).toContainText('FEDERATION_DOMAIN')
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(slip(page)).toHaveCount(0)
  await lever(page).focus()
  await page.keyboard.press('ArrowUp')
  await expect(slip(page)).toContainText('FEDERATION_DOMAIN')
  await isAt(page, 'None')
  await rest(page)
  expect((await box(page)).box).toMatchObject({ lever: 0, guard: 0 })
})

test('while the contact service doesn\'t answer, a cloth is over the box, and it goes when the service answers', async ({ page }) => {
  await open(page, 'domain=1&contactFails=1')
  await expect(slip(page).getByRole('alert')).toContainText('doesn\u2019t answer')
  await expect(lever(page)).toHaveCount(0)
  expect((await box(page)).box.cover).toBe(1)
  await page.evaluate(() => { window.room.failContact(false) })
  await word(page, 'Try again').click()
  await expect(slip(page)).toHaveCount(0)
  await expect(lever(page)).toBeFocused()
  await rest(page)
  expect((await box(page)).box.cover).toBe(0)
})

test('without the 3D scene, the keyboard moves the lever, tests, and reads the strip', async ({ page }) => {
  await openWithoutScene(page, '/?readers=5&domain=1')
  for (const name of ['desk-call', 'keeper-key', 'keeper-signal-box']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await expect(lever(page)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(word(page, 'Move the lever')).toBeVisible()
  await page.keyboard.press('Enter')
  await isAt(page, 'Listed')
  await crank(page).focus()
  await page.keyboard.press('Enter')
  await face(page).getByRole('button', { name: 'Read the strip' }).press('Enter')
  await expect(strip(page)).toContainText('CAA record')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(face(page)).toHaveCount(0)
  await expect(page.locator('[data-object="keeper-signal-box"]')).toBeFocused()
})

test.describe('with a finger', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true })
  test('a finger moves the lever in a low window, and all papers are in it', async ({ page }) => {
    await open(page, 'domain=1&selfTest=FAILED')
    const area = await lever(page).boundingBox()
    if (!area) throw new Error('The lever has no place on the window.')
    await page.touchscreen.tap(area.x + area.width / 2, area.y + area.height / 2)
    await expect(word(page, 'Move the lever')).toBeVisible()
    await rest(page)
    await word(page, 'Move the lever').tap()
    await isAt(page, 'Listed')
    await rest(page)
    await crank(page).tap()
    await face(page).getByRole('button', { name: 'Read the strip' }).tap()
    await rest(page)
    await expect(strip(page).getByRole('term')).toHaveCount(10)
    const paper = await page.locator('.box-strip').boundingBox()
    if (!paper) throw new Error('The strip has no place on the window.')
    expect(paper.x >= 0 && paper.y >= 0 && paper.x + paper.width <= 667 && paper.y + paper.height <= 375).toBe(true)
  })
})
