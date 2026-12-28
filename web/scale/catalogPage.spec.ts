import { expect, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { writePage, type Entry } from '../catalog/html.ts'
import type { Result } from '../catalog/results.ts'
import type { Step } from '../catalog/review.ts'
import type { Terms } from '../catalog/terms.ts'
import { test } from './silent.ts'

// The page has no room, so the CI needs no quarter of the pixels here. With it, the full size would be four times as wide as the window.
test.use({ deviceScaleFactor: 1 })

/** The page of the catalog, opened from the disk as a reader can do it. It has one element, whose motion is a white box that goes to the right. */

const STAMP = 'aaaaaaaa, 2026-12-26 10:00 UTC'
/** The second shoot had another ground, and the third one another motion and a new state. */
const HISTORY: Step[] = [
  { stamp: '99999999, 2026-12-18 10:00 UTC', build: 'one', changed: [], added: [] },
  { stamp: 'bbbbbbbb, 2026-12-20 10:00 UTC', build: 'two', changed: [{ of: 'Goes', view: 'motion', light: 'day' }], added: [{ of: 'At rest', view: 'front', light: 'day' }] },
  { stamp: STAMP, build: 'three', changed: [], added: [], note: 'The box has a wall' },
]
const SIZE = { width: 320, height: 200 }
/** The box is over one of these points in each frame. */
const POINTS = [30, 90, 150, 210, 270]
/** A white box goes to the right over blue in five frames. `drawFrames` made it in Firefox, because WebKit can show a WebP and can't write one. */
const BOX = 'UklGRtICAABXRUJQVlA4IMYCAACwLwCdASpQAWABPpFEnEmlpCKhKkgAsBIJZ27hc9UmXMOD+06En15+v2gNn/z//dAJ3N8AfIBT/ognxup73y1AJrsxPpuz//psxPpk+tZz39jbv6ao0WjzwvxqwkVfnGecu7u7u7u7u7s++zzl3d3d3d3d3dn32ecu7u7u7u7u7s++YqiKjQMcWJu7u7u7uzO5NizLaMzMzMzMzLsR/fu2CIiIiIiIiIYuXYxQUju7u7u7u7ukCyxIEzMzMzMzMzKG2Wf7xMzMzMzMzMrJZNlM5ERERERERD4cAd/JmZmZmZmZmYdIRhprsxPpuz//psxPpuz//psxPkTbqASrEfrEdp8/jiJeChaqczKdjfjiCP2UgBc+OWK7/ussfHk1NkqpD2hDxEQ+G//75lXdR1CI57aKJotJQzD//mz5Ppuz/1+0xPpuzgV7iSNuoBXChBqhbZTQI5i1rWta1asLE46h1fsVVVVVVVVVVU3KUS9a7u7u7u7jSf+yHUAmjPirOv//////+8AA/vj//x7/AH//OcEsL52zUN5KD45lullaOTSwsZMG/AfHMt0srRyaWFjJg34C+Tvx2SW+MTbYAAAB6JN9qAOOpQAcEQsAv0ftDj9G++6iAGI/MtgC5elQAm4OEpn+MMA4AUTf2AgfQgAuT54BNiwwC2+Sw+lIeUHZDK5QdkMrlB2QyuUHy/x/9A+8G6jShVspshykcsPoBUx/PKcAv+SyP+Out249WMhqpvt5TgF/yXQlRYoTWEWtHgVjs7yh/h5YnuuPdajygzSH0bgwwldAHedEZiBchuRJGuYgWhzzx4eyH520dz4/1Nu5a+tFYoqCQMQF15eN3Dry+8rHhhf/0y44qHsamT4bxWqRa70B0opOlRvrF6KoUydy/1AADMQW2ini77oAAqUjXYpbZYEegVpUnlT5NU4DV3yIAAAAAA=='
const FRAMES = [
  { x: 0, y: 0, width: 320, height: 200, left: 8, top: 8, milliseconds: 50 },
  { x: 20, y: 80, width: 80, height: 40, left: 8, top: 232, milliseconds: 50 },
  { x: 80, y: 80, width: 80, height: 40, left: 104, top: 232, milliseconds: 50 },
  { x: 140, y: 80, width: 80, height: 40, left: 200, top: 232, milliseconds: 50 },
  { x: 200, y: 80, width: 80, height: 40, left: 8, top: 296, milliseconds: 1400 },
]

const TERMS: Terms = {
  things: [
    { name: 'White box', also: ["the box's ring"], text: 'A box that goes to the right.', where: 'Zone', elements: ['box'] },
    { name: 'Lid', text: 'The upper side of the box.', where: 'On the box', shownIn: ['box', 'gone'] },
    { name: 'Lift', text: 'It carries a box.', where: 'Zone', planned: ['P-1'] },
  ],
  motions: [{ name: 'Goes', text: 'It moves to the right.', shownIn: ['other'] }],
  work: [{ name: 'Ring road', text: 'A word of the work.' }],
}

/** @param marks the marks in the database, or `null` for a page without one */
async function openPage(page: Page, directory: (name: string) => string, marks: Record<string, { pictures: string; at: string }> | null) {
  const still = { state: 'At rest', light: 'day', view: 'front', file: '', ...SIZE, zoom: 1, look: '', mask: null } as const
  const result: Result = {
    id: 'box', commit: 'aaaaaaaa', date: '2026-12-26T10:00:00.000Z', seconds: 1, notes: [], errors: [], stills: [still],
    motions: [{ motion: 'Goes', how: 'Press it.', light: 'day', sheet: '', frames: FRAMES, ...SIZE, milliseconds: 250, mask: null }],
  }
  const entry = (id: string): Entry => ({
    element: { id, name: id, room: 'books', zone: 'Zone', files: [], url: '/', ground: 'air', parts: [], items: [], papers: [], states: [], motions: [] },
    audit: { id, name: id, state: 'Not checked', findings: [], changed: null, commit: null },
    result, look: { stamp: STAMP, shot: STAMP, history: HISTORY },
    sheet: { name: 'box.webp', ...SIZE, stills: { 'At rest, front, day': { x: 0, y: 0, ...SIZE } }, motions: { 'Goes, day': { file: 'box.webp', ...SIZE, frames: FRAMES } } },
  })
  writeFileSync(directory('box.webp'), Buffer.from(BOX, 'base64'))
  writeFileSync(directory('index.html'), writePage(['box', 'other', 'third'].map(entry), [], { commit: 'aaaaaaaa', date: result.date, files: [], elements: {}, changed: null, before: null }, TERMS))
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
async function placesOf(page: Page, selector: string, points: readonly number[] = POINTS) {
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
  }, { url: `data:image/png;base64,${shot.toString('base64')}`, points })
  await desk.close()
  return found
}

test('the page of the catalog steps through the frames of a motion', async ({ page }, info) => {
  const errors = await openPage(page, (name) => info.outputPath(name), null)
  const motion = page.locator('#box .player')
  const press = (name: string) => motion.getByRole('button', { name, exact: true }).click()
  const words = motion.locator('output')
  await motion.scrollIntoViewIfNeeded()
  // It plays by itself. The last frame stays the longest, so a check can see it.
  await expect(words).toHaveText('Frame 5 of 5')
  await press('Pause')
  await motion.getByRole('slider').fill('1')
  await expect(words).toHaveText('Frame 1 of 5')
  for (const frame of [2, 3]) {
    await press('Next frame')
    await expect(words).toHaveText(`Frame ${String(frame)} of 5`)
    await expect.poll(() => placesOf(page, '#box .player canvas')).toEqual([frame])
  }
  await press('Previous frame')
  await expect.poll(() => placesOf(page, '#box .player canvas')).toEqual([2])
  await press('Previous frame')
  await press('Previous frame')
  await expect(words).toHaveText('Frame 5 of 5')
  await motion.getByRole('slider').fill('4')
  await expect.poll(() => placesOf(page, '#box .player canvas')).toEqual([4])

  // The large picture starts at the same frame, and it has the same steps.
  await motion.locator('.picture').click()
  const full = page.locator('#full')
  await expect(full.locator('output')).toHaveText('Frame 4 of 5')
  await full.getByRole('button', { name: 'Previous frame' }).click()
  await expect(full.locator('output')).toHaveText('Frame 3 of 5')
  await expect.poll(() => placesOf(page, '#full canvas')).toEqual([3])
  await full.getByRole('button', { name: 'Close' }).click()
  await expect(full).toBeHidden()
  await press('Play')
  await expect(words).toHaveText('Frame 5 of 5')
  expect(errors).toEqual([])
})

test('the page of the catalog draws the steps of a motion beside each other from its frames', async ({ page }, info) => {
  const errors = await openPage(page, (name) => info.outputPath(name), null)
  // One step takes a fifth of the picture. The places are the ones of the box in each of the five steps.
  const inStep = (step: number) => POINTS.map((x) => (step * 320 + x) / 5)
  const steps = page.locator('#box').getByRole('button', { name: 'Steps of: Goes, day' })
  await steps.scrollIntoViewIfNeeded()
  for (const step of [0, 1, 2, 3, 4]) await expect.poll(() => placesOf(page, '#box .strip canvas', inStep(step))).toEqual([step + 1])

  // The full size has 2400 pixels, and a picture of the browser shows only the part in the window.
  await page.setViewportSize({ width: 2500, height: 800 })
  await steps.click()
  for (const step of [0, 2, 4]) await expect.poll(() => placesOf(page, '#full canvas', inStep(step))).toEqual([step + 1])
  await expect(page.locator('#full .stepper')).toHaveCount(0)
  await page.locator('#full').getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#full')).toBeHidden()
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
  const errors = await openPage(page, (name) => info.outputPath(name), { box: { pictures: STAMP, at: '2026-12-26T12:00:00.000Z' }, other: { pictures: '99999999, 2026-12-18 10:00 UTC', at: '2026-12-20T12:00:00.000Z' } })
  const badge = (id: string) => page.locator(`#${id} .review .badge`).first()
  await expect(badge('box')).toHaveText('Reviewed 26 Dec 2026')
  await expect(badge('other')).toHaveText('Needs re-review')
  await expect(page.locator('#other .reason')).toHaveText('Changed since the pictures of 99999999, 2026-12-18 10:00 UTC: the motion "Goes". New since the pictures of 99999999, 2026-12-18 10:00 UTC: "At rest" (front by day). In the same build, 2 other elements changed too.')
  await expect(page.locator('#box .reason')).toBeHidden()
  await expect(page.locator('#box .notes')).toHaveText('Only the catalog shows it in another way than before: The box has a wall.')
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

  await page.locator('#third').getByRole('button', { name: 'Mark as reviewed' }).first().click()
  await expect(badge('third')).toHaveText(/^Reviewed \d/)
  expect(await page.evaluate(() => (window as unknown as { store: Map<string, { pictures: string }> }).store.get('third')?.pictures)).toBe(STAMP)
  await page.locator('#box').getByRole('button', { name: 'Undo' }).first().click()
  await expect(badge('box')).toHaveText('Not reviewed yet')
  expect(await page.evaluate(() => (window as unknown as { store: Map<string, unknown> }).store.has('box'))).toBe(false)
  expect(errors).toEqual([])
})

test('the page of the catalog keeps a mark on older pictures that look the same', async ({ page }, info) => {
  const errors = await openPage(page, (name) => info.outputPath(name), { box: { pictures: 'bbbbbbbb, 2026-12-20 10:00 UTC', at: '2026-12-20T12:00:00.000Z' } })
  await expect(page.locator('#box .review .badge').first()).toHaveText('Reviewed 20 Dec 2026')
  await expect(page.locator('#box .reason')).toBeHidden()
  expect(errors).toEqual([])
})

test('the page of the catalog has a second review button below the last picture', async ({ page }, info) => {
  const errors = await openPage(page, (name) => info.outputPath(name), {})
  const buttons = page.locator('#box').getByRole('button', { name: /^(Mark as reviewed|Undo)$/ })
  await expect(buttons).toHaveText(['Mark as reviewed', 'Mark as reviewed'])
  const [picture, button] = [await page.locator('#box .picture').last().boundingBox(), await buttons.last().boundingBox()]
  expect(button?.y).toBeGreaterThan((picture?.y ?? Infinity) + (picture?.height ?? 0) - 1)
  await buttons.last().click()
  await expect(page.locator('#box .review .badge')).toHaveText([/^Reviewed \d/, /^Reviewed \d/])
  await expect(buttons).toHaveText(['Undo', 'Undo'])
  await buttons.last().click()
  await expect(page.locator('#box .review .badge')).toHaveText(['Not reviewed yet', 'Not reviewed yet'])
  expect(errors).toEqual([])
})

test('the page of the catalog has a dictionary with a search', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const errors = await openPage(page, (name) => info.outputPath(name), null)
  await page.getByRole('link', { name: 'Dictionary of names' }).click()
  const field = page.getByRole('searchbox', { name: 'Find a name' })
  await expect(field).toBeInViewport()
  const shown = () => page.locator('.term:visible h4').allTextContents()
  expect(await shown()).toEqual(['White box', 'Lid', 'Lift Planned, P-1', 'Goes', 'Ring road'])
  // The small picture is a part of the sheet of the element.
  await expect.poll(() => placesOf(page, '#term-white-box canvas')).not.toEqual([])
  await expect(page.locator('#term-lift canvas')).toHaveCount(0)

  // A phone writes this apostrophe.
  await field.fill('The Box’s RING')
  expect(await shown()).toEqual(['White box'])
  await field.fill('ring')
  await expect(page.locator('#found')).toHaveText('2 of 5 entries')
  await field.fill('upper')
  expect(await shown()).toEqual(['Lid'])
  await field.fill('zebra')
  await expect(page.locator('#no-term')).toBeVisible()

  // A link to an entry that the search hides shows all entries again.
  await page.locator('#box').getByRole('link', { name: 'White box' }).click()
  await expect(page.locator('#term-white-box')).toBeInViewport()
  await expect(field).toHaveValue('')
  await expect(page.locator('#term-lid .links a')).toHaveText(['box'])
  await page.locator('#term-goes .links a').click()
  await expect(page.locator('#other h3')).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(errors).toEqual([])
})
