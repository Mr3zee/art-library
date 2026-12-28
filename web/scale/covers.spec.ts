import { crc32, deflateSync } from 'node:zlib'
import { expect, type Page } from '@playwright/test'
import { expectStill, open, openBook, pass, rest, slip, START_LIMIT, test } from './room.ts'
import { goHome, openHome, visit } from './visits.ts'

/** A picture of one strong color, so each place that shows it is easy to see. */
const PICTURE = png(80, 120, [255, 0, 200])

function png(width: number, height: number, color: readonly [number, number, number]) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const frame = Buffer.alloc(8)
    frame.writeUInt32BE(data.length, 0)
    frame.writeUInt32BE(crc32(body), 4)
    return Buffer.concat([frame.subarray(0, 4), body, frame.subarray(4)])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const line = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => color).flat())])
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => line)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Answers the requests for the covers of the demo books. They wait until the test lets the pictures arrive. */
async function coversOf(page: Page) {
  let arrive: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    arrive = resolve
  })
  await page.route('https://covers.openlibrary.org/**', async (route) => {
    await gate
    await route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PICTURE })
  })
  return arrive
}

/** Waits until each cover that the room asked for is in its memory. The first frames of a room stop the page, and the covers wait for them. */
const coversLoaded = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(() => {
          const { covers } = window.room.engine
          return (Reflect.get(covers, 'requests') as number) + (Reflect.get(covers, 'queue') as Set<unknown>).size + (covers.hasWork ? 1 : 0)
        }),
      { timeout: START_LIMIT },
    )
    .toBe(0)

/** A book that stands in the view and has a picture to show. */
const standing = (page: Page) =>
  page.evaluate(() => {
    const { books, engine } = window.room
    const covered = new Set(engine.field.places.flatMap(({ book }) => (book.smallCoverUrl ? [book.title] : [])))
    const book = books.find((book) => covered.has(book.title) && book.area === 'bookcase' && book.mode === 'shelf' && book.lean === 0 && book.left > 0 && book.right < window.innerWidth && book.top > 0 && book.bottom < window.innerHeight)
    if (!book) throw new Error('No book stands in the view.')
    return book.title
  })

const shelfOf = (page: Page, title: string) =>
  page.evaluate((title) => {
    const book = window.room.books.find((book) => book.title === title)
    return book && { hasPicture: book.hasPicture, isPictureReady: book.isPictureReady }
  }, title)

const isPictureInHand = (page: Page) =>
  page.evaluate(() => (Reflect.get(window.room.engine.pulled, 'picture') as { image: unknown } | null)?.image != null)

/** The room as the next frame draws it, so a change that didn't ask for a frame shows too. */
const picture = async (page: Page) => {
  await page.evaluate(() => {
    window.room.engine.takePicture()
  })
  return page.screenshot()
}

const HOLD_MS = 3000

/** Opens the demo library. The shutter stays closed until the returned call. */
async function openBehindShutter(page: Page) {
  await page.addInitScript((hold) => {
    const wait = window.setTimeout.bind(window)
    window.setTimeout = ((handler: () => void, time?: number) => {
      if (time !== hold) return wait(handler, time)
      Reflect.set(window, 'releaseShutter', handler)
      return 0
    }) as typeof window.setTimeout
  }, HOLD_MS)
  await page.goto(`/?hold=${String(HOLD_MS)}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  return () =>
    page.evaluate(() => {
      ;(Reflect.get(window, 'releaseShutter') as () => void)()
    })
}

const closeBook = async (page: Page) => {
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await rest(page)
}

test('a late cover picture changes no book on its shelf, and the reader gets it with the book', async ({ page }) => {
  const arrive = await coversOf(page)
  await open(page, 0)
  const title = await standing(page)
  await page.mouse.move(0, 0)
  await rest(page)
  const before = await picture(page)
  const frames = await page.evaluate(() => window.room.frames)

  arrive()
  await coversLoaded(page)
  await pass(page, 1000)
  expect(await shelfOf(page, title)).toEqual({ hasPicture: false, isPictureReady: true })
  expect(await page.evaluate(() => window.room.frames), 'frames for covers that arrived').toBe(frames)
  expect((await picture(page)).equals(before), 'the room looks as before the pictures arrived').toBe(true)

  await openBook(page, title)
  expect(await isPictureInHand(page)).toBe(true)
  await closeBook(page)
  expect(await shelfOf(page, title)).toEqual({ hasPicture: true, isPictureReady: true })
  await expectStill(page)
})

test('a cover picture that arrives while the reader has the book waits for the next take', async ({ page }) => {
  const arrive = await coversOf(page)
  await open(page, 0)
  const title = await standing(page)
  await openBook(page, title)
  arrive()
  await coversLoaded(page)
  await pass(page, 1000)
  expect(await isPictureInHand(page)).toBe(false)
  await closeBook(page)
  expect(await shelfOf(page, title)).toEqual({ hasPicture: false, isPictureReady: true })

  await openBook(page, title)
  expect(await isPictureInHand(page)).toBe(true)
  await closeBook(page)
  expect(await shelfOf(page, title)).toEqual({ hasPicture: true, isPictureReady: true })
})

test('a cover picture that is there before the shutter lifts is on its book', async ({ page }) => {
  const arrive = await coversOf(page)
  arrive()
  const openShutter = await openBehindShutter(page)
  await coversLoaded(page)
  await openShutter()
  await rest(page)
  const books = await page.evaluate(() => window.room.books.map(({ hasPicture, isPictureReady }) => ({ hasPicture, isPictureReady })))
  expect(books.filter((book) => book.isPictureReady && !book.hasPicture)).toEqual([])
  expect(books.filter((book) => book.hasPicture).length).toBeGreaterThan(0)
})

// The pictures come after a real time, so the limit of the shutter needs the same clock.
test.describe('with the real time', () => {
  test.use({ clock: 'real' })

  test('the shutter waits for the pictures of the books in view', async ({ page }) => {
    await page.route('https://covers.openlibrary.org/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 150))
      await route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PICTURE })
    })
    await open(page, 0)
    const missing = await page.evaluate(() => {
      const { field, covers } = window.room.engine
      const { boards } = field as unknown as { boards: { isInView: (place: (typeof field.places)[number]) => boolean } }
      const urls = new Map(field.places.filter((place) => boards.isInView(place) && place.book.smallCoverUrl).map(({ book }) => [book.title, book.smallCoverUrl]))
      if (urls.size === 0 || covers.urls.length === 0) throw new Error('No book has a picture.')
      return window.room.books.filter(({ title, hasPicture }) => urls.has(title) && !hasPicture).map(({ title }) => title)
    })
    expect(missing).toEqual([])
  })

  test('the shutter waits at most 2 seconds for pictures that don’t come', async ({ page }) => {
    await coversOf(page)
    await page.goto('/')
    await rest(page)
    const waited = await page.evaluate(() => {
      const at = (name: string) => performance.getEntriesByName(name)[0]?.startTime ?? 0
      return at('room still') - at('room without covers')
    })
    expect(waited).toBeGreaterThan(1900)
    expect(await page.evaluate(() => window.room.engine.field.isWaitingForCovers)).toBe(true)
  })
})

/** The books that have their picture in the texture and don't show it. */
const plainBooks = (page: Page) => page.evaluate(() => window.room.books.filter(({ hasPicture, isPictureReady }) => isPictureReady && !hasPicture).map(({ title }) => title))

test('in a friend\'s room, a late cover picture changes no book on its shelf either', async ({ page }) => {
  const arrive = await coversOf(page)
  await openHome(page)
  await visit(page, 'mila', 'Mila Stern')
  const title = await standing(page)
  await page.mouse.move(0, 0)
  await rest(page)
  const before = await picture(page)
  const frames = await page.evaluate(() => window.room.frames)

  arrive()
  await coversLoaded(page)
  await pass(page, 1000)
  expect(await shelfOf(page, title)).toEqual({ hasPicture: false, isPictureReady: true })
  expect(await page.evaluate(() => window.room.frames), 'frames for covers that arrived').toBe(frames)
  expect((await picture(page)).equals(before), 'the room looks as before the pictures arrived').toBe(true)

  await openBook(page, title)
  expect(await isPictureInHand(page)).toBe(true)
  await closeBook(page)
  expect(await shelfOf(page, title)).toEqual({ hasPicture: true, isPictureReady: true })

  // Behind the shut door, nobody sees the own books, so they get the pictures that arrived during the visit.
  await goHome(page)
  await coversLoaded(page)
  expect(await plainBooks(page)).toEqual([])
})

test('a cover picture that is there before the door opens is on the book of the friend', async ({ page }) => {
  const arrive = await coversOf(page)
  arrive()
  await openHome(page)
  // The own library of the demo has some of the same books, so their pictures are there already.
  await coversLoaded(page)
  await visit(page, 'mila', 'Mila Stern')
  const ready = await page.evaluate(() => window.room.books.filter(({ hasPicture }) => hasPicture).length)
  expect(ready).toBeGreaterThan(0)
})

test('after a visit, no own book shows the place of a title that is gone', async ({ page }) => {
  await page.route('https://covers.openlibrary.org/**', (route) => route.abort())
  await openHome(page)
  const lost = () => page.evaluate(() => {
    const { field, covers } = window.room.engine
    const pictures = [...(Reflect.get(field, 'actors') as Map<string, { picture: string | null }>).values()].flatMap(({ picture }) => picture ?? [])
    return { titles: pictures.length, lost: pictures.filter((picture) => !covers.urls.includes(picture)) }
  })
  // A new book gets the title when it comes up with the lift.
  await page.evaluate((title) => {
    const { field, covers } = window.room.engine
    const place = field.places.find(({ book }) => book.title === title)
    if (place) covers.drawTitle(place.book)
    field.dressAll()
  }, await standing(page))
  expect((await lost()).titles).toBeGreaterThan(0)
  await visit(page, 'mila', 'Mila Stern')
  await goHome(page)
  expect((await lost()).lost).toEqual([])
})

test('a friend\'s cover that fails with an error leaves the book without a cover, and the room asks one time and says nothing', async ({ page }) => {
  const asked = new Map<string, number>()
  // The answer of the gateway for a cover that stopped on its way (P-197).
  await page.route('https://covers.openlibrary.org/**', async (route) => {
    const url = route.request().url()
    asked.set(url, (asked.get(url) ?? 0) + 1)
    await route.fulfill({
      status: 503,
      headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
      json: { code: 'FRIEND_OFFLINE', message: 'Nobody answers the door. Try again later.' },
    })
  })
  await openHome(page)
  await visit(page, 'mila', 'Mila Stern')
  await coversLoaded(page)
  await pass(page, 5000)
  expect(asked.size).toBeGreaterThan(0)
  expect([...asked].filter(([, times]) => times > 1)).toEqual([])
  expect(await page.evaluate(() => window.room.books.filter(({ hasPicture, isPictureReady }) => hasPicture || isPictureReady).map(({ title }) => title))).toEqual([])
  await openBook(page, await standing(page))
  expect(await isPictureInHand(page)).toBe(false)
  await expect(slip(page)).toHaveCount(0)
})

test('missing cover pictures give the same places in the texture, in whatever order their answers come', async ({ page }) => {
  // The page hears of the missing pictures in this order: the room asks for six at a time, and the last group can be smaller.
  await page.addInitScript(() => {
    const isReverse = new URLSearchParams(location.search).has('reverse')
    let group: (() => void)[] = []
    window.Image = class extends Image {
      override set src(url: string) {
        if (!url.startsWith('https://covers.openlibrary.org/')) {
          super.src = url
          return
        }
        group.push(() => { this.onerror?.(new Event('error')) })
        if (group.length > 1) return
        setTimeout(() => {
          const answers = isReverse ? group.reverse() : group
          group = []
          for (const answer of answers) answer()
        }, 100)
      }
    }
  })
  const places: string[] = []
  for (const url of ['/', '/?reverse']) {
    await page.goto(url)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await coversLoaded(page)
    await rest(page)
    places.push(await page.evaluate(() => {
      const entries = [...(Reflect.get(window.room.engine.covers, 'entries') as Map<string, { title: unknown; state: string; index: number }>)]
      return entries.filter(([, { title, state }]) => title !== null && state === 'ready').map(([key, { index }]) => `${key} ${String(index)}`).sort().join('\n')
    }))
  }
  expect(places[0]?.split('\n').length).toBeGreaterThan(5)
  expect(places[1]).toBe(places[0])
})
