import { expect, type Page } from '@playwright/test'
import { expectFreeControls } from './controls.ts'
import { picture } from './ownPicture.ts'
import { openWithoutScene, test } from './room.ts'

/** A film from a source with its poster. */
const PRINTED = 'Pigeon Ambassador'
/** The phone lies in one of them. */
const WINDOWS = [[1280, 800], [390, 844], [844, 390]] as const

const table = (page: Page) => page.locator('.light-table')
const part = (page: Page) => page.getByRole('slider', { name: 'The part that shows' })
const word = (page: Page, name: string) => table(page).getByRole('button', { name, exact: true })
const filmPage = (page: Page) => page.locator('.film-page')
const news = (page: Page) => table(page).getByRole('status')
const says = (x: number, y: number, size: number) => `Middle ${String(x)}% from the left, ${String(y)}% from the top, size ${String(size)}%`
const start = (page: Page) => openWithoutScene(page, '/?room=films')

async function openFilm(page: Page, title: string) {
  await page.locator('.mirror [data-item]', { hasText: title }).first().click()
  await expect(filmPage(page)).toBeVisible()
}

async function openTable(page: Page, title: string) {
  await openFilm(page, title)
  await filmPage(page).getByRole('button', { name: 'Move the picture' }).click()
  await expect(part(page)).toBeFocused()
}

test('without WebGL, the keyboard moves the picture on the light table, and a screen reader hears the place', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', ({ message }) => { problems.push(message) })
  await start(page)
  await openTable(page, PRINTED)
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(50, 50, 100))
  await expect(word(page, 'As it was')).toBeDisabled()
  // A part of half of the height has space on all sides.
  for (let step = 0; step < 10; step++) await page.keyboard.press('-')
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(50, 50, 50))
  await page.keyboard.press('Shift+ArrowUp')
  await page.keyboard.press('ArrowLeft')
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(49, 40, 50))
  await page.keyboard.press('Enter')
  await expect(table(page)).toHaveCount(0)
  await expect(filmPage(page).getByRole('button', { name: 'Move the picture' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(49, 40, 50))
  // Escape forgets the last move, and the page of the film stays.
  await page.keyboard.press('Home')
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(50, 50, 100))
  await page.keyboard.press('Escape')
  await expect(table(page)).toHaveCount(0)
  await expect(filmPage(page)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(49, 40, 50))
  await word(page, 'As it was').click()
  await word(page, 'Keep it').click()
  await filmPage(page).getByRole('button', { name: 'Move the picture' }).click()
  await expect(word(page, 'As it was')).toBeDisabled()
  expect(problems).toEqual([])
})

test('without WebGL, the Tab key stays on the light table', async ({ page }) => {
  await start(page)
  await openTable(page, PRINTED)
  for (let step = 0; step < 8; step++) {
    await page.keyboard.press('Tab')
    expect(await table(page).evaluate((root) => root.contains(document.activeElement))).toBe(true)
  }
})

test('without WebGL, the mouse pulls the window and its corner, and the window stops at the edge of the picture', async ({ page }) => {
  await start(page)
  await openTable(page, PRINTED)
  const box = async () => (await part(page).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  const whole = await box()
  const pull = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 5 })
    await page.mouse.up()
  }
  const middle = { x: whole.x + whole.width / 2, y: whole.y + whole.height / 2 }
  const corner = { x: whole.x + whole.width - 4, y: whole.y + whole.height - 4 }
  await pull(corner, { x: (middle.x + corner.x) / 2, y: (middle.y + corner.y) / 2 })
  const half = await box()
  expect(Math.abs(half.height / whole.height - 0.5)).toBeLessThan(0.02)
  await pull(middle, { x: middle.x - 2_000, y: middle.y - 2_000 })
  const moved = await box()
  expect(Math.abs(moved.x - whole.x) + Math.abs(moved.y - whole.y)).toBeLessThan(2)
  expect(Math.abs(moved.height - half.height)).toBeLessThan(2)
})

test('without WebGL, a film gets its first picture, and a file that is no picture gets one sentence', async ({ page }) => {
  await start(page)
  // A film that the reader writes by hand has no picture.
  await page.locator('[data-object="drawer-7"]').click()
  const card = page.locator('.catalog-card:not([inert])')
  await card.getByRole('textbox', { name: 'Title', exact: true }).fill('Plain Paper')
  await card.getByRole('button', { name: 'Write it down' }).click()
  await card.getByRole('button', { name: 'On the wishlist trolley' }).click()
  await openFilm(page, 'Plain Paper')
  await filmPage(page).getByRole('button', { name: 'Add a picture' }).click()
  await expect(table(page).getByText('No picture yet')).toBeVisible()
  const file = table(page).locator('input[type=file]')
  await file.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no picture') })
  await expect(news(page)).toHaveText('Only a JPEG, PNG, or WebP picture works here.')
  await expect(part(page)).toHaveCount(0)
  await file.setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: picture(80, 60) })
  await expect(part(page)).toBeVisible()
  await expect(news(page)).toHaveText('')
  await part(page).focus()
  await page.keyboard.press('Shift+ArrowLeft')
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(40, 50, 100))
  // The old picture stays when the next file is wrong.
  await file.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from('no picture') })
  await expect(news(page)).toHaveText("The file is damaged or isn't a picture. Choose another one.")
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(40, 50, 100))
  await word(page, 'Keep it').click()
  await openTableAgain(page)
  await expect(part(page)).toHaveAttribute('aria-valuetext', says(40, 50, 100))
})

const openTableAgain = (page: Page) => filmPage(page).getByRole('button', { name: 'Move the picture' }).click()

test('without WebGL, the page of a film says that the table did not load, and the next press brings it', async ({ page }) => {
  await start(page)
  await openFilm(page, PRINTED)
  await page.route('**/LightTable*', (route) => route.abort())
  await openTableAgain(page)
  await expect(filmPage(page).getByText('The table doesn’t open now.')).toBeVisible()
  await expect(table(page)).toHaveCount(0)
  await page.unroute('**/LightTable*')
  await openTableAgain(page)
  await expect(part(page)).toBeFocused()
})

test('without WebGL, the front of a case has a part of its own', async ({ page }, info) => {
  await start(page)
  await page.locator('.mirror [data-item]', { hasText: ', 5 seasons,' }).first().click()
  await page.locator('.series-page .strip-head').click()
  await openTableAgain(page)
  await expect(word(page, 'Poster')).toHaveAttribute('aria-pressed', 'true')
  await word(page, 'Front').click()
  await expect(word(page, 'Front')).toHaveAttribute('aria-pressed', 'true')
  await part(page).focus()
  await page.keyboard.press('Shift+ArrowDown')
  const place = await part(page).getAttribute('aria-valuetext')
  await page.screenshot({ path: info.outputPath('front.png') })
  await page.keyboard.press('Enter')
  await expect(table(page)).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('card.png') })
  await openTableAgain(page)
  await expect(word(page, 'As it was')).toBeDisabled()
  await word(page, 'Front').click()
  await expect(part(page)).toHaveAttribute('aria-valuetext', place ?? '')
  await expect(word(page, 'As it was')).toBeEnabled()
})

test.describe('on a phone', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium takes two real touch points from a test.')
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('without WebGL, two fingers move the window and change its size, and one finger goes on alone', async ({ page }) => {
    await start(page)
    await openTable(page, PRINTED)
    const session = await page.context().newCDPSession(page)
    /** At the end of a touch, the fingers are the ones that go up. */
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...fingers: [id: number, x: number, y: number][]) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints: fingers.map(([id, x, y]) => ({ id, x, y })) })
    const boxOf = async (name: string) => (await page.locator(name).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
    const glass = await boxOf('.light-glass')
    const [x, y] = [glass.x + glass.width / 2, glass.y + glass.height / 2]
    /** The middle and the height of the window, as shares of the glass. */
    const expectWindow = async (when: string, middleX: number, middleY: number, size: number) => {
      await expect.poll(async () => {
        const box = await boxOf('.light-window')
        const found = [(box.x + box.width / 2 - glass.x) / glass.width, (box.y + box.height / 2 - glass.y) / glass.height, box.height / glass.height]
        return Math.max(...[middleX, middleY, size].map((share, index) => Math.abs(share - (found[index] ?? 0))))
      }, when).toBeLessThan(0.01)
    }
    await expectWindow('at the start', 0.5, 0.5, 1)

    await touch('touchStart', [1, x - 100, y])
    await touch('touchStart', [1, x - 100, y], [2, x + 100, y])
    for (const half of [90, 70, 50]) await touch('touchMove', [1, x - half, y], [2, x + half, y])
    await expectWindow('after the pinch', 0.5, 0.5, 0.5)

    const [right, down] = [glass.width * 0.1, glass.height * 0.15]
    for (const part of [0.3, 0.7, 1]) await touch('touchMove', [1, x - 50 + right * part, y + down * part], [2, x + 50 + right * part, y + down * part])
    await expectWindow('after both fingers moved', 0.6, 0.65, 0.5)

    // The second finger goes up. The window stays, and then it goes with the first one.
    await touch('touchEnd', [2, x + 50 + right, y + down])
    await expectWindow('with one finger', 0.6, 0.65, 0.5)
    for (const part of [0.5, 1]) await touch('touchMove', [1, x - 50 + right - right * part, y + down - down * part])
    await expectWindow('after one finger moved', 0.5, 0.5, 0.5)
    await touch('touchEnd', [1, x - 50, y])

    expect(await page.evaluate(() => [window.visualViewport?.scale, window.scrollY, document.querySelector('.light-table')?.scrollTop]), 'The browser moved the page too.').toEqual([1, 0, 0])
    await word(page, 'Keep it').tap()
    await openTableAgain(page)
    await expect(part(page)).toHaveAttribute('aria-valuetext', says(50, 50, 50))
  })
})

for (const [width, height] of WINDOWS) {
  test.describe(`${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height } })

    test(`without WebGL, no control of the light table lies under another thing, ${String(width)}x${String(height)}`, async ({ page }, info) => {
      await start(page)
      await openTable(page, PRINTED)
      await expectFreeControls(page, 'the light table', /^As it was$|^Keep it$/, /^Change nothing$/)
      expect(await table(page).evaluate((root) => root.scrollWidth - root.clientWidth), 'A part of the table is wider than the window.').toBe(0)
      for (let step = 0; step < 8; step++) await page.keyboard.press('-')
      await page.screenshot({ path: info.outputPath('light-table.png') })
    })
  })
}
