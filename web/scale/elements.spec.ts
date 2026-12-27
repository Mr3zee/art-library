import { expect, type Page } from '@playwright/test'
import { ELEMENTS } from '../catalog/elements.ts'
import { drawFrames, groupFrames } from '../catalog/frames.ts'
import { addStand, crop, frame, rectOf, select, setGround } from '../catalog/shots.ts'
import type { WorldElement } from '../catalog/types.ts'
import { logDifference, MOST_DIFFERENT, MOST_VALUES, rest, test } from './room.ts'

/** The catalog of the elements shows each one alone, see `web/catalog/`. Two shoots of the same thing must give the same picture, or nobody can see what changed. */

const find = (id: string): WorldElement => {
  const element = ELEMENTS.find((each) => each.id === id)
  if (!element) throw new Error(`The catalog has no element ${id}.`)
  return element
}

async function open(page: Page, element: WorldElement) {
  // The pointer stays where the last page had it, and a thing under it shines.
  await page.mouse.move(3, 3)
  await page.goto(element.url)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await addStand(page)
}

/** The picture of the browser, so the words on the papers are in it too. */
async function take(page: Page, element: WorldElement): Promise<Buffer> {
  await setGround(page, element.ground)
  const rect = await rectOf(page)
  if (!rect) throw new Error(`${element.id} isn't there.`)
  return crop(page, frame(rect, 600, [400, 500]), 1, true, 1)
}

/** How many values of two pictures differ by more than the browser itself does, and how many colors the picture has. */
const compare = (page: Page, first: Buffer, second: Buffer) => page.evaluate(async ({ urls, limit }) => {
  const [a, b] = await Promise.all(urls.map(async (url) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 0, canvas.width, canvas.height).data
  }))
  if (!a || a.length !== b?.length) throw new Error('The pictures have two sizes.')
  const found = { count: 0, most: 0, colors: new Set<number>() }
  for (const [at, value] of a.entries()) {
    const difference = Math.abs(value - (b[at] ?? 0))
    found.most = Math.max(found.most, difference)
    if (difference > limit) found.count++
    if (at % 4 === 0) found.colors.add(value)
  }
  return { count: found.count, most: found.most, colors: found.colors.size }
}, { urls: [first, second].map((file) => `data:image/png;base64,${file.toString('base64')}`), limit: MOST_DIFFERENT })

const expectSame = async (page: Page, first: Buffer, second: Buffer) => {
  const found = logDifference(await compare(page, first, second))
  expect(found.count).toBeLessThanOrEqual(MOST_VALUES)
  // An empty ground has only a few colors.
  expect(found.colors).toBeGreaterThan(60)
}

for (const id of ['books-lever', 'paper-find-card']) {
  test(`the catalog shows ${id} alone, with the same picture each time`, async ({ page }) => {
    const element = find(id)
    const pictures: Buffer[] = []
    for (let round = 0; round < 2; round++) {
      await open(page, element)
      await element.states[0]?.go?.(page)
      await rest(page)
      await select(page, element, {})
      pictures.push(await take(page, element))
    }
    const [first, second] = pictures
    if (!first || !second) throw new Error('There are no two pictures.')
    await expectSame(page, first, second)
  })
}

test('the catalog records the same frame of a motion each time', async ({ page }) => {
  const element = find('books-bell')
  const pictures: Buffer[] = []
  for (let round = 0; round < 2; round++) {
    await open(page, element)
    await select(page, element, {})
    const before = await take(page, element)
    await page.evaluate(() => { window.holdClock?.(true) })
    await element.motions[0]?.play(page, () => Promise.resolve())
    for (let frames = 0; frames < 20; frames++) await page.evaluate(() => window.stepClock?.())
    pictures.push(await take(page, element))
    // The bell swings, so this frame isn't the one at rest.
    expect((await compare(page, before, pictures.at(-1) ?? before)).count).toBeGreaterThan(MOST_VALUES * 5)
    // The bell is the switch of the sounds, and the browser keeps it for the next visit.
    await page.evaluate(() => {
      window.holdClock?.(false)
      localStorage.clear()
    })
  }
  const [first, second] = pictures
  if (!first || !second) throw new Error('There are no two pictures.')
  await expectSame(page, first, second)
})

test('the frames of a motion show each step alone, though each one has only the changes', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit can show a WebP picture, but it can\'t write one. The catalog takes its pictures with Firefox.')
  const size = { width: 200, height: 120 }
  const steps = [10, 10, 61, 130]
  // A box goes to the right over a ground of stripes, and it waits at its first place.
  const urls = await page.evaluate(({ size, steps }) => steps.map((x) => {
    const canvas = Object.assign(document.createElement('canvas'), size)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    for (let at = 0; at < size.width; at += 40) Object.assign(context, { fillStyle: at % 80 ? '#224466' : '#aa8844' }).fillRect(at, 0, 40, size.height)
    Object.assign(context, { fillStyle: '#ffffff' }).fillRect(x, 31, 40, 40)
    return canvas.toDataURL()
  }), { size, steps })
  const { file, frames } = await drawFrames(page, urls, size, 50, 1400)
  expect(frames.map(({ x, y, width, height }) => [x, y, width, height])).toEqual([[0, 0, 200, 120], [10, 31, 91, 40], [61, 31, 109, 40]])
  expect(frames.map(({ milliseconds }) => milliseconds)).toEqual([100, 50, 1400])
  // The box is at one place at each time. A frame that leaves something of the one before would show two.
  const places = await page.evaluate(async ({ url, frames, size }) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const context = Object.assign(document.createElement('canvas'), size).getContext('2d')
    return frames.map(({ x, y, width, height, left, top }) => {
      context?.drawImage(image, left, top, width, height, x, y, width, height)
      return [20, 80, 150].filter((x) => (context?.getImageData(x, 50, 1, 1).data[2] ?? 0) > 200)
    })
  }, { url: `data:image/webp;base64,${file.toString('base64')}`, frames, size })
  expect(places).toEqual([[20], [80], [150]])
})

test('two things that move far from each other cost only their own rectangles, and each step still shows both', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit can show a WebP picture, but it can\'t write one. The catalog takes its pictures with Firefox.')
  const size = { width: 640, height: 360 }
  const urls = await page.evaluate((size) => [0, 1, 2].map((step) => {
    const context = Object.assign(document.createElement('canvas'), size).getContext('2d')
    if (!context) throw new Error('No canvas')
    Object.assign(context, { fillStyle: '#224466' }).fillRect(0, 0, size.width, size.height)
    Object.assign(context, { fillStyle: '#ffffff' }).fillRect(20 + step * 60, 20, 40, 40)
    context.fillRect(580 - step * 60, 300, 40, 40)
    return context.canvas.toDataURL()
  }), size)
  const { file, frames } = await drawFrames(page, urls, size, 50, 1400)
  const pictures = groupFrames(frames)
  expect(pictures.map((parts) => parts.length)).toEqual([1, 2, 2])
  expect(frames.map(({ milliseconds }) => milliseconds)).toEqual([50, 0, 50, 0, 1400])
  expect(frames.slice(1).every(({ height }) => height === 40)).toBe(true)
  const places = await page.evaluate(async ({ url, pictures, size }) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const context = Object.assign(document.createElement('canvas'), size).getContext('2d')
    const isWhite = (x: number, y: number) => (context?.getImageData(x, y, 1, 1).data[0] ?? 0) > 200
    return pictures.map((parts) => {
      for (const { x, y, width, height, left, top } of parts) context?.drawImage(image, left, top, width, height, x, y, width, height)
      return [[40, 100, 160].filter((x) => isWhite(x, 40)), [600, 540, 480].filter((x) => isWhite(x, 320))]
    })
  }, { url: `data:image/webp;base64,${file.toString('base64')}`, pictures, size })
  expect(places).toEqual([[[40], [600]], [[100], [540]], [[160], [480]]])
})
