import { expect, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { drawFrames } from '../catalog/frames.ts'
import { writePage, type Entry } from '../catalog/html.ts'
import type { Result } from '../catalog/results.ts'
import { test } from './silent.ts'

/** The page of the catalog, opened from the disk as a reader can do it. It has one element, whose motion is a white box that goes to the right. */

const STAMP = 'aaaaaaaa, 2026-12-26 10:00 UTC'
const SIZE = { width: 320, height: 200 }
const STEPS = [20, 80, 140, 200, 260]
/** The box is over one of these points in each frame, 10 pixels right of its edge. */
const POINTS = STEPS.map((x) => x + 10)

/** @param marks the marks in the database, or `null` for a page without one */
async function openPage(page: Page, directory: (name: string) => string, marks: Record<string, { pictures: string; at: string }> | null) {
  const urls = await page.evaluate(({ size, steps }) => steps.map((x) => {
    const context = Object.assign(document.createElement('canvas'), size).getContext('2d')
    if (!context) throw new Error('No canvas')
    Object.assign(context, { fillStyle: '#224466' }).fillRect(0, 0, size.width, size.height)
    Object.assign(context, { fillStyle: '#ffffff' }).fillRect(x, 80, 20, 40)
    return context.canvas.toDataURL()
  }), { size: SIZE, steps: STEPS })
  const { file, frames } = await drawFrames(page, urls, SIZE, 50, 1400)
  const still = { state: 'At rest', light: 'day', view: 'front', file: '', ...SIZE, zoom: 1 } as const
  const result: Result = {
    id: 'box', commit: 'aaaaaaaa', date: '2026-12-26T10:00:00.000Z', seconds: 1, notes: [], errors: [], stills: [still],
    motions: [{ motion: 'Goes', how: 'Press it.', light: 'day', sheet: '', frames, strip: '', ...SIZE, stripWidth: 1, stripHeight: 1, milliseconds: 250 }],
  }
  const entry = (id: string): Entry => ({
    element: { id, name: id, room: 'books', zone: 'Zone', files: [], url: '/', ground: 'air', parts: [], items: [], papers: [], states: [], motions: [] },
    audit: { id, name: id, state: 'Not checked', findings: [], changed: null, commit: null },
    result, stamp: STAMP,
    sheet: { name: 'box.webp', ...SIZE, stills: { 'At rest, front, day': { x: 0, y: 0, ...SIZE } }, strips: { 'Goes, day': { x: 0, y: 0, ...SIZE } }, motions: { 'Goes, day': { file: 'box.webp', ...SIZE, frames } } },
  })
  writeFileSync(directory('box.webp'), file)
  writeFileSync(directory('index.html'), writePage(['box', 'other', 'third'].map(entry), [], { commit: 'aaaaaaaa', date: result.date, files: [], elements: {}, changed: null, before: null }))
  if (marks) {
    await page.addInitScript((start) => {
      const store = new Map(Object.entries(start))
      let tell = () => undefined as unknown
      const collection = {
        doc: (id: string) => ({
          set: (value: (typeof start)[string]) => { store.set(id, value); tell(); return Promise.resolve() },
          delete: () => { store.delete(id); tell(); return Promise.resolve() },
        }),
        onSnapshot: (listen: (all: unknown) => void) => {
          tell = () => { listen({ docs: [...store].map(([id, value]) => ({ id, data: () => value })) }) }
          setTimeout(tell, 20)
        },
      }
      Object.assign(window, { store, claude: { use: () => Promise.resolve({ collection: () => collection }) } })
    }, marks)
  }
  const errors: string[] = []
  page.on('pageerror', ({ message }) => errors.push(message))
  await page.goto(`file://${directory('index.html')}`)
  return errors
}

/** The points that the white box covers now. A page from the disk can't read its own canvas, so the picture is one of the browser. */
async function placesOf(page: Page, selector: string) {
  const shot = await page.locator(selector).screenshot()
  // An empty page can read the picture.
  const desk = await page.context().newPage()
  const found = await desk.evaluate(async ({ url, points }) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const context = Object.assign(document.createElement('canvas'), { width: 320, height: 200 }).getContext('2d')
    context?.drawImage(image, 0, 0, 320, 200)
    return points.flatMap((x, index) => ((context?.getImageData(x, 100, 1, 1).data[0] ?? 0) > 170 ? [index + 1] : []))
  }, { url: `data:image/png;base64,${shot.toString('base64')}`, points: POINTS })
  await desk.close()
  return found
}

test('the page of the catalog steps through the frames of a motion', async ({ page }, info) => {
  const errors = await openPage(page, (name) => info.outputPath(name), null)
  const motion = page.locator('#box .player')
  const press = (name: string) => motion.getByRole('button', { name, exact: true }).click()
  const words = motion.locator('output')
  await motion.scrollIntoViewIfNeeded()
  // It plays by itself.
  await expect(words).toHaveText('Frame 3 of 5')
  await press('Pause')
  await motion.getByRole('slider').fill('1')
  await expect(words).toHaveText('Frame 1 of 5')
  for (const frame of [2, 3]) {
    await press('Next frame')
    await expect(words).toHaveText(`Frame ${String(frame)} of 5`)
    expect(await placesOf(page, '#box .player canvas')).toEqual([frame])
  }
  await press('Previous frame')
  expect(await placesOf(page, '#box .player canvas')).toEqual([2])
  await press('Previous frame')
  await press('Previous frame')
  await expect(words).toHaveText('Frame 5 of 5')
  await motion.getByRole('slider').fill('4')
  expect(await placesOf(page, '#box .player canvas')).toEqual([4])

  // The large picture starts at the same frame, and it has the same steps.
  await motion.locator('.picture').click()
  const full = page.locator('#full')
  await expect(full.locator('output')).toHaveText('Frame 4 of 5')
  await full.getByRole('button', { name: 'Previous frame' }).click()
  await expect(full.locator('output')).toHaveText('Frame 3 of 5')
  expect(await placesOf(page, '#full canvas')).toEqual([3])
  await full.getByRole('button', { name: 'Close' }).click()
  await expect(full).toBeHidden()
  await press('Play')
  await expect(words).toHaveText('Frame 2 of 5')
  expect(errors).toEqual([])
})

test('the page of the catalog works without a database, and says so', async ({ page }, info) => {
  const errors = await openPage(page, (name) => info.outputPath(name), null)
  await expect(page.locator('#no-reviews')).toHaveText('The page has no database here, so it shows no review marks. All other parts work.')
  await expect(page.locator('#reviews')).toBeHidden()
  await expect(page.locator('.review').first()).toBeHidden()
  await page.getByRole('radio', { name: /^Findings open/ }).check()
  await expect(page.locator('#nothing')).toBeVisible()
  expect(errors).toEqual([])
})

test('the page of the catalog keeps the marks of the reader', async ({ page }, info) => {
  const errors = await openPage(page, (name) => info.outputPath(name), { box: { pictures: STAMP, at: '2026-12-26T12:00:00.000Z' }, other: { pictures: 'bbbbbbbb, 2026-12-20 10:00 UTC', at: '2026-12-20T12:00:00.000Z' } })
  const badge = (id: string) => page.locator(`#${id} .review .badge`)
  await expect(badge('box')).toHaveText('Reviewed 26 Dec 2026')
  await expect(badge('other')).toHaveText('Needs re-review: new pictures')
  await expect(badge('third')).toHaveText('Not reviewed yet')
  await expect(page.locator('#no-reviews')).toBeHidden()

  const choose = (name: RegExp) => page.locator('#reviews').getByRole('radio', { name }).check()
  const shown = () => page.locator('article:not(.fault):visible').evaluateAll((all) => all.map(({ id }) => id))
  await choose(/^Needs your review 2/)
  expect(await shown()).toEqual(['other', 'third'])
  await choose(/^Needs re-review 1/)
  expect(await shown()).toEqual(['other'])
  await choose(/^Reviewed 1/)
  expect(await shown()).toEqual(['box'])
  await choose(/^All/)

  await page.locator('#third').getByRole('button', { name: 'Mark as reviewed' }).click()
  await expect(badge('third')).toHaveText(/^Reviewed \d/)
  expect(await page.evaluate(() => (window as unknown as { store: Map<string, { pictures: string }> }).store.get('third')?.pictures)).toBe(STAMP)
  await page.locator('#box').getByRole('button', { name: 'Undo' }).click()
  await expect(badge('box')).toHaveText('Not reviewed yet')
  expect(await page.evaluate(() => (window as unknown as { store: Map<string, unknown> }).store.has('box'))).toBe(false)
  expect(errors).toEqual([])
})
