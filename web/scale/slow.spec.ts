import { expect } from '@playwright/test'
import { expectReady, expectStill, findProblems, NIGHTLY, open, pass, pointOf, rest, slowFrames, test } from './room.ts'

// The fast clock would hide the slow frames.
test.use({ clock: 'real' })

/** One frame of a computer without a graphics card. */
const FRAME_MS = 250
/** The way to the reader and the turn of the cover need about 1.7 seconds, and a slow frame shows a tenth of a second. */
const MOST_FRAMES = 26

test('a slow computer opens a book in a few frames, and it still shows the whole motion', async ({ page }) => {
  await open(page, 0)
  await slowFrames(page, FRAME_MS)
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

test('the page of a book comes in parts while the book moves, so no frame has the whole work', async ({ page }) => {
  await open(page, 0)
  const parts = await page.evaluate(() => {
    const parts: { card: number; title: number; ring: number } = { card: 0, title: 0, ring: 0 }
    Object.assign(window, { parts })
    let frame = 0
    const isShown = (selector: string) => (document.querySelector<HTMLElement>(selector)?.offsetWidth ?? 0) > 0
    const look = () => {
      frame++
      if (!parts.card && isShown('.page-card')) parts.card = frame
      if (!parts.title && isShown('.page-title')) parts.title = frame
      if (!parts.ring && document.querySelector<SVGElement>('.page-ring')?.style.translate) parts.ring = frame
      if (document.querySelector('.page')?.getAttribute('data-ready') !== 'true') requestAnimationFrame(look)
    }
    look()
    return parts
  })
  expect(parts).toEqual({ card: 0, title: 0, ring: 0 })
  const { x, y } = await pointOf(page, 'Foundation')
  await page.mouse.click(x, y)
  await expectReady(page, page.getByRole('dialog', { name: 'Foundation' }))
  const { card, title, ring } = await page.evaluate(() => Reflect.get(window, 'parts') as { card: number; title: number; ring: number })
  expect(card, 'The card never came.').toBeGreaterThan(0)
  expect(title, 'The title page came with the card.').toBeGreaterThan(card)
  expect(ring, 'The ring of the rating has no place.').toBeGreaterThan(0)
})

test('the books of a tidy-up fly in more than one frame, also on a slow computer', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  await slowFrames(page, FRAME_MS)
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
  test('a slow computer keeps all pixels and all shadows in a motion, and it draws nothing at rest', { tag: NIGHTLY }, async ({ page }) => {
    await open(page)
    const textures = await page.evaluate(() => window.room.stats.textures)
    await slowFrames(page, 120)
    const seen = await page.evaluate(async () => {
      const { room } = window
      const seen: string[] = []
      for (let step = 0; step < 6; step++) {
        room.engine.travels.bookcase.stepBy(1)
        while (room.isMoving) {
          await new Promise(requestAnimationFrame)
          const { ratio, shadow } = room.sharpness
          seen.push(`${String(ratio)} ${String(shadow)} ${String(room.engine.picture.keepsShadows)}`)
        }
      }
      return { frames: seen.length, kinds: [...new Set(seen)] }
    })
    expect(seen.frames).toBeGreaterThan(20)
    expect(seen.kinds).toEqual(['2 2048 false'])
    await expectStill(page)
    const frames = await page.evaluate(() => window.room.frames)
    await pass(page, 10_000)
    expect(await page.evaluate(() => window.room.frames)).toBe(frames)
    expect(await page.evaluate(() => window.room.stats.textures)).toBeLessThanOrEqual(textures)
  })
})
