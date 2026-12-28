import { expect, type Page } from '@playwright/test'
import { channels, chromaOf, linearChannels } from '../src/design/contrast.ts'
import { parseDesign } from '../src/design/validate.ts'
import design from '../src/design/warm-study.design.json' with { type: 'json' }
import { PRINTED } from '../src/world/books/SpineAtlas.ts'
import { colorsOfSpine } from '../src/world/books/spineColors.ts'
import { turnLampOff } from './contrast.ts'
import { announced, BOOKS, item, lift, NIGHTLY, objectOf, open, pointOf, rest, rowOf, shelfOf, someBook, START_LIMIT, test } from './room.ts'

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
    test.use({ deviceScaleFactor: density, viewport: { width: 1232, height: 698 } })

    test(`the light and the material cut no letter of a spine, density ${String(density)}`, async ({ page }) => {
      await open(page, 0)
      const lit = await lettersOf(page, 1.7)
      expect(lit.length).toBeGreaterThanOrEqual(books)
      expect(torn(lit, 0.97)).toEqual([])
      if (density === 2) {
        // The leather with the strongest grain and the brightest jacket have dark letters. The light must not make them pale.
        const difficult = (await lettersOf(page, 2.2)).filter(({ title }) => ['The Goldfinch', 'Kafka on the Shore'].includes(title))
        expect(difficult.length).toBe(2)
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
      const picture = engine.takePicture()
      const context = engine.renderer.getContext()
      const ratio = engine.renderer.getPixelRatio()
      // Between the title and the author, in the middle of the spine.
      const [width, height] = [Math.floor((book.right - book.left) * 0.5 * ratio), Math.floor((book.bottom - book.top) * 0.2 * ratio)]
      const bottom = book.top + (book.bottom - book.top) * 0.72
      const pixels = picture.read(Math.floor((book.left + (book.right - book.left) * 0.25) * ratio), Math.floor(context.drawingBufferHeight - bottom * ratio), width, height)
      let sum = 0
      for (let at = 0; at + width * 4 < pixels.length; at += 4) sum += Math.abs((pixels[at] ?? 0) - (pixels[at + width * 4] ?? 0))
      return sum / width / (height - 1)
    })
    expect(grain).toBeGreaterThan(LEAST_GRAIN)
  })
})

test.describe('the spines of a large library', () => {
  test.use({ deviceScaleFactor: 2 })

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

  // The trays of the wheel stand far in front of the shelves, near to the lamp. The limits are the ones of the shelves.
  test('the letters on the trays of the wheel are as whole as on the shelves, by day and at night', async ({ page }) => {
    await open(page)
    const seen = new Set<string>()
    for (const [light, contrast] of [['day', 1.6], ['night', 1.03]] as const) {
      if (light === 'night') await turnLampOff(page)
      for (const board of [0, 2, 4, 6]) {
        await page.evaluate((board) => { window.room.engine.travels.cart.goTo(board) }, board)
        await rest(page)
        const letters = (await lettersOf(page, contrast)).filter(({ isOnTray }) => isOnTray)
        expect(torn(letters, 0.9), `${light}, board ${String(board)}`).toEqual([])
        for (const { title } of letters) seen.add(title)
      }
    }
    expect(seen.size).toBeGreaterThan(12)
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
    const readGrain = async (step: number) => {
      spring.jump(start + step * pixelMm)
      onMove()
      // The shadows of this place come with its frames.
      for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame)
      const pixels = engine.takePicture().read(x, Math.floor(context.drawingBufferHeight - bottom * ratio) + step, width, height)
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

/**
 * Looks at the print of one spine in each frame that the room draws: how much of it the graphics card shows, and the ink in the cell of the texture that
 * the spine reads.
 *
 * @returns the least of both during the action. The ink is a part of the ink of before.
 */
async function leastPrint(page: Page, title: string, action: () => Promise<void>) {
  await page.evaluate((title) => {
    const { engine } = window.room
    const { field, picture, renderer, atlas } = engine
    interface Body { part: { rects: { array: Float32Array }; shares: { getY: (index: number) => number } }; rules: { hasPictures?: true }; index: number }
    const { actors } = field as unknown as { actors: Map<string, { place: { book: { itemId: string; title: string } }; drawn: Body[] }> }
    const { target } = atlas as unknown as { target: Parameters<typeof renderer.readRenderTargetPixels>[0] }
    const itemId = [...actors.values()].find(({ place }) => place.book.title === title)?.place.book.itemId ?? ''
    const read = () => {
      const body = actors.get(itemId)?.drawn.find(({ rules }) => rules.hasPictures)
      if (!body) return { share: 0, ink: 0 }
      const { width, height } = atlas.size
      const [x = 0, y = 0, w = 0, h = 0] = body.part.rects.array.slice(body.index * 4, body.index * 4 + 4)
      const [columns, rows] = [Math.floor(w * width), Math.floor(h * height)]
      const pixels = new Uint8Array(columns * rows * 4)
      renderer.readRenderTargetPixels(target, Math.round(x * width), Math.round(y * height), columns, rows, pixels)
      let ink = 0
      for (let at = 3; at < pixels.length; at += 4) if ((pixels[at] ?? 0) > 128) ink++
      return { share: body.part.shares.getY(body.index), ink }
    }
    const before = read()
    const least = { share: before.share, ink: 1, frames: 0, before: before.ink }
    const draw = picture.draw.bind(picture)
    picture.draw = (...values: Parameters<typeof draw>) => {
      draw(...values)
      const now = read()
      least.share = Math.min(least.share, now.share)
      least.ink = Math.min(least.ink, now.ink / before.ink)
      least.frames++
    }
    Object.assign(window, { stopPrint: () => { picture.draw = draw; return least } })
  }, title)
  await action()
  return page.evaluate(() => (Reflect.get(window, 'stopPrint') as () => { share: number; ink: number; frames: number; before: number })())
}

test.describe('the print of a spine is on it in each frame', () => {
  const expectPrint = async (page: Page, title: string, action: () => Promise<void>) => {
    const { share, ink, frames, before } = await leastPrint(page, title, action)
    expect(before, 'the ink before the motion').toBeGreaterThan(100)
    expect(frames, 'the frames of the motion').toBeGreaterThan(5)
    expect.soft(share, `the least visible part of the print of "${title}"`).toBe(1)
    // A new sticker or a new status changes the print a little.
    expect.soft(ink, `the least ink of "${title}"`).toBeGreaterThan(0.5)
  }
  const carry = async (page: Page, title: string, to: string) => {
    const goal = await pointOf(page, to)
    await lift(page, await pointOf(page, title))
    await page.mouse.move(goal.x, goal.y, { steps: 12 })
  }

  test('while the cart refuses the book, and on its way back', async ({ page }) => {
    await open(page, 0)
    await expectPrint(page, 'The Hobbit', async () => {
      await carry(page, 'The Hobbit', 'The Road')
      await expect(announced(page)).toContainText('This book has a line on its card')
      await rest(page)
      await page.mouse.up()
      await rest(page)
    })
  })

  test('on the way to another shelf, and from the cart to a shelf', async ({ page }) => {
    await open(page, 0)
    for (const title of ['Neuromancer', 'The Road']) {
      await expectPrint(page, title, async () => {
        await carry(page, title, 'Sapiens')
        await rest(page)
        await page.mouse.up()
        await rest(page)
      })
      expect(await rowOf(page, title)).toMatch(/^Ideas/)
    }
  })

  test('while the hand takes the book and puts it back, and while the book turns to each position', async ({ page }) => {
    await open(page, 0)
    await expectPrint(page, 'Dune', async () => {
      await lift(page, await pointOf(page, 'Dune'))
      await page.keyboard.press('Escape')
      await page.mouse.up()
      await rest(page)
    })
    await expectPrint(page, 'Sapiens', async () => {
      for (let turn = 0; turn < 3; turn++) {
        await item(page, 'Sapiens').focus()
        await page.keyboard.press('r')
        await rest(page)
      }
    })
  })

  test('while the shelves travel far behind the book in the hand', async ({ page }) => {
    await open(page)
    const book = await someBook(page)
    await expectPrint(page, book.title, async () => {
      // Over the wall, the book has no place on a board. The texts of so many boards need its cell of the texture.
      await lift(page, book)
      const wall = await objectOf(page, 'duster')
      await page.mouse.move(wall.x, wall.y, { steps: 8 })
      await rest(page)
      for (let step = 0; step < 12; step++) {
        await page.keyboard.press('PageDown')
        await rest(page)
      }
      expect(await shelfOf(page)).toBeGreaterThan(12)
      await page.keyboard.press('Escape')
      await page.mouse.up()
      await rest(page)
    })
  })
})

for (const room of ['books', 'films']) {
  test(`the texture of the prints knows everything that a print shows: ${room}`, async ({ page }) => {
    await page.goto(`/?room=${room}&books=300`)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await rest(page)
    const read = await page.evaluate(() => {
      const { field } = window.room.engine
      const { edge } = field.kind
      const context = document.createElement('canvas').getContext('2d')
      if (!context) throw new Error('No canvas')
      const names = new Set<string>()
      for (const { book } of field.places) {
        const watched = new Proxy(book, {
          get: (target, name) => {
            names.add(String(name))
            return Reflect.get(target, name, target) as unknown
          },
        })
        edge.sizeOf(watched)
        edge.plan(context, watched)
        edge.paint(context, watched)
      }
      return [...names]
    })
    expect(read).toContain('title')
    expect(read.filter((name) => !PRINTED.some((each) => each === name))).toEqual([])
  })
}

/** The number of opaque pixels of each color on the print of a book with this title, without an ornament and a sticker. */
const colorsOfPrint = (page: Page, face: 'edge' | 'front', title: string) => page.evaluate(({ face, title }) => {
  const { kind } = window.room.engine.field
  const sapiens = window.room.engine.field.places.find(({ book }) => book.title === 'Sapiens')?.book
  if (!sapiens) throw new Error('Sapiens is missing.')
  const { spineColor, textColor, binding, heightMm, widthMm } = sapiens
  const thicknessMm = 40
  const values = { title, authors: ['Kim'], thicknessMm, ornament: 'NONE', shelfRating: null, ribbon: null, isPlaceholder: false }
  const book = Object.create(sapiens, Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }]))) as typeof sapiens
  const pixels = 8
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('No canvas')
  context.canvas.width = Math.round((face === 'edge' ? thicknessMm : widthMm) * pixels)
  context.canvas.height = Math.round(heightMm * pixels)
  if (face === 'front') kind.front.drawTitle(context, book, context.canvas.width, context.canvas.height)
  else {
    context.scale(pixels, pixels)
    kind.edge.paint(context, book)
  }
  const { data } = context.getImageData(0, 0, context.canvas.width, context.canvas.height)
  const counts: Record<string, number> = {}
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] !== 255) continue
    const color = [data[at], data[at + 1], data[at + 2]].join()
    counts[color] = (counts[color] ?? 0) + 1
  }
  return { look: { spineColor, textColor, binding }, counts: Object.entries(counts).map(([color, count]) => ({ color: color.split(',').map(Number), count })) }
}, { face, title })

/** The hue of a color in one of 12 parts of the circle, or `null` for a gray. */
function hueOf([red = 0, green = 0, blue = 0]: number[]): number | null {
  const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)]
  const range = most - least
  if (range < 40) return null
  const sixth = most === red ? (green - blue) / range + 6 : most === green ? (blue - red) / range + 2 : (red - green) / range + 4
  return Math.round(sixth * 2) % 12
}

for (const face of ['edge', 'front'] as const) {
  test(`an emoji in a title has the colors of the system, and the letters have the ink of the title: ${face}`, async ({ page }) => {
    await open(page, 0)
    const letters = await colorsOfPrint(page, face, 'Sea Stars')
    const ink = channels(colorsOfSpine(letters.look, parseDesign(design).tokens).ink)
    const isInk = ({ color }: { color: number[] }) => color.every((value, at) => Math.abs(value - (ink[at] ?? 0)) <= 2)
    expect(letters.counts.length).toBeGreaterThan(0)
    expect(letters.counts.filter((each) => !isInk(each))).toEqual([])

    const { counts } = await colorsOfPrint(page, face, 'Sea 🚀 🌊 ❤️ Stars')
    const sum = (all: typeof counts) => all.reduce((total, { count }) => total + count, 0)
    expect(sum(counts.filter(isInk))).toBeGreaterThan(sum(letters.counts) * 0.2)
    const others = counts.filter((each) => !isInk(each))
    const hues = new Map<number, number>()
    for (const { color, count } of others) {
      const hue = hueOf(color)
      if (hue !== null) hues.set(hue, (hues.get(hue) ?? 0) + count)
    }
    expect([...hues.values()].filter((count) => count > sum(others) * 0.05).length).toBeGreaterThan(1)
  })
}
