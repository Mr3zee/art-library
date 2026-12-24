import { expect, type Page } from '@playwright/test'
import { turnLampOff } from './contrast.ts'
import { NIGHTLY, open, openBook, rest, test } from './room.ts'

interface Area { x: number; y: number; width: number; height: number }

/** The brightness of each pixel, from 0 to 255. */
const readTones = async (page: Page, clip: Area) => {
  const image = (await page.screenshot({ scale: 'css', clip })).toString('base64')
  return page.evaluate(async (image) => {
    const picture = new Image()
    picture.src = `data:image/png;base64,${image}`
    await picture.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height })
    const context = canvas.getContext('2d')
    if (!context) throw new Error('There is no canvas.')
    context.drawImage(picture, 0, 0)
    const { data } = context.getImageData(0, 0, picture.width, picture.height)
    return { width: picture.width, tones: Array.from({ length: data.length / 4 }, (_, at) => 0.2126 * (data[at * 4] ?? 0) + 0.7152 * (data[at * 4 + 1] ?? 0) + 0.0722 * (data[at * 4 + 2] ?? 0)) }
  }, image)
}

/** The shadow of the pad ends this far from it, in parts of its height. */
const CONTACT = 0.2

test('the ink pad has one narrow shadow, and its stamp has none beside it', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  for (const light of ['day', 'night']) {
    if (light === 'night') await turnLampOff(page)
    const book = await openBook(page, 'Foundation')
    const pocket = await page.locator('.page-pocket').boundingBox()
    if (!pocket) throw new Error('There is no pocket.')
    // The pocket and the inner side of the cover below it. Its words and the note don't change.
    const clip = { x: Math.round(pocket.x + pocket.width * 0.3), y: Math.round(pocket.y + 3), width: Math.round(pocket.width * 0.7), height: Math.round(pocket.height * 1.15) }
    const before = await readTones(page, clip)
    await book.getByRole('button', { name: 'Write a line' }).click()
    await rest(page)
    const after = await readTones(page, clip)
    const pad = await page.locator('.ink-pad').boundingBox()
    if (!pad) throw new Error('There is no pad.')
    const edge = pad.height * CONTACT
    let checked = 0
    let worst = 0
    after.tones.forEach((tone, at) => {
      const [x, y] = [clip.x + (at % after.width) + 0.5, clip.y + Math.floor(at / after.width) + 0.5]
      const isAtPad = x > pad.x - edge && x < pad.x + pad.width + edge && y > pad.y - edge && y < pad.y + pad.height + edge
      // The handle of the stamp comes to the reader over the lower right side of the pad.
      if (isAtPad || (x > pad.x + pad.width * 0.3 && y > pad.y)) return
      checked++
      worst = Math.max(worst, (before.tones[at] ?? 0) - tone)
    })
    expect(checked, light).toBeGreaterThan(5000)
    expect(worst, `${light}: a place beside the pad is darker than without the pad`).toBeLessThan(8)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(book).toHaveCount(0)
    await rest(page)
  }
})
