import { expect, type Page } from '@playwright/test'
import { open, openBook, rest, test } from './room.ts'

/** The whole ratings. The 10 has two digits. */
const NUMBERS = Array.from({ length: 10 }, (_, index) => index + 1)

interface Ink {
  /** The width and the height of the picture, in its pixels. */
  width: number
  height: number
  /** The middle of the box of the ink, from the left upper corner. */
  x: number
  y: number
}

/**
 * Finds the box of the dark ink of a picture. An edge is a part of a pixel: the first and the last column and row count
 * with the share of ink in them.
 */
function inkOf(page: Page, url: string): Promise<Ink> {
  return page.evaluate(async (url) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const { width, height } = image
    const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('There is no canvas.')
    context.drawImage(image, 0, 0)
    const data = context.getImageData(0, 0, width, height).data
    // A picture of the atlas is clear around the sticker.
    const light = Array.from({ length: width * height }, (_, at) => ((data[at * 4 + 3] ?? 0) < 250 ? NaN : 0.3 * (data[at * 4] ?? 0) + 0.6 * (data[at * 4 + 1] ?? 0) + 0.1 * (data[at * 4 + 2] ?? 0)))
    const solid = light.filter((value) => !Number.isNaN(value)).sort((a, b) => a - b)
    const paper = solid[Math.floor(solid.length / 2)] ?? 0
    const ink = solid[Math.floor(solid.length * 0.002)] ?? 0
    const columns = new Array<number>(width).fill(0)
    const rows = new Array<number>(height).fill(0)
    light.forEach((value, at) => {
      const share = Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, (paper - value) / (paper - ink)))
      columns[at % width] = Math.max(columns[at % width] ?? 0, share)
      rows[Math.floor(at / width)] = Math.max(rows[Math.floor(at / width)] ?? 0, share)
    })
    const middle = (shares: number[]) => {
      // The grain of the paper is weaker than this.
      const first = shares.findIndex((share) => share > 0.25)
      const last = shares.findLastIndex((share) => share > 0.25)
      if (first < 0) throw new Error('There is no ink.')
      return (first + 1 - (shares[first] ?? 0) + last + (shares[last] ?? 0)) / 2
    }
    return { width, height, x: middle(columns), y: middle(rows) }
  }, url)
}

/** The offsets of the number on the stickers, in pixels of the spine texture, for the thinnest and the widest spine. */
async function stickerOffsets(page: Page) {
  const thicknesses = await page.evaluate(() => {
    const all = window.room.engine.field.places.map(({ book }) => book.thicknessMm)
    return [Math.min(...all), Math.max(...all)]
  })
  const offsets: { name: string; x: number; y: number }[] = []
  for (const thickness of thicknesses) {
    for (const whole of NUMBERS) {
      for (const quarter of whole === 10 ? [0] : [0, 1, 2, 3]) {
        // Ten pixels for one pixel of the texture make the box of the ink exact.
        const url = await page.evaluate(([quarters, thickness]) => window.room.paintStickerInk(quarters ?? 0, thickness ?? 0, 10), [whole * 4 + quarter, thickness])
        const ink = await inkOf(page, url)
        offsets.push({ name: `${String(whole)} and ${String(quarter)} quarters on ${String(thickness)} mm`, x: (ink.x - ink.width / 2) / 10, y: (ink.y - ink.height / 2) / 10 })
      }
    }
  }
  return offsets
}

/** The offsets of the printed numbers in their rings on the card, in CSS pixels. */
async function cardOffsets(page: Page) {
  const book = await openBook(page, 'Hyperion')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await rest(page)
  // Only the number in the ring is in the picture.
  await page.addStyleTag({ content: '.page-ring { visibility: hidden } .page-rating button:not([data-stamped="true"]) { color: transparent !important } .page-rating button { outline: none !important }' })
  const offsets: { name: string; x: number; y: number }[] = []
  for (const whole of NUMBERS) {
    const number = book.locator('.entry .page-rating button').nth(whole - 1)
    await number.click()
    await page.mouse.move(3, 3)
    await rest(page)
    await page.evaluate(() => Promise.all(document.getAnimations().map((each) => each.finished.catch(() => undefined))))
    const ring = await number.locator('.page-ring:not([data-change="covered"])').boundingBox()
    if (!ring) throw new Error('There is no ring.')
    const clip = { x: Math.floor(ring.x), y: Math.floor(ring.y), width: Math.ceil(ring.width) + 1, height: Math.ceil(ring.height) + 1 }
    const ink = await inkOf(page, `data:image/png;base64,${(await page.screenshot({ clip })).toString('base64')}`)
    const scale = ink.width / clip.width
    offsets.push({ name: String(whole), x: ink.x / scale + clip.x - (ring.x + ring.width / 2), y: ink.y / scale + clip.y - (ring.y + ring.height / 2) })
  }
  return offsets
}

const outside = (offsets: readonly { name: string; x: number; y: number }[], limit: number) =>
  offsets.filter(({ x, y }) => Math.abs(x) > limit || Math.abs(y) > limit).map(({ name, x, y }) => `${name}: ${x.toFixed(2)} across, ${y.toFixed(2)} down`)

for (const density of [1, 2]) {
  test.describe(`at density ${String(density)}`, () => {
    test.use({ deviceScaleFactor: density })

    test(`each number is in the center of its ring, on the card and on the sticker, density ${String(density)}`, async ({ page }) => {
      test.slow()
      await page.setViewportSize({ width: 1440, height: 900 })
      await open(page, 0)
      const stickers = await stickerOffsets(page)
      const card = await cardOffsets(page)
      expect(outside(stickers, 0.75), 'stickers, in pixels of the texture').toEqual([])
      expect(outside(card, 0.5), 'card, in CSS pixels').toEqual([])
    })
  })
}
