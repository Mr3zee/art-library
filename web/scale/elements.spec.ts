import { expect, type Page } from '@playwright/test'
import { ELEMENTS } from '../catalog/elements.ts'
import { addStand, crop, frame, rectOf, select } from '../catalog/shots.ts'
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
  await page.evaluate((ground) => { window.stand.setGround(ground) }, element.ground)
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
