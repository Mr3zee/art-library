import { expect, type Locator, type Page } from '@playwright/test'
import { ringFill } from '../src/world/ratingRing.ts'
import { announced, expectStill, item, NIGHTLY, open, openBook, rest, restTexts, test } from './room.ts'

// The screens of most readers have two pixels for one CSS pixel.
test.use({ deviceScaleFactor: 2 })

const wheel = (page: Page) => page.locator('.stamp-wheel')
const face = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'Quarter' }).getByRole('radio', { name, exact: true })
const number = (book: Locator, whole: number) => book.locator('.entry .page-rating button').nth(whole - 1)
/** The face that the wheel of the 3D scene shows. */
const shownFace = (page: Page) => page.evaluate(() => window.room.engine.stamp.face)

/** Turns the wheel from .00 with clicks, and stamps a number. */
async function stampRating(page: Page, book: Locator, quarters: number) {
  for (let click = 0; click < quarters % 4; click++) await wheel(page).click()
  await number(book, Math.floor(quarters / 4)).click()
  await rest(page)
}

async function save(page: Page, book: Locator) {
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.locator('.entry')).toHaveCount(0)
  await rest(page)
}

/** The camera goes to the book first, when the window is narrow. */
async function openWithKeys(page: Page, title: string) {
  await item(page, title).focus()
  await page.keyboard.press('Enter')
  const book = page.getByRole('dialog', { name: title })
  await expect(book).toHaveAttribute('data-ready', 'true')
  await rest(page)
  return book
}

/** Closes the book, so its spine is in the row again. */
async function putBack(page: Page) {
  await page.keyboard.press('Escape')
  await expect(page.locator('.page')).toHaveCount(0)
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await page.mouse.move(3, 3)
  await rest(page)
}

interface Circle {
  x: number
  y: number
  radius: number
}

/** The ring on the sticker of a book, on the window. The numbers are the ones of `paintSticker`. */
async function ringOnSpine(page: Page, title: string): Promise<Circle> {
  const book = await page.evaluate((title) => window.room.books.find((each) => each.title === title), title)
  if (!book) throw new Error(`${title} isn't in the view.`)
  const scale = (book.bottom - book.top) / book.height
  const width = Math.min(13, book.thickness - 0.9)
  const height = Math.min(13, width * 1.3)
  const radius = width / 2 - Math.max(0.2, width * 0.05) - Math.max(1, width * 0.12) / 2
  return { x: (book.left + book.right) / 2, y: book.bottom - (5.5 + height / 2) * scale, radius: radius * scale }
}

async function ringOnCard(ring: Locator): Promise<Circle> {
  const box = await ring.boundingBox()
  if (!box) throw new Error('There is no ring.')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, radius: (box.width / 2) * 0.86 }
}

/**
 * The green light in the four quarters of a ring, clockwise from the top, from 0 to 255. The red ink takes it away from the
 * paper, by day and at night.
 */
async function quartersOfRing(page: Page, { x, y, radius }: Circle): Promise<number[]> {
  const half = Math.ceil(radius + 4)
  const clip = { x: Math.floor(x) - half, y: Math.floor(y) - half, width: 2 * half, height: 2 * half }
  const picture = (await page.screenshot({ clip })).toString('base64')
  return page.evaluate(
    async ({ picture, x, y, radius, size }) => {
      const bytes = Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const context = canvas.getContext('2d')
      if (!context) return []
      context.drawImage(image, 0, 0)
      const scale = image.width / size
      return [0, 1, 2, 3].map((quarter) => {
        let sum = 0
        let count = 0
        for (let degrees = 25; degrees <= 65; degrees += 5) {
          const angle = ((quarter * 90 + degrees) * Math.PI) / 180
          // The band of the filled part. A thin line takes only a small part of its light.
          for (const share of [0.88, 0.94, 1, 1.06, 1.12]) {
            const [, green = 0] = context.getImageData(Math.floor((x + Math.sin(angle) * radius * share) * scale), Math.floor((y - Math.cos(angle) * radius * share) * scale), 1, 1).data
            sum += green
            count++
          }
        }
        return sum / count
      })
    },
    { picture, x: x - clip.x, y: y - clip.y, radius, size: clip.width },
  )
}

/** The filled quarters in comparison with the ring of a whole rating. */
const filled = (ring: number[], empty: number[], share: number) => ring.map((green, quarter) => green < (empty[quarter] ?? 0) * share)
const expected = (quarters: number) => [0, 1, 2, 3].map((quarter) => quarter < quarters % 4)

test('a whole rating is one press, and the wheel of the stamp adds the quarters', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Hyperion')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await rest(page)
  await number(book, 8).click()
  await expect(number(book, 8)).toHaveAttribute('aria-pressed', 'true')
  await expect(book.getByRole('button', { name: '8 of 10', exact: true })).toHaveCount(1)
  await save(page, book)
  await expect(item(page, 'Hyperion')).toContainText('rated 8 of 10')

  // Without a rating, a turn of the wheel prints nothing.
  await book.getByRole('button', { name: 'Write a line' }).click()
  await rest(page)
  await wheel(page).click()
  await wheel(page).click()
  await wheel(page).click()
  await expect(face(page, '.75')).toHaveAttribute('aria-checked', 'true')
  await expect(book.locator('.entry .page-ring')).toHaveCount(0)
  await number(book, 8).click()
  await expect(book.getByRole('button', { name: '8.75 of 10', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await save(page, book)
  await expect(book.getByRole('img', { name: 'Rated 8.75 of 10' })).toHaveCount(1)
  await expect(item(page, 'Hyperion')).toContainText('rated 8.75 of 10')
  await expectStill(page)
})

test('the wheel of the stamp shows a number on each of its faces', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Hyperion')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await rest(page)
  // The picture that the material of the wheel has on the graphics card. The stamp with a word has the same materials.
  const faces = await page.evaluate(() => {
    const { materials, renderer } = window.room.engine
    const { map } = materials.wheelFace
    if (!map) throw new Error('The wheel has no picture.')
    const { width, height } = map.image as HTMLCanvasElement
    const context = (map.image as HTMLCanvasElement).getContext('2d')
    if (!context) throw new Error('The picture of the wheel has no context.')
    const isSent = (renderer.properties.get(map) as { __version?: number }).__version === map.version
    return [0, 1, 2, 3].map((face) => {
      // The groove at the edge of a face is dark too, so it stays out.
      const { data } = context.getImageData(0, Math.round((face + 0.1) * (height / 4)), width, Math.round(height / 5))
      const reds = Array.from({ length: data.length / 4 }, (_, pixel) => ((data[pixel * 4 + 3] ?? 0) === 255 ? data[pixel * 4] ?? 0 : null)).filter((red) => red !== null)
      const share = (count: number) => count / (data.length / 4)
      return { isSent, hasPaper: share(reds.filter((red) => red > 200).length) > 0.5, hasInk: share(reds.filter((red) => red < 100).length) > 0.02 }
    })
  })
  expect(faces).toEqual(Array.from({ length: 4 }, () => ({ isSent: true, hasPaper: true, hasInk: true })))
})

test('a press on the stamped number removes the rating, and the wheel goes back to .00', { tag: NIGHTLY }, async ({ page }) => {
  const title = "The Hitchhiker's Guide to the Galaxy"
  await open(page, 0)
  // The wheel has another face from the book before.
  const other = await openBook(page, 'Good Omens')
  await other.getByRole('button', { name: /^Change the line of/ }).click()
  await rest(page)
  expect(await shownFace(page)).toBe(2)
  await page.keyboard.press('Escape')
  await putBack(page)

  const book = await openBook(page, title)
  await expect(book.getByRole('img', { name: 'Rated 8.75 of 10' })).toHaveCount(2)
  await book.getByRole('button', { name: /^Change the line of .*2025/ }).click()
  await rest(page)
  expect(await shownFace(page)).toBe(3)
  await book.getByRole('button', { name: '8.75 of 10', exact: true }).click()
  await expect(book.locator('.entry [aria-pressed="true"]')).toHaveCount(0)
  await rest(page)
  expect(await shownFace(page)).toBe(0)
  await save(page, book)
  await expect(book.getByRole('img', { name: 'Rated 8.75 of 10' })).toHaveCount(1)
  await expect(item(page, title)).not.toContainText('rated')
})

test('the print on the card and the sticker on the spine show the same quarters', { tag: NIGHTLY }, async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, 0)
  const seen: { card: number[]; form: number[]; spine: number[] }[] = []
  for (const quarters of [32, 33, 34, 35]) {
    const book = await openBook(page, 'Hyperion')
    if (seen.length === 0) await book.getByRole('button', { name: 'Write a line' }).click()
    else await book.getByRole('button', { name: /^Change the line of/ }).click()
    await rest(page)
    if (seen.length === 0) await number(book, 8).click()
    // The stamp falls again after the last turn of the wheel.
    else await wheel(page).click()
    await expect(number(book, 8).locator(`path[d="${ringFill((quarters % 4) as 0, 0.86)}"]`)).toHaveCount(quarters === 32 ? 0 : 1)
    await page.mouse.move(3, 3)
    await rest(page)
    // The ink is dry after its animation.
    await page.evaluate(() => Promise.all(document.getAnimations().map((each) => each.finished.catch(() => undefined))))
    const form = await quartersOfRing(page, await ringOnCard(book.locator('.entry .page-ring:not([data-change="covered"])')))
    await save(page, book)
    const card = await quartersOfRing(page, await ringOnCard(book.locator('.page-line .page-ring')))
    await putBack(page)
    seen.push({ form, card, spine: await quartersOfRing(page, await ringOnSpine(page, 'Hyperion')) })
  }
  const [empty] = seen
  if (!empty) throw new Error('There is no picture.')
  seen.forEach((each, quarters) => {
    expect(filled(each.form, empty.form, 0.75), `the form, ${String(quarters)}`).toEqual(expected(quarters))
    expect(filled(each.card, empty.card, 0.75), `the card, ${String(quarters)}`).toEqual(expected(quarters))
    expect(filled(each.spine, empty.spine, 0.75), `the spine, ${String(quarters)}`).toEqual(expected(quarters))
  })
})

test('the quarters are different on the thinnest spine', { tag: NIGHTLY }, async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)
  const thin = await page.evaluate(() => {
    const { top, bottom } = window.room.openings.bookcase
    return window.room.books.filter((each) => each.area === 'bookcase' && each.top > top - 4 && each.bottom < bottom + 4).sort((a, b) => a.thickness - b.thickness)[0]
  })
  if (!thin) throw new Error('There is no book.')
  expect(thin.thickness).toBeLessThanOrEqual(9)
  const rings: number[][] = []
  for (const quarters of [32, 33, 34, 35]) {
    const book = await openWithKeys(page, thin.title)
    await book.getByRole('button', { name: 'Write a line' }).click()
    await rest(page)
    await stampRating(page, book, quarters)
    await save(page, book)
    await putBack(page)
    rings.push(await quartersOfRing(page, await ringOnSpine(page, thin.title)))
  }
  rings.forEach((ring, quarters) => {
    expect(filled(ring, rings[0] ?? [], 0.85), `${String(quarters)}: ${ring.map(Math.round).join()} against ${(rings[0] ?? []).map(Math.round).join()}`).toEqual(expected(quarters))
  })
})

test('a new rating draws the text of one spine again', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  const title = await page.evaluate(() => window.room.books.find((each) => each.area === 'bookcase' && each.thickness > 14)?.title ?? '')
  const book = await openBook(page, title)
  await book.getByRole('button', { name: 'Write a line' }).click()
  await rest(page)
  await restTexts(page)
  const before = await page.evaluate(() => window.room.stats)
  await stampRating(page, book, 35)
  await save(page, book)
  await putBack(page)
  const after = await page.evaluate(() => window.room.stats)
  // The line is there before the server has it, and then again with its ID.
  expect(after.texts - before.texts).toBeLessThanOrEqual(2)
  expect(after.textBytes).toBe(before.textBytes)
})

test('the keyboard sets, changes, and hears each part of a rating', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openWithKeys(page, 'Hyperion')
  await book.getByRole('button', { name: 'Write a line' }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('8')
  const heard = book.locator('.entry [role="status"]')
  await expect(heard).toHaveText('8 of 10')
  await page.keyboard.press('ArrowDown')
  await expect(heard).toHaveText('8.75 of 10')
  await expect(book.getByRole('button', { name: '8.75 of 10', exact: true })).toBeFocused()

  // The wheel is a control of its own. Its focus mark is round the wheel of the scene.
  await face(page, '.75').focus()
  await page.keyboard.press('ArrowDown')
  await expect(face(page, '.50')).toBeFocused()
  await expect(face(page, '.50')).toHaveAttribute('aria-checked', 'true')
  await expect(heard).toHaveText('8.5 of 10')
  await rest(page)
  expect(await shownFace(page)).toBe(2)
  await page.keyboard.press('9')
  await expect(heard).toHaveText('9.5 of 10')
  await page.keyboard.press('0')
  await expect(heard).toHaveText('10 of 10')
  await expect(face(page, '.00')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(heard).toHaveText('No rating is above 10.')
  await rest(page)
  expect(await shownFace(page)).toBe(0)
  await page.keyboard.press('7')
  await page.keyboard.press('Space')
  await expect(heard).toHaveText('7.25 of 10')

  await book.getByRole('button', { name: 'Write it down' }).press('Enter')
  await expect(item(page, 'Hyperion')).toContainText('rated 7.25 of 10')
  await expect(announced(page)).toContainText('is on the card')
  await rest(page)
  await page.keyboard.press('Enter')
  await rest(page)
  await page.locator('.stamp-wheel [tabindex="0"]').focus()
  await page.keyboard.press('Escape')
  await expect(book.locator('.entry')).toHaveCount(0)
  await expect(book.locator('button:focus')).toHaveCount(1)
})

test('the mouse wheel, a drag, and a finger turn the wheel in both directions', { tag: NIGHTLY }, async ({ page, browserName }) => {
  await open(page, 0)
  const book = await openBook(page, 'Hyperion')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await rest(page)
  const box = await wheel(page).boundingBox()
  if (!box) throw new Error('There is no wheel.')
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  // With two pixels for one CSS pixel, Playwright sends a half of the way to Chromium.
  const notch = browserName === 'chromium' ? 200 : 100
  await page.mouse.wheel(0, notch)
  await expect(face(page, '.25')).toHaveAttribute('aria-checked', 'true')
  await page.mouse.wheel(0, notch)
  await expect(face(page, '.50')).toHaveAttribute('aria-checked', 'true')
  await page.mouse.wheel(0, -notch)
  await expect(face(page, '.25')).toHaveAttribute('aria-checked', 'true')
  await page.mouse.down()
  await page.mouse.move(x, y - 36, { steps: 6 })
  await expect(face(page, '.75')).toHaveAttribute('aria-checked', 'true')
  await page.mouse.move(x, y - 18, { steps: 3 })
  await expect(face(page, '.50')).toHaveAttribute('aria-checked', 'true')
  // The end of a drag isn't a click, also outside of the pad, and a pointer that only passes turns nothing.
  await page.mouse.move(x + box.width, y - 18)
  await page.mouse.up()
  await page.mouse.move(x, y + 20)
  await page.mouse.move(x, y - 18, { steps: 4 })
  await expect(face(page, '.50')).toHaveAttribute('aria-checked', 'true')
  await rest(page)
  expect(await shownFace(page)).toBe(2)
  await expect(book).toHaveCount(1)
  // A browser sends no click after the way of a finger. The pointer that comes next must not turn the wheel.
  await page.evaluate(([x, y]) => {
    const target = document.querySelector<HTMLElement>('.stamp-wheel')
    // Only a pointer that exists can be captured, so the finger has the number of the mouse.
    target?.addEventListener('pointermove', ({ pointerId }) => {
      const send = (type: string, clientY: number, buttons: number, pointerType = 'touch') =>
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, pointerType, clientX: x, clientY, buttons, button: 0 }))
      send('pointerdown', y, 1)
      send('pointermove', y - 20, 1)
      send('pointerup', y - 20, 0)
      send('pointermove', y + 40, 0, 'mouse')
    }, { once: true })
  }, [x, y] as const)
  await page.mouse.move(x, y)
  await expect(face(page, '.75')).toHaveAttribute('aria-checked', 'true')
  await expect(face(page, '.75')).toHaveAttribute('tabindex', '0')
  // A screen reader presses a face, and not the wheel. The finger before it doesn't matter.
  await face(page, '.25').dispatchEvent('click')
  await expect(face(page, '.25')).toHaveAttribute('aria-checked', 'true')
})

test('the old print stays until the stamp brings the new one', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Hyperion')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await rest(page)
  await number(book, 8).click()
  await rest(page)
  const seen = await page.evaluate(async () => {
    const target = document.querySelector<HTMLElement>('.stamp-wheel')
    const shown = () => [...document.querySelectorAll<SVGElement>('.entry .page-ring')].filter((ring) => Number(getComputedStyle(ring).opacity) > 0.5).map((ring) => (ring.querySelector('path') ? 'filled' : 'empty')).join()
    const states: string[] = []
    const start = performance.now()
    target?.click()
    while (performance.now() - start < 2500) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const state = shown()
      if (states.at(-1) !== state) states.push(state)
    }
    return states
  })
  expect(seen).toEqual(['empty', 'filled'])
})

test('the wheel and the stamp go through nothing', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  for (const [width, height] of [[1150, 650], [820, 600]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const book = await openWithKeys(page, 'Hyperion')
    await page.evaluate(() => { window.room.watchCollisions() })
    await book.getByRole('button', { name: 'Write a line' }).click()
    await rest(page)
    await stampRating(page, book, 14)
    await wheel(page).click()
    await rest(page)
    // The wheel turns while the stamp is in the air. Both presses are in the page, because the way of the stamp is short.
    await page.evaluate(async () => {
      document.querySelectorAll<HTMLElement>('.entry .page-rating button')[4]?.click()
      for (let frame = 0; frame < 5; frame++) await new Promise((resolve) => requestAnimationFrame(resolve))
      if (!window.room.isMoving) throw new Error('The stamp is not on its way.')
      document.querySelector<HTMLElement>('.stamp-wheel')?.click()
    })
    await rest(page)
    // The stamp falls again after the last turn.
    await expect(number(book, 5).locator('.page-ring[data-change="lands"] path')).toHaveCount(0)
    await rest(page)
    expect(await shownFace(page)).toBe(0)
    await save(page, book)
    const report = await page.evaluate(() => window.room.stopCollisions())
    expect(report?.samples).toBeGreaterThan(100)
    expect(report?.collisions).toEqual([])
    await putBack(page)
  }
})

test('the sticker has the rating of the line "Not finished"', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Neuromancer')
  await book.getByRole('button', { name: 'Not finished? Write why' }).click()
  await rest(page)
  await stampRating(page, book, 32)
  await save(page, book)
  await putBack(page)
  const empty = await quartersOfRing(page, await ringOnSpine(page, 'Neuromancer'))
  await openBook(page, 'Neuromancer')
  await book.getByRole('button', { name: 'Change the line “Not finished”' }).click()
  await rest(page)
  await wheel(page).click()
  await wheel(page).click()
  await rest(page)
  await save(page, book)
  await expect(item(page, 'Neuromancer')).toContainText('rated 8.5 of 10')
  await putBack(page)
  expect(filled(await quartersOfRing(page, await ringOnSpine(page, 'Neuromancer')), empty, 0.8)).toEqual(expected(34))
})
