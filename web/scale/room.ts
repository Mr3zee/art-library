import { expect, test as current, type Locator, type Page } from '@playwright/test'
import { SOFTWARE_DENSITY } from '../scripts/browserArgs.ts'
import { within } from '../scripts/limits.ts'
import type { RoomProbe } from '../src/world/testHook.ts'
import { clockOf } from './silent.ts'

declare global {
  interface Window {
    room: RoomProbe
    /** Only with the fast clock: 1 starts and -1 ends a wait that nobody has to see. */
    setHurry?: (change: 1 | -1) => void
    /**
     * The time stands still, and `stepClock` gives the page one frame. The real clock has neither, so the test needs `test.use({ clock: 'counted' })`.
     * Call them without `?.`: a test without the clock must fail.
     */
    holdClock: (isHolding: boolean) => void
    stepClock: () => Promise<void>
    /** The test holds a script that loads after the shutter is gone, so `rest` doesn't wait for it. */
    holdsLateScript?: boolean
  }
}

export { test } from './silent.ts'
export { isbnOf } from './stress.ts'

/** `pnpm test:scale:full` checks all sizes of the window and all stops of the shelves. */
export const IS_FULL = Boolean(process.env['SCALE_FULL'])

/** The CI has no graphics card and needs about 20 seconds only to load the room, so it skips these tests in a pull request. */
export const NIGHTLY = '@nightly'

/**
 * A test that measures how fast the room is. It has the real clock, and it runs when no other test does. On a busy machine it is "not
 * measured", see `measure.ts`. A test that only counts frames or that waits for a time of the page doesn't need this tag.
 */
export const ALONE = '@alone'

export const BOOKS = 2000
export const CART_BOOKS = 150
/** A part of a millimeter, and a pixel on the screen. */
const TOLERANCE = 1

const ALL_WINDOWS = [
  [1150, 650], [1000, 600], [2560, 1100], [834, 1112], [1300, 700], [1440, 900], [1920, 1080], [390, 844],
] as const
export const WINDOWS = IS_FULL ? ALL_WINDOWS : ALL_WINDOWS.slice(0, 4)

/** @param crated the books in the crate at the start, or `full` */
export async function open(page: Page, books = BOOKS, crated: number | 'full' = 0, { wings = '' } = {}) {
  await page.goto(`/?crate=${String(crated)}${books > 0 ? `&books=${String(books)}` : ''}${wings && `&wings=${wings}`}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

const LONG_WAIT = 60_000

/**
 * Lets time pass for the page. `page.waitForTimeout` waits for real time, and the page can have a faster clock, see `scale/clock.ts`. Only the
 * `counted` clock skips a wait in the CI and in `pnpm test:scale`, so a long wait needs it.
 */
export async function pass(page: Page, milliseconds: number) {
  if (milliseconds > LONG_WAIT && clockOf(page.context()) !== 'counted') {
    throw new Error(`A wait of ${String(milliseconds / 1000)} s needs test.use({ clock: 'counted' }). With another clock, the CI waits for the real time.`)
  }
  await page.evaluate(async (time) => {
    window.setHurry?.(1)
    await new Promise((resolve) => setTimeout(resolve, time))
    window.setHurry?.(-1)
  }, milliseconds)
}

/** The room can take this time to start and to come to rest. The first frames of a room take about 50 seconds on a runner of the CI. */
export const START_LIMIT = within(90_000, 300)

/**
 * Waits until the shutter is gone, the start is complete, and the canvas has the size of the window and its last picture, and draws no frames anymore.
 * A script that loads late can still give the room a new object, and the library of the next room renders the app again.
 */
export async function rest(page: Page) {
  await page.waitForTimeout(100)
  await page.evaluate(async (limit) => {
    const isStill = () => {
      const canvas = document.querySelector('canvas')
      return !document.getElementById('first') && 'room' in window && canvas?.clientWidth === window.innerWidth && canvas.clientHeight === window.innerHeight && window.room.isSettled && (window.room.isStartComplete || window.holdsLateScript === true)
    }
    const start = performance.now()
    let frames = -1
    const first = 'room' in window ? window.room.frames : 0
    window.setHurry?.(1)
    for (let still = 0; still < 10; ) {
      const time = performance.now() - start
      if (time > limit) {
        const state = 'room' in window ? `It drew ${String(window.room.frames - first)} frames, and ${window.room.isMoving ? 'something moves' : 'nothing moves'}.` : 'It never started.'
        throw new Error(`The room doesn't come to rest in ${String(Math.round(time / 1000))} s. ${state}${document.getElementById('first') ? ' The shutter is still there.' : ''}${'room' in window && !window.room.isStartComplete ? ' The start is not complete.' : ''}`)
      }
      await new Promise((resolve) => requestAnimationFrame(resolve))
      still = isStill() && window.room.frames === frames ? still + 1 : 0
      frames = 'room' in window ? window.room.frames : -1
    }
    window.setHurry?.(-1)
  }, START_LIMIT)
}

/**
 * The test alone gives a state to these objects of the room, for example the light of the lamp. Without it, each render of the app gives them the state of
 * the app again, and a render can come at any time, for example with an answer of the server.
 */
export const holdObjects = (page: Page, ...names: (keyof RoomProbe['engine']['description']['objects'])[]) =>
  page.evaluate((names) => {
    const { objects } = window.room.engine.description
    for (const name of names) {
      const object = objects[name]
      if (!object) throw new Error(`This room has no object "${name}".`)
      object.update = () => undefined
    }
  }, names)

/** Opens the library in a browser without WebGL. Behind the shutter, the lists are there but inert, and `press` of Playwright sends a key to nothing then. */
export async function openWithoutScene(page: Page, address = '/') {
  await page.addInitScript(() => {
    const getContext = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (this: HTMLCanvasElement, ...values: unknown[]) => unknown
    Reflect.set(HTMLCanvasElement.prototype, 'getContext', function (this: HTMLCanvasElement, type: string, ...values: unknown[]) {
      return type.startsWith('webgl') ? null : getContext.call(this, type, ...values)
    })
  })
  await page.goto(address)
  await expect(page.locator('.world:not([inert])')).toBeVisible({ timeout: START_LIMIT })
}

/** Turns the wheel. Chromium divides the way by the density of a test, so the page would get four times as much in the CI. */
export const wheel = (page: Page, y: number) => page.mouse.wheel(0, process.env['CI'] ? y * SOFTWARE_DENSITY : y)

/** Makes each frame as slow as on a computer without a graphics card, on each computer. */
export const slowFrames = (page: Page, milliseconds: number) =>
  page.evaluate((milliseconds) => {
    const { picture } = window.room.engine
    const draw = picture.draw.bind(picture)
    picture.draw = (...values: Parameters<typeof draw>) => {
      const end = performance.now() + milliseconds
      draw(...values)
      while (performance.now() < end);
    }
  }, milliseconds)

/**
 * The texts of the hidden boards come at rest, when the browser has nothing else to do. A question in each frame would keep it busy with the fast
 * clock of the tests, so this one has pauses.
 */
export const restTexts = (page: Page) => page.waitForFunction(() => !window.room.engine.atlas.hasWork, undefined, { polling: 100 })

/**
 * The largest difference between the kept picture of the room and a complete new one, from 0 to 255. Almost all values are equal. The shader of
 * the cans can still read a little of another picture at a round side, so a new text there changes a few values. The books have no such difference.
 */
export const MOST_DIFFERENT = 2
/** The most values that differ in one frame. */
export const MOST_VALUES = 100

/** With `DIFFERENCE_LOG=1`, a test says the difference that it found. */
export function logDifference<Found extends { count: number; most: number }>(found: Found): Found {
  if (process.env['DIFFERENCE_LOG']) console.log(`difference ${String(found.most)} in ${String(found.count)} values: ${current.info().title}`)
  return found
}

/**
 * Gives each item that the reader doesn't see a red text and a red front. The room draws no frame, as after a pause of the reader.
 *
 * @returns the number of the texts, and of the fronts that stay
 */
export const paintHidden = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  interface Slot { book: Parameters<typeof engine.atlas.find>[0]; isUrgent: boolean }
  const atlas = engine.atlas as unknown as { slots: Map<unknown, Slot>; queue: Set<Slot>; context: CanvasRenderingContext2D; paint: (seconds: number) => void }
  const shelf = Reflect.get(engine.field, 'covers') as {
    face: { width: number; height: number }
    free: { small: number[]; large: number[] }
    entries: Map<string, { index: number; isLarge: boolean }>
    paintEntry: (entry: object, hasMipmaps: boolean) => void
  }
  const slots = [...atlas.slots.values()]
  const hidden = slots.filter(({ isUrgent }) => !isUrgent)
  atlas.context.fillText = () => { atlas.context.fillStyle = 'red'; atlas.context.fillRect(-1000, -1000, 5000, 5000) }
  for (const slot of hidden) atlas.queue.add(slot)
  atlas.paint(Infinity)
  // A book in the view can keep its drawn title when its picture is there, so the picture that it shows counts, and not its best one.
  const actors = Reflect.get(engine.field, 'actors') as Map<string, { picture: string | null }>
  const cellOf = ({ index, isLarge }: { index: number; isLarge: boolean }) => `${isLarge ? 'large' : 'small'} ${String(index)}`
  const seen = new Set(slots.filter(({ isUrgent }) => isUrgent).flatMap(({ book }) => {
    const entry = shelf.entries.get(actors.get(book.itemId)?.picture ?? '')
    return entry ? [cellOf(entry)] : []
  }))
  const { width, height } = shelf.face
  const image = Object.assign(document.createElement('canvas'), { width, height, naturalWidth: width, naturalHeight: height })
  const context = image.getContext('2d')
  if (context) Object.assign(context, { fillStyle: 'red' }).fillRect(0, 0, width, height)
  const others = [...(['small', 'large'] as const).flatMap((size) => shelf.free[size].map((index) => ({ index, isLarge: size === 'large' }))), ...shelf.entries.values()].filter((cell) => !seen.has(cellOf(cell)))
  for (const { index, isLarge } of others) shelf.paintEntry({ index, isLarge, image, title: null }, index === others.at(-1)?.index)
  return { texts: hidden.length, covers: seen.size }
})

/** The books that overlap, that leave their board, or that have no text. */
export async function findProblems(page: Page) {
  await restTexts(page)
  return page.evaluate((tolerance) => {
    const { engine, books, openings } = window.room
    const { row, plank, space } = engine.room
    const problems: string[] = []
    const boards = new Map<string, typeof books>()
    for (const book of books) {
      const place = book.position === 'standing' ? undefined : engine.field.visible.find((each) => each.place.book.itemId === book.itemId)?.place
      const x = place?.x ?? book.x
      const bay = engine.room.bays.findIndex(({ left, right }) => x >= left - tolerance && x <= right + tolerance)
      const area = book.area === 'cart' ? { left: engine.room.cart.boardLeft, right: engine.room.cart.boardLeft + engine.room.cart.boardWidth } : engine.room.bays[bay]
      const id = `${book.itemId} ${book.title.slice(0, 30)}`
      if (!book.hasText) problems.push(`${id} has no text.`)
      if (place) {
        // The item lies on others, or it shows its front. Its place is a region of the board.
        const region = engine.field.spaceOf(place)
        if (!area || region.left < area.left - tolerance || region.right > area.right + tolerance) problems.push(`${id} leaves its board.`)
        if (region.top > engine.field.floorOf(place) + space) problems.push(`${id} is higher than its board.`)
        continue
      }
      const key = [book.area, book.board, book.area === 'cart' ? 0 : bay].join()
      boards.set(key, [...(boards.get(key) ?? []), book])
      if (!area || book.x < area.left - tolerance || book.x + book.thickness > area.right + tolerance) problems.push(`${id} leaves its board.`)
      // The trays of the wheel go around its axle. Their places have unit tests.
      const floor = book.area === 'cart' ? engine.field.floorOf(book) : engine.room.opening.top - (book.board + 1) * row + plank + window.room.scroll.bookcase
      // A can stands in the groove of its board.
      const rise = engine.field.kind.positionsOf({ thickness: book.thickness, height: book.height, depth: 0 }).standing?.rise ?? 0
      if (Math.abs(book.y - floor - rise) > tolerance) problems.push(`${id} doesn't stand on its board.`)
      if (book.height > space) problems.push(`${id} is higher than its board.`)
      const opening = openings[book.area]
      const isVisible = book.bottom <= opening.bottom + 2 && book.top >= opening.top - 2
      if (isVisible && (book.left < opening.left - 20 || book.right > opening.right + 20)) problems.push(`${id} leaves the furniture.`)
    }
    // The covers of two books next to each other don't share pixels, except for the perspective at their edges.
    for (const row of boards.values()) {
      row.sort((a, b) => a.left - b.left)
      row.forEach((book, index) => {
        const before = row[index - 1]
        if (before && before.lean === 0 && book.lean === 0 && book.left < before.right - 2) problems.push(`${book.title.slice(0, 30)} covers ${before.title.slice(0, 30)}.`)
      })
    }
    return [...problems, ...window.room.findCollisions(), ...window.room.findWideTexts().map((text) => `A text is too wide: ${text}`)].slice(0, 20)
  }, TOLERANCE)
}

export const places = (page: Page) =>
  page.evaluate(() => window.room.books.map(({ itemId, area, board, x }) => [itemId, area, board, Math.round(x * 100)].join()).sort())

/** Drags the label of a shelf to the place of another one. It is announced with its old place. */
export async function moveShelf(page: Page, name: string, to: string) {
  const [start, end] = [await objectOf(page, await labelOf(page, name)), await objectOf(page, await labelOf(page, to))]
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 6 })
  await page.mouse.up()
}

export const item = (page: Page, title: string) => page.locator('.mirror [data-item]', { hasText: title }).first()

/** The middle of a book on the screen. */
export async function pointOf(page: Page, title: string) {
  const point = await page.evaluate((text) => {
    const book = window.room.books.find((each) => each.title === text)
    return book && { x: (book.left + book.right) / 2, y: (book.top + book.bottom) / 2 }
  }, title)
  if (!point) throw new Error(`${title} isn't in the view.`)
  return point
}

export const rowOf = (page: Page, title: string) =>
  page.evaluate((text) => {
    const button = [...document.querySelectorAll('.mirror [data-item]')].find((each) => each.textContent.startsWith(text))
    return button?.closest('section')?.getAttribute('aria-label') ?? null
  }, title)

/** Moves a book by hand: the browser sends the events of a mouse. */
export async function lift(page: Page, book: { x: number; y: number }) {
  await page.mouse.move(book.x, book.y)
  await page.mouse.down()
  await page.mouse.move(book.x + 12, book.y + 8, { steps: 4 })
  await page.waitForFunction(() => window.room.books.some((each) => each.mode === 'hand'))
}

/** A finger on the canvas. */
export const touch = (page: Page, type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', x: number, y: number) =>
  page.evaluate(
    ([type, x, y]) => {
      const isUp = type === 'pointerup' || type === 'pointercancel'
      const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: isUp ? 0 : 1 })
      document.querySelector('canvas')?.dispatchEvent(event)
    },
    [type, x, y] as const,
  )

/** A book of a fully visible board, thick enough for a pointer. */
export async function someBook(page: Page, area: 'bookcase' | 'cart' = 'bookcase', offset = 0) {
  const book = await page.evaluate(
    ([area, offset]) => {
      const { top, bottom } = window.room.openings[area]
      // After a far jump, the turn of the wheel isn't the number of the board.
      const board = Math.ceil(area === 'cart' ? window.room.engine.travels.cart.progress : window.room.scroll.bookcase / window.room.scroll.row) + offset
      const found = window.room.books.find((each) => each.area === area && each.board === board && each.top > top - 4 && each.bottom < bottom + 4 && each.thickness > 14)
      return found && { itemId: found.itemId, title: found.title, board, x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
    },
    [area, offset] as const,
  )
  if (!book) throw new Error('There is no book.')
  return book
}

/** The place of the shelves, in shelves. */
export const shelfOf = (page: Page, area: 'bookcase' | 'cart' = 'bookcase') => page.evaluate((area) => (area === 'cart' ? window.room.engine.travels.cart.progress : window.room.scroll.bookcase / window.room.scroll.row), area)

/** Nothing draws a frame while nothing moves. */
export async function expectStill(page: Page) {
  await rest(page)
  const frames = await page.evaluate(() => window.room.frames)
  await pass(page, 700)
  expect(await page.evaluate(() => window.room.frames)).toBe(frames)
}

export const announced = (page: Page) => page.locator('[aria-live]').first()
/** The slip of paper that says why the room couldn't save something. */
export const slip = (page: Page) => page.locator('.slip')
/** The server doesn't save the move of a shelf, so the slip comes. */
export async function failMove(page: Page, name: string, to: string) {
  await page.evaluate(() => { window.room.failNextChange() })
  await moveShelf(page, name, to)
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
}
/** Waits until a new book stands at its place. */
export const expectOnShelf = (page: Page, title: string) =>
  page.waitForFunction((title) => window.room.books.find((book) => book.title === title)?.mode === 'shelf', title)
export const objectOf = async (page: Page, name: string) => {
  const place = await page.evaluate((name) => window.room.object(name), name)
  if (!place) throw new Error(`${name} isn't in the view.`)
  return place
}
export const press = async (page: Page, name: string) => {
  const { x, y } = await objectOf(page, name)
  await page.mouse.click(x, y)
}
/** The desk asks a new reader for the first room. The figures come along the desk, and then they take a press. */
export async function waitForQuestion(page: Page) {
  await page.locator('[data-object="rooms-books"]').waitFor({ state: 'attached' })
  await rest(page)
}
/** A new reader opens the room of the books, and stands in it. */
export async function chooseBooks(page: Page) {
  await waitForQuestion(page)
  await press(page, 'rooms-books')
  await page.locator('[data-object="desk-call"]').waitFor({ state: 'attached' })
  await rest(page)
}
/** The frame around the thing with the focus, on the canvas or on a paper. A line that the reader writes on has its caret and its own line. */
export const focusFrame = (page: Page) => page.evaluate(() => {
  const active = document.activeElement
  if (window.room.focusMark) return `a frame in the room, on ${active?.getAttribute('data-object') ?? 'nothing'}`
  if (!active || active === document.body || active.matches('input') || !active.matches(':focus-visible')) return null
  const { outlineStyle, outlineWidth } = getComputedStyle(active)
  return outlineStyle !== 'none' && parseFloat(outlineWidth) > 0 && active.closest('.paper, .page') ? `an outline around "${active.textContent}"` : null
})
/** The name of the item of a label. */
export const labelOf = async (page: Page, name: string) => (await page.locator('[data-object^="label "]', { hasText: `Label of the shelf ${name}` }).getAttribute('data-object')) ?? ''

/** Waits until the book lies open in front of the reader. A failure says how far it came. */
export async function expectReady(page: Page, book: Locator) {
  const start = performance.now()
  const before = await page.evaluate(() => window.room.frames)
  try {
    await expect(book).toHaveAttribute('data-ready', 'true')
  } catch (error) {
    const { frames, way, angle, isMoving } = await page.evaluate(() => {
      const { frames, isMoving, engine } = window.room
      return { frames, isMoving, way: engine.pulled.progress, angle: engine.pulled.openAngle }
    })
    const seconds = (performance.now() - start) / 1000
    const count = frames - before
    throw new Error(
      `The book isn't open after ${seconds.toFixed(1)} s and ${String(count)} frames (${String(Math.round((seconds * 1000) / Math.max(1, count)))} ms for each). It is at ${String(Math.round(way * 100))}% of its way, its cover is at ${String(Math.round(angle * 100))}%, and ${isMoving ? 'it still moves' : 'nothing moves'}.`,
      { cause: error },
    )
  }
}

export async function openBook(page: Page, title: string) {
  const { x, y } = await pointOf(page, title)
  await page.mouse.click(x, y)
  const book = page.getByRole('dialog', { name: title })
  await expectReady(page, book)
  await rest(page)
  return book
}
