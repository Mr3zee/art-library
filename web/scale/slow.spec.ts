import { expect, type Page } from '@playwright/test'
import { expectReady, expectStill, findProblems, NIGHTLY, open, pointOf, rest, test } from './room.ts'

/** One frame of a computer without a graphics card. */
const FRAME_MS = 250
/** The way to the reader and the turn of the cover need about 1.7 seconds, and a slow frame shows a tenth of a second. */
const MOST_FRAMES = 26

/** Makes each frame as slow as on a computer without a graphics card, on each computer. */
const slowFrames = (page: Page) =>
  page.evaluate((milliseconds) => {
    const { renderer } = window.room.engine
    const draw = renderer.render.bind(renderer)
    renderer.render = (...values: Parameters<typeof draw>) => {
      const end = performance.now() + milliseconds
      draw(...values)
      while (performance.now() < end);
    }
  }, FRAME_MS)

test('a slow computer opens a book in a few frames, and it still shows the whole motion', async ({ page }) => {
  await open(page, 0)
  await slowFrames(page)
  await page.evaluate(() => {
    const { engine } = window.room
    const ways: number[] = []
    Object.assign(window, { ways })
    const tick = engine.tick.bind(engine)
    engine.tick = (seconds) => {
      tick(seconds)
      if (engine.pulled.progress > 0 && document.querySelector('.page')?.getAttribute('data-ready') !== 'true') ways.push(engine.pulled.progress + engine.pulled.openAngle)
    }
  })
  const { x, y } = await pointOf(page, 'Foundation')
  await page.mouse.click(x, y)
  await expectReady(page, page.getByRole('dialog', { name: 'Foundation' }))
  const ways = await page.evaluate(() => Reflect.get(window, 'ways') as number[])
  expect(ways.length, 'The motion is too slow.').toBeLessThan(MOST_FRAMES)
  // P-103: the reader sees the book on its way and the cover while it opens.
  expect(ways.filter((way) => way > 0.05 && way < 0.95).length, 'The way to the reader').toBeGreaterThanOrEqual(3)
  expect(ways.filter((way) => way > 1.05 && way < 1.95).length, 'The turn of the cover').toBeGreaterThanOrEqual(3)
})

test('the books of a tidy-up fly in more than one frame, also on a slow computer', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  await slowFrames(page)
  await page.locator('[data-object="duster"]').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menu', { name: 'Sort the shelf The long shelf' })).toBeVisible()
  await rest(page)
  await page.evaluate(() => {
    const { engine } = window.room
    const flying = { frames: 0 }
    Object.assign(window, { flying })
    const tick = engine.tick.bind(engine)
    engine.tick = (seconds) => {
      tick(seconds)
      if (window.room.books.some(({ mode }) => mode === 'flight')) flying.frames++
    }
  })
  await page.keyboard.press('Enter')
  await expect(page.locator('[aria-live]')).toContainText('The long shelf is tidy.')
  await rest(page)
  expect(await page.evaluate(() => (Reflect.get(window, 'flying') as { frames: number }).frames)).toBeGreaterThan(8)
  expect(await findProblems(page)).toEqual([])
})

test.describe('on a screen with two pixels for one', () => {
  test.use({ deviceScaleFactor: 2 })
  test('a computer without a graphics card moves with few pixels and rests with one for one', { tag: NIGHTLY }, async ({ page }) => {
    await open(page)
    const inMotion = await page.evaluate(async () => {
      const { room } = window
      room.crawl()
      room.engine.travels.bookcase.stepBy(1)
      const seen: number[] = []
      while (room.isMoving) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        seen.push(room.sharpness.ratio)
      }
      return Math.min(...seen)
    })
    expect(inMotion).toBe(0.5)
    await expectStill(page)
    expect((await page.evaluate(() => window.room.sharpness)).ratio).toBe(1)
  })
})
