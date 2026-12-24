import { expect, type Page } from '@playwright/test'
import { chromaOf, linearChannels } from '../src/design/contrast.ts'
import { turnLampOff } from './contrast.ts'
import { BOOKS, NIGHTLY, open, rest, test } from './room.ts'

/** A letter with fewer pixels in its ink says nothing: its strokes are thinner than a pixel, so each of them also shows the cloth. */
const LEAST_PIXELS = 20

/** The mean step between two pixels above each other on cloth, from 0 to 255. */
const LEAST_GRAIN = 4

const lettersOf = async (page: Page, contrast: number) => {
  const all = await page.evaluate((contrast) => window.room.readLetters(contrast), contrast)
  return all.filter(({ pixels }) => pixels >= LEAST_PIXELS)
}
const torn = (letters: Awaited<ReturnType<typeof lettersOf>>, least: number) =>
  letters.filter(({ whole }) => whole < least).map(({ title, binding, whole }) => `${title} (${binding}): ${String(Math.round(whole * 100))}%`)

const DENSITIES = [
  { density: 1, books: 4 },
  { density: 2, books: 25 },
] as const
for (const { density, books } of DENSITIES) {
  test.describe(`with ${String(density)} pixels for one CSS pixel`, () => {
    // A letter of a few pixels loses or gains a part with each change of the scale, so the limits below are for this scale.
    test.use({ deviceScaleFactor: process.env['CI'] ? 1 : density, viewport: { width: 1165, height: 660 } })

    test(`the light and the material cut no letter of a spine, density ${String(density)}`, async ({ page }) => {
      await open(page, 0)
      const lit = await lettersOf(page, 1.7)
      expect(lit.length).toBeGreaterThanOrEqual(process.env['CI'] ? 4 : books)
      expect(torn(lit, 0.97)).toEqual([])
      if (density === 2) {
        // The leather with the strongest grain and the brightest jacket have dark letters. The light must not make them pale.
        const difficult = (await lettersOf(page, 2.2)).filter(({ title }) => ['The Goldfinch', 'Kafka on the Shore'].includes(title))
        expect(difficult.length).toBe(process.env['CI'] ? difficult.length : 2)
        expect(torn(difficult, 0.95)).toEqual([])
      }
      await turnLampOff(page)
      await rest(page)
      // At night, the ink and the cloth come near to each other, but no part of a letter goes away.
      expect(torn(await lettersOf(page, 1.03), 0.9)).toEqual([])
    })
  })
}

test.describe('the field behind a title', () => {
  test.use({ deviceScaleFactor: 2 })

  test('the painted field of a cloth spine keeps the threads of the cloth', { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    const grain = await page.evaluate(() => {
      const { engine, books } = window.room
      const book = books.find(({ title }) => title === 'Sapiens')
      if (!book) throw new Error('Sapiens is missing.')
      let scene: import('three').Object3D = engine.field.group
      while (scene.parent) scene = scene.parent
      engine.renderer.render(scene, engine.rig.camera)
      const context = engine.renderer.getContext()
      const ratio = engine.renderer.getPixelRatio()
      // Between the title and the author, in the middle of the spine.
      const [width, height] = [Math.floor((book.right - book.left) * 0.5 * ratio), Math.floor((book.bottom - book.top) * 0.2 * ratio)]
      const pixels = new Uint8Array(width * height * 4)
      const bottom = book.top + (book.bottom - book.top) * 0.72
      context.readPixels(Math.floor((book.left + (book.right - book.left) * 0.25) * ratio), Math.floor(context.drawingBufferHeight - bottom * ratio), width, height, context.RGBA, context.UNSIGNED_BYTE, pixels)
      let sum = 0
      for (let at = 0; at + width * 4 < pixels.length; at += 4) sum += Math.abs((pixels[at] ?? 0) - (pixels[at + width * 4] ?? 0))
      return sum / width / (height - 1)
    })
    expect(grain).toBeGreaterThan(LEAST_GRAIN)
  })
})

test.describe('the spines of a large library', () => {
  test.use({ deviceScaleFactor: process.env['CI'] ? 1 : 2 })

  test('the letters of all scripts and materials are whole on their spines', async ({ page }) => {
    await open(page)
    const bindings = new Set<string>()
    const scripts = { latin: /[a-z]/i, cyrillic: /[а-я]/i, cjk: /[\u3000-\u9fff]/, arabic: /[\u0600-\u06ff]/, hebrew: /[\u0590-\u05ff]/ }
    const seen = new Set<string>()
    for (const shelf of [0, 2, 4, 6]) {
      await page.evaluate((shelf) => {
        window.room.scrollTo('bookcase', shelf * window.room.scroll.row)
      }, shelf)
      await rest(page)
      const letters = await lettersOf(page, 1.6)
      expect(torn(letters, 0.9)).toEqual([])
      for (const { title, binding, isGilded } of letters) {
        bindings.add(isGilded ? `${binding} with gold` : binding)
        for (const [script, pattern] of Object.entries(scripts)) if (pattern.test(title)) seen.add(script)
      }
    }
    expect([...bindings].sort()).toEqual(['CLOTH', 'CLOTH with gold', 'LEATHER', 'LEATHER with gold', 'PAPER'])
    expect([...seen].sort()).toEqual(Object.keys(scripts).sort())
  })

  test('the books of the demo have the colors of cloth and paper', async ({ page }) => {
    await open(page)
    const colors = await page.evaluate(() => window.room.engine.field.places.flatMap(({ book }) => (book.isPlaceholder ? [] : [book.spineColor])))
    const ribbons = await page.evaluate(() => window.room.engine.field.places.flatMap(({ book }) => book.ribbon?.color ?? []))
    expect(colors.length).toBeGreaterThan(BOOKS * 0.9)
    const chromas = colors.map((color) => chromaOf(linearChannels(color)))
    expect(Math.max(...chromas, ...ribbons.map((color) => chromaOf(linearChannels(color))))).toBeLessThan(0.22)
    const strong = chromas.filter((chroma) => chroma > 0.14).length / colors.length
    expect(strong).toBeGreaterThan(0.01)
    expect(strong).toBeLessThan(0.15)
    const tones = colors.map((color) => linearChannels(color).reduce((sum, channel, index) => sum + channel * ([0.2126, 0.7152, 0.0722][index] ?? 0), 0) ** (1 / 3))
    const share = (test: (tone: number) => boolean) => tones.filter(test).length / tones.length
    expect(share((tone) => tone < 0.42)).toBeGreaterThan(0.2)
    expect(share((tone) => tone > 0.75)).toBeGreaterThan(0.15)
    expect(share((tone) => tone >= 0.42 && tone <= 0.75)).toBeGreaterThan(0.15)
  })
})

/**
 * Moves the shelves by one pixel of the screen for each picture, and looks at the same places around the tops of the books. Grain is the
 * difference between a pixel and the four around it. Grain that comes and goes sparkles. The print, the edges, and the slow change of the light move
 * with the books.
 *
 * @returns the mean step back and forth of the grain, from 0 to 255
 */
function readSparkle(page: Page, steps: number) {
  return page.evaluate(async (steps) => {
    const { engine, books, scroll, bays } = window.room
    const travel = engine.travels.bookcase
    const spring = Reflect.get(travel, 'spring') as { jump: (position: number) => void }
    const onMove = Reflect.get(travel, 'onMove') as () => void
    const context = engine.renderer.getContext()
    const ratio = engine.renderer.getPixelRatio()
    const start = scroll.bookcase
    const [bay] = bays
    if (!bay) throw new Error('There is no bay.')
    // The second visible board, because the first one goes behind the edge of the bookcase.
    const board = Math.ceil(start / scroll.row) + 1
    const row = books.filter((book) => book.area === 'bookcase' && book.board === board && book.left >= bay.left && book.right <= bay.right)
    const top = Math.min(...row.map((book) => book.top)) - 6
    const bottom = top + 80
    const [x, width, height] = [bay.left * ratio, (bay.right - bay.left) * ratio, (bottom - top) * ratio].map(Math.floor) as [number, number, number]
    const { left } = engine.room.bookcase
    const pixelMm = 100 / Math.abs(engine.project(left, 0, 0).y - engine.project(left, 100, 0).y) / ratio
    let scene: import('three').Object3D = engine.field.group
    while (scene.parent) scene = scene.parent
    const readGrain = async (step: number) => {
      spring.jump(start + step * pixelMm)
      onMove()
      // The shadows of this place come with its frames.
      for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame)
      engine.renderer.render(scene, engine.rig.camera)
      const pixels = new Uint8Array(width * height * 4)
      context.readPixels(x, Math.floor(context.drawingBufferHeight - bottom * ratio) + step, width, height, context.RGBA, context.UNSIGNED_BYTE, pixels)
      const red = (column: number, line: number) => pixels[(line * width + column) * 4] ?? 0
      const grain = new Float32Array(width * height)
      for (let line = 1; line < height - 1; line++) {
        for (let column = 1; column < width - 1; column++) {
          grain[line * width + column] = red(column, line) - (red(column - 1, line) + red(column + 1, line) + red(column, line - 1) + red(column, line + 1)) / 4
        }
      }
      return grain
    }
    let before = await readGrain(0)
    let now = await readGrain(1)
    let sum = 0
    for (let step = 2; step <= steps; step++) {
      const next = await readGrain(step)
      now.forEach((value, at) => {
        const [first, second] = [value - (before[at] ?? 0), (next[at] ?? 0) - value]
        if (first * second < 0) sum += Math.min(Math.abs(first), Math.abs(second))
      })
      before = now
      now = next
    }
    return sum / now.length / (steps - 1)
  }, steps)
}

test.describe('the tops of the books', () => {
  test.use({ deviceScaleFactor: 2 })

  for (const books of [0, BOOKS]) {
    test(`the tops of the books don't sparkle on a slow way of the shelves, a ${books > 0 ? 'large' : 'small'} library`, { tag: NIGHTLY }, async ({ page }) => {
      await open(page, books)
      expect(await readSparkle(page, 12)).toBeLessThan(0.15)
    })
  }
})
