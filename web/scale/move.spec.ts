import { expect, type Page } from '@playwright/test'
import { oppositeOf, type Side } from '../src/world/ways.ts'
import { budgetsOf, expectFramesInBudgets } from './frameBudgets.ts'
import { countGraphics, countPrograms, installRecorder, readHeld, record } from './recorder.ts'
import { failMove, item, labelOf, logDifference, MOST_DIFFERENT, MOST_VALUES, NIGHTLY, objectOf, openWithoutScene, pass, press, rest, restTexts, slip, someBook, START_LIMIT, test, touch } from './room.ts'
import { visit } from './visits.ts'
import { expectSolid } from './watch.ts'

/** Opens the small library, which has books and films. */
async function openRoom(page: Page, options = '') {
  await page.goto(`/${options && `?${options}`}`)
  await page.waitForFunction(() => 'room' in window, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
  await rest(page)
}

const roomOf = (page: Page) => page.evaluate(() => window.room.engine.description.id)

/** Waits until the reader is in this room and nothing moves. */
async function arrive(page: Page, id: string) {
  await page.waitForFunction((id) => {
    const { engine, isSettled } = window.room
    return engine.description.id === id && engine.rig.wayTime === null && isSettled
  }, id, { timeout: START_LIMIT })
  await rest(page)
  await restTexts(page)
  await rest(page)
}

const signOf = (page: Page, side: Side) => page.locator(`[data-object="way-${side}"]`)
const keyOf = { left: 'Shift+ArrowLeft', right: 'Shift+ArrowRight' } as const
const said = (page: Page) => page.locator('.world > [aria-live]')

interface Frame {
  time: number
  cabinets: number
  isChecked: boolean
  count: number
  most: number
  calls: number
  triangles: number
  programs: number
}

/** Looks at each frame of the ways from now on. The comparison with a complete new picture needs time, so it isn't in each test. */
const watchWay = (page: Page, isCompared: boolean) => page.evaluate((isCompared) => {
  const { engine } = window.room
  const frames: Frame[] = []
  Object.assign(window, { wayFrames: frames })
  const draw = engine.draw.bind(engine)
  // While the next room goes to the graphics card, the canvas keeps the picture of the old one. The way begins with the first frame that draws.
  let pictures = 0
  const { picture } = engine
  const paint = picture.draw.bind(picture)
  picture.draw = (...values: Parameters<typeof paint>) => {
    pictures++
    paint(...values)
  }
  engine.draw = () => {
    const before = pictures
    draw()
    const { rig, room, renderer: { info } } = engine
    if (rig.wayTime === null || pictures === before) return
    const { calls, triangles } = info.render
    // The cabinet of the room that leaves is at the other side of the two extensions and the column.
    const old = Reflect.get(engine.picture, 'beside') as { children: { position: { x: number } }[] } | null
    const edge = (x: number, z: number) => engine.project(x, room.height / 2, z).x
    const isInView = (origin: number, left: number, right: number) => {
      const edges = [0, -262].flatMap((z) => [edge(origin + left, z), edge(origin + right, z)])
      return Math.max(...edges) > 0 && Math.min(...edges) < window.innerWidth
    }
    const origin = old?.children[0]?.position.x ?? NaN
    // All rooms have a cabinet of about the same size.
    const cabinets = [0, origin].filter((x) => isInView(x, room.bookcase.left, room.bookcase.right)).length
    // A comparison draws the complete picture, so it would hide a mistake in a frame that leaves out the shadows.
    const isChecked = isCompared && !engine.picture.keepsShadows
    const { count, most } = isChecked ? engine.comparePicture() : { count: 0, most: 0 }
    frames.push({ time: rig.wayTime, cabinets, isChecked, count, most: count === 0 ? 0 : most, calls, triangles, programs: (Reflect.get(window, 'programCounter') as { programs: number } | undefined)?.programs ?? 0 })
  }
}, isCompared)
async function framesOf(page: Page) {
  const frames = await page.evaluate(() => (Reflect.get(window, 'wayFrames') as Frame[]).splice(0))
  logDifference({ count: Math.max(0, ...frames.map(({ count }) => count)), most: Math.max(0, ...frames.map(({ most }) => most)) })
  return frames
}
/** The kept picture isn't the same as a new one. */
const isDifferent = ({ count, most }: Frame) => most > MOST_DIFFERENT || count > MOST_VALUES

/** Nothing in the room moves or changes, so it draws no frames. */
async function expectStill(page: Page) {
  const frames = await page.evaluate(() => window.room.frames)
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => window.room.frames), 'A room at rest draws nothing.').toBe(frames)
}

test('the sign on the wall and the keys lead to the next room and back', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openRoom(page)
  const books = await page.evaluate(() => window.room.books.map(({ itemId }) => itemId).sort())
  expect(books.length).toBeGreaterThan(20)
  await watchWay(page, false)

  await press(page, 'way-right')
  await arrive(page, 'films')
  const frames = await framesOf(page)
  expect(frames.length, 'The camera goes the whole way.').toBeGreaterThan(8)
  expect(frames.map(({ time }) => time)).toEqual(frames.map(({ time }) => time).sort((a, b) => a - b))
  await expect(said(page)).toHaveText('You are in the room Films.')
  // The shelves, the labels, and the buttons belong to the films.
  expect(await page.locator('[data-object^="label "]').allTextContents()).toEqual(expect.arrayContaining([expect.stringContaining('Late shows')]))
  for (const id of books.slice(0, 5)) await expect(page.locator(`[data-item="${id}"]`)).toHaveCount(0)
  await expect(signOf(page, 'right')).toHaveCount(0)
  await expectStill(page)

  await signOf(page, 'left').focus()
  await page.keyboard.press('Enter')
  await arrive(page, 'books')
  await expect(signOf(page, 'right'), 'The focus is on the sign that leads back.').toBeFocused()
  expect(await page.evaluate(() => window.room.books.map(({ itemId }) => itemId).sort())).toEqual(books)

  await page.keyboard.press(keyOf.right)
  await arrive(page, 'films')
  // There is no room at this side.
  await page.keyboard.press(keyOf.right)
  await rest(page)
  expect(await roomOf(page)).toBe('films')
  expect(errors).toEqual([])
})

test('the lamp of the sign goes on one time when the next room is ready, and then the room draws no frames', async ({ page }) => {
  await openRoom(page)
  const lamp = () => page.evaluate(() => window.room.engine.materials.wayLamp.right.emissiveIntensity)
  const low = await lamp()
  // The graphics card doesn't get ready with the next room until the test lets it.
  await page.evaluate(() => {
    const gl = window.room.engine.renderer.getContext() as WebGL2RenderingContext
    const own = gl.getSyncParameter.bind(gl)
    gl.getSyncParameter = () => gl.UNSIGNALED
    Object.assign(window, { letGraphicsGo: () => { gl.getSyncParameter = own } })
  })
  await signOf(page, 'right').focus()
  await page.waitForFunction(() => Reflect.get(window.room.engine, 'ahead') !== null)
  await pass(page, 500)
  const frames = await page.evaluate(() => window.room.frames)
  await pass(page, 700)
  expect(await page.evaluate(() => window.room.frames), 'The work for the next room draws no frames.').toBe(frames)
  expect(await lamp()).toBe(low)
  expect(await page.evaluate(() => window.room.isSettled), 'The lamp is still to come.').toBe(false)
  await page.evaluate(() => { (Reflect.get(window, 'letGraphicsGo') as () => void)() })
  await rest(page)
  expect(await lamp()).toBeGreaterThan(2 * low)
  await expectStill(page)

  // After a way with the keyboard, the focus is on the sign back, so the engine gets the last room ready again.
  for (const [side, id] of [['right', 'films'], ['left', 'books']] as const) {
    await page.keyboard.press(keyOf[side])
    await page.waitForFunction((id) => window.room.engine.description.id === id, id)
    await rest(page)
    expect(await page.evaluate((side) => window.room.engine.materials.wayLamp[side].emissiveIntensity, oppositeOf(side)), id).toBeGreaterThan(2 * low)
    await expectStill(page)
  }
})

/** Moves a finger sideways in a few steps. @param holdMs the finger waits first */
async function swipe(page: Page, { x, y }: { x: number; y: number }, way: number, holdMs = 0) {
  await touch(page, 'pointerdown', x, y)
  if (holdMs > 0) await pass(page, holdMs)
  for (let step = 1; step <= 5; step++) await touch(page, 'pointermove', x + (way * step) / 5, y)
  await touch(page, 'pointerup', x + way, y)
}
/** A point of the front of the room in the window, in millimeters of the room. */
const pointOf = (page: Page, place: 'wall' | 'floor' | 'side of the bookcase' | 'cornice' | 'crate') => page.evaluate((place) => {
  const { engine } = window.room
  const { bookcase, floor, height, crate } = engine.room
  const middle = (bookcase.left + bookcase.right) / 2
  const [x, y] = {
    wall: [middle, (bookcase.top + height) / 2],
    floor: [middle, floor - 12],
    'side of the bookcase': [bookcase.right - 6, (bookcase.top + floor) / 2],
    cornice: [middle, bookcase.top - 8],
    crate: [crate.x, floor + 60],
  }[place] as [number, number]
  return engine.project(x, y, 0)
}, place)

test('a finger that moves over the wall, the floor, or a sign pulls the next room in', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  await swipe(page, await pointOf(page, 'wall'), -40)
  await rest(page)
  expect(await roomOf(page), 'A short way decides nothing.').toBe('books')
  for (const place of ['wall', 'floor'] as const) {
    await swipe(page, await pointOf(page, place), -160)
    await arrive(page, 'films')
    await swipe(page, await pointOf(page, place), 160)
    await arrive(page, 'books')
  }
  await swipe(page, await objectOf(page, 'way-right'), -160)
  await arrive(page, 'films')
  await swipe(page, await objectOf(page, 'way-left'), 160)
  await arrive(page, 'books')
})

test('a finger that starts on a thing never pulls the next room in', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, 'crate=4')
  const label = async () => objectOf(page, await labelOf(page, 'Classics'))
  const book = () => someBook(page)
  const starts: [name: string, start: () => Promise<{ x: number; y: number }>, holdMs?: number][] = [
    ['a scroll that starts on a label', label],
    ['a label after a long press', label, 500],
    ['a scroll that starts on a book', book],
    ['a book after a long press', book, 500],
    ['the side of the bookcase', () => pointOf(page, 'side of the bookcase')],
    ['the cornice', () => pointOf(page, 'cornice')],
    ['the crate', () => pointOf(page, 'crate')],
  ]
  for (const [name, start, holdMs] of starts) {
    await swipe(page, await start(), -200, holdMs)
    await rest(page)
    expect(await page.evaluate(() => ({ room: window.room.engine.description.id, isGoing: window.room.engine.rig.wayTime !== null })), name).toEqual({ room: 'books', isGoing: false })
  }
  // The finger goes up and to the side, and the shelves of a large library go with it.
  await openRoom(page, 'books=2000')
  const { x, y } = await book()
  await touch(page, 'pointerdown', x, y)
  for (let step = 1; step <= 8; step++) await touch(page, 'pointermove', x - step * 22, y - step * 25)
  await touch(page, 'pointerup', x - 176, y - 200)
  await rest(page)
  expect(await roomOf(page)).toBe('books')
  expect(await page.evaluate(() => window.room.scroll.bookcase)).toBeGreaterThan(100)
})

for (const { name, reason, start, end } of [
  {
    name: 'a book is open', reason: 'Put the paper away first.',
    start: async (page: Page) => {
      await page.locator('.mirror [data-item]').nth(3).focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('.page')).toHaveAttribute('data-ready', 'true')
    },
    end: (page: Page) => page.keyboard.press('Escape'),
  },
  {
    name: 'a book is in the hand', reason: 'Put down what you hold first.',
    start: async (page: Page) => {
      await page.locator('.mirror [data-item]').nth(3).focus()
      await page.keyboard.press(' ')
    },
    end: (page: Page) => page.keyboard.press('Escape'),
  },
  {
    name: 'the floor of the crate is open', reason: 'The floor is open. Wait until it shuts.', options: 'crate=4',
    start: (page: Page) => press(page, 'crate-ring'),
    end: (page: Page) => page.keyboard.press('Escape'),
  },
] as { name: string; reason: string; start: (page: Page) => Promise<void>; end: (page: Page) => Promise<void> }[]) {
  test(`the reader stays while ${name}, and the sign says why`, async ({ page }) => {
    await openRoom(page, 'crate=4')
    await start(page)
    await rest(page)
    await page.keyboard.press(keyOf.right)
    await expect(said(page)).toHaveText(reason)
    // The sign turns and shows its back.
    await page.waitForFunction(() => Math.abs((Reflect.get(window.room.engine.objects.waySign, 'signs') as { board: { rotation: { x: number } } }[])[0]?.board.rotation.x ?? 0) > 3)
    expect(await roomOf(page)).toBe('books')
    await end(page)
    await rest(page)
    await page.keyboard.press(keyOf.right)
    await arrive(page, 'films')
  })
}

test('the reader stays during a visit to a friend, and the room of the friend has no sign', async ({ page }) => {
  await openRoom(page, 'friends=1')
  await visit(page, 'mila', 'Mila Stern')
  await rest(page)
  await expect(signOf(page, 'right')).toHaveCount(0)
  await page.keyboard.press(keyOf.right)
  await expect(said(page)).toHaveText('You are a guest here. Go home first.')
  expect(await roomOf(page)).toBe('books')
})

for (const [width, height] of [[1150, 650], [1440, 900], [1920, 1080], [390, 844]] as const) {
  test.describe(`${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height } })
    test(`the frames of the way are complete, with one cabinet at most and without a new shader, ${String(width)}x${String(height)}`, { tag: NIGHTLY }, async ({ page }) => {
      await page.addInitScript(countPrograms)
      await openRoom(page)
      await watchWay(page, true)
      for (const [side, id] of [['right', 'films'], ['left', 'books']] as const) {
        await page.keyboard.press(keyOf[side])
        await arrive(page, id)
        const frames = await framesOf(page)
        expect(frames.length).toBeGreaterThan(4)
        expect(frames.filter(({ cabinets }) => cabinets > 1), 'Two cabinets are never in the view together.').toEqual([])
        expect(frames.filter(isDifferent), 'The kept picture is the same as a new one.').toEqual([])
        expect(new Set(frames.map(({ programs }) => programs)).size, 'No shader compiles in the motion.').toBe(1)
        if (process.env['BUDGET_LOG']) console.log('way', width, height, id, Math.max(...frames.map(({ calls }) => calls)))
        // One room has 220 calls at rest. The extensions and the column are 25 more.
        expect(Math.max(...frames.map(({ calls }) => calls))).toBeLessThanOrEqual(245)
        expect(await page.evaluate(() => window.room.engine.comparePicture().count), 'The picture after the way').toBe(0)
      }
    })
  })
}

/** three.js writes each shader that the graphics card refuses, or has a warning for, to the console. */
const isAboutShader = (text: string) => /shader|WebGLProgram|program info log/i.test(text)

/** Counts the shaders that compile while the room is drawn. A frame with one of them comes late. */
const watchLateShaders = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const counter = Reflect.get(window, 'programCounter') as { programs: number }
  const late = { programs: 0, frames: 0 }
  Object.assign(window, { lateShaders: late })
  const draw = engine.draw.bind(engine)
  engine.draw = () => {
    const { programs } = counter
    draw()
    late.programs += counter.programs - programs
    late.frames++
  }
})

for (const [start, side, next, back] of [['books', 'right', 'films', 'left'], ['films', 'left', 'books', 'right']] as const) {
  test(`the graphics card takes each shader of the room, and none comes late on the way and back, from the ${start}`, async ({ page }) => {
    const messages: string[] = []
    page.on('console', (message) => { if (isAboutShader(message.text())) messages.push(message.text()) })
    await page.addInitScript(countPrograms)
    await openRoom(page, `room=${start}`)
    expect(await roomOf(page)).toBe(start)
    expect.soft(messages, 'A shader of the first room is wrong.').toEqual([])
    const made = () => page.evaluate(() => ({ made: (Reflect.get(window, 'programCounter') as { programs: number }).programs, held: window.room.engine.renderer.info.programs?.length }))
    const counts = [await made()]
    await watchLateShaders(page)
    for (const [way, id] of [[side, next], [back, start]] as const) {
      await page.keyboard.press(keyOf[way])
      await arrive(page, id)
      counts.push(await made())
      const late = await page.evaluate(() => Reflect.get(window, 'lateShaders') as { programs: number; frames: number })
      expect(late.frames).toBeGreaterThan(4)
      expect(late.programs, `A shader compiles in a frame on the way to the ${id}.`).toBe(0)
      expect.soft(messages, `A shader is wrong after the way to the ${id}.`).toEqual([])
    }
    if (process.env['BUDGET_LOG']) console.log('shaders from the', start, JSON.stringify(counts))
  })
}

test('the picture of the way is complete, also when the shadows come only every third frame', async ({ page }) => {
  await openRoom(page)
  // As on a computer without a graphics card. The quality control sets the value again on the way, so this one stays.
  await page.evaluate(() => { Object.defineProperty(window.room.engine, 'shadowEvery', { get: () => 3, set: () => undefined }) })
  await watchWay(page, true)
  for (const [side, id] of [['right', 'films'], ['left', 'books']] as const) {
    await page.keyboard.press(keyOf[side])
    await arrive(page, id)
    const frames = await framesOf(page)
    expect(frames.filter(({ isChecked }) => isChecked).length).toBeGreaterThan(2)
    expect(frames.filter(({ isChecked }) => !isChecked).length).toBeGreaterThan(4)
    expect(frames.filter(isDifferent), `on the way to ${id}`).toEqual([])
    expect(await page.evaluate(() => window.room.engine.comparePicture().count), 'The picture after the way').toBe(0)
  }
})

test('the way starts with the picture that the reader saw before', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page)
  for (const [side, id] of [['right', 'films'], ['left', 'books']] as const) {
    // The old room is in another scene now. Its lights must look the same there.
    await page.evaluate(() => {
      const { picture, rig } = window.room.engine
      const before = picture.read()
      const go = rig.go.bind(rig)
      rig.go = (...values) => {
        rig.go = go
        const start = picture.read()
        Object.assign(window, { changedShare: start.filter((value, index) => Math.abs(value - (before[index] ?? 0)) > 12).length / start.length })
        go(...values)
      }
    })
    await page.keyboard.press(keyOf[side])
    await arrive(page, id)
    // Only the lamp of the sign is another one.
    expect(await page.evaluate(() => Reflect.get(window, 'changedShare') as number), `on the way to ${id}`).toBeLessThan(0.002)
  }
})

test('nothing goes through another thing on the way between two rooms', async ({ page }) => {
  await openRoom(page, 'crate=4')
  await page.evaluate(() => { window.room.watchCollisions() })
  await press(page, 'way-right')
  await arrive(page, 'films')
  await page.keyboard.press(keyOf.left)
  await arrive(page, 'books')
  // The sign comes near and turns while the next room can't come.
  await press(page, 'crate-ring')
  await rest(page)
  await page.keyboard.press(keyOf.right)
  await rest(page)
  await page.keyboard.press('Escape')
  await rest(page)
  expect(await page.evaluate(() => window.room.stopCollisions()?.collisions)).toEqual([])
})

test('ten ways between two rooms leave nothing behind', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countGraphics)
  await openRoom(page)
  const there = async () => {
    await page.keyboard.press(keyOf.right)
    await arrive(page, 'films')
    await page.keyboard.press(keyOf.left)
    await arrive(page, 'books')
  }
  await there()
  const first = await readHeld(page)
  for (let count = 0; count < 4; count++) await there()
  expect(await readHeld(page)).toEqual(first)
  await expectStill(page)
})

test('the page starts in the last room of the browser, with its shutter from the first paint', async ({ page }) => {
  await openRoom(page)
  await page.keyboard.press(keyOf.right)
  await arrive(page, 'films')
  // Without the scripts of the app, the page has only its first picture.
  await page.route('**/*', (route) => (/\/(assets\/first-room-[^/]*\.js)?(\?.*)?$/.test(route.request().url().replace(/^https?:\/\/[^/]+/, '')) ? route.continue() : route.abort()))
  await page.reload()
  const shown = () => page.evaluate(() => ['.first-curtain', '.first-band'].map((name) => getComputedStyle(document.querySelector(name) ?? document.body).display !== 'none'))
  expect(await shown()).toEqual([true, false])
  await page.unroute('**/*')
  await openRoom(page)
  expect(await roomOf(page)).toBe('films')
  await page.keyboard.press(keyOf.left)
  await arrive(page, 'books')
  await page.reload()
  await openRoom(page)
  expect(await roomOf(page)).toBe('books')
})

/** The names of the shelves of the room in the view. */
const namesOf = (page: Page) => page.locator('[data-object^="label "]').allTextContents()

test('the reader answers the slip about a failed save before the way, and each room has its own slip', async ({ page }) => {
  await openRoom(page)
  const tryAgain = slip(page).getByRole('button', { name: 'Try again' })
  const books = await namesOf(page)
  await failMove(page, 'Classics', 'Other worlds')
  await page.keyboard.press(keyOf.right)
  await rest(page)
  expect(await roomOf(page)).toBe('books')
  await expect(slip(page)).toBeVisible()
  await tryAgain.click()
  await expect(slip(page)).toHaveCount(0)
  await expect.poll(() => namesOf(page)).not.toEqual(books)
  const saved = await namesOf(page)
  await rest(page)

  await press(page, 'way-right')
  await arrive(page, 'films')
  await expect(slip(page)).toHaveCount(0)
  const films = await namesOf(page)
  await page.locator('[data-object^="label "]').first().press('Enter')
  await page.evaluate(() => { window.room.failNextChange() })
  await page.getByRole('button', { name: 'Later' }).press('Enter')
  await page.keyboard.press('Escape')
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await tryAgain.click()
  await expect(slip(page)).toHaveCount(0)
  await expect.poll(() => namesOf(page)).not.toEqual(films)
  await rest(page)

  await press(page, 'way-left')
  await arrive(page, 'books')
  await expect(slip(page)).toHaveCount(0)
  expect(await namesOf(page), 'The second try in the films changes no shelf of the books.').toEqual(saved)
})

test('the keeper\'s side of the desk goes from room to room, and no room builds a new one', async ({ page }) => {
  await openRoom(page)
  await page.waitForFunction(() => window.room.engine.extras.has('keeper'), null, { timeout: START_LIMIT })
  const side = await page.evaluateHandle(() => window.room.engine.extras.get('keeper'))
  const isSame = () => page.evaluate((side) => {
    const now = window.room.engine.extras.get('keeper')
    return now === side && now?.group.parent === window.room.engine.root
  }, side)
  for (const [sign, id] of [['way-right', 'films'], ['way-left', 'books']] as const) {
    await press(page, sign)
    await arrive(page, id)
    expect(await isSame(), id).toBe(true)
  }
})

test.describe('with a clock that skips the wait', () => {
  test.use({ clock: 'counted' })
  test('each room at rest draws no frame in ten minutes', { tag: NIGHTLY }, async ({ page }) => {
    await openRoom(page)
    // After the way back, the engine holds a second room.
    for (const [sign, id] of [['way-right', 'films'], ['way-left', 'books']] as const) {
      await press(page, sign)
      await arrive(page, id)
      const frames = await page.evaluate(() => window.room.frames)
      await pass(page, 600_000)
      expect(await page.evaluate(() => window.room.frames), id).toBe(frames)
    }
  })
})

test('a stored room that the account doesn\'t have gives way to the first one behind the shutter', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem('isOld')) localStorage.setItem('art-library.room', 'films'); sessionStorage.setItem('isOld', 'yes') })
  await page.addInitScript(() => {
    const seen = { rooms: new Set<string>() }
    Object.assign(window, { seenOpen: seen })
    const look = () => {
      if ('room' in window && document.getElementById('first')?.dataset['phase'] !== 'load') seen.rooms.add(window.room.engine.description.id)
      requestAnimationFrame(look)
    }
    look()
  })
  await openRoom(page, 'wings=BOOKS')
  expect(await roomOf(page)).toBe('books')
  expect(await page.evaluate(() => [...(Reflect.get(window, 'seenOpen') as { rooms: Set<string> }).rooms]), 'The reader never sees the other room.').toEqual(['books'])
  expect(await page.evaluate(() => localStorage.getItem('art-library.room'))).toBe('books')
})

test('a reader with films and without books starts in the room of the films', async ({ page }) => {
  await openRoom(page, 'wings=VIDEO')
  expect(await roomOf(page)).toBe('films')
  expect(await page.locator('[data-object^="label "]').count()).toBeGreaterThan(1)
  await expect(page.locator('[data-object^="way-"]')).toHaveCount(0)
})

test('a room without a neighbor has a plain wall and no sign', async ({ page }) => {
  await openRoom(page, 'wings=BOOKS')
  await expect(page.locator('[data-object^="way-"]')).toHaveCount(0)
  const beside = await page.evaluate(() => {
    const { engine } = window.room
    const names = engine.root.children.flatMap(({ children }) => children.map(({ name }) => name))
    return { signs: engine.objects.waySign.group.children.length, things: names.filter((name) => ['column', 'chair', 'projector'].includes(name)) }
  })
  expect(beside).toEqual({ signs: 0, things: [] })
  await page.keyboard.press(keyOf.right)
  await rest(page)
  expect(await roomOf(page)).toBe('books')
})

test('without WebGL, a reader with one room finds no sign, no link, and no key to another room', async ({ page }) => {
  await openWithoutScene(page, '/?wings=BOOKS')
  // The room itself is there, so the counts below aren't the ones of an empty page.
  await expect(item(page, 'Dune')).toHaveCount(1)
  await expect(page.locator('[data-object^="way-"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /films/i })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /films/i })).toHaveCount(0)
  await expect(page.locator('a[href*="room="]')).toHaveCount(0)
  for (const key of [keyOf.right, keyOf.left]) await page.keyboard.press(key)
  await expect(item(page, 'Dune')).toHaveCount(1)
  await expect(said(page)).not.toContainText('You are in the room')
})

test('without WebGL, a reader with two rooms goes to the other one with its sign', async ({ page }) => {
  await openWithoutScene(page)
  await expect(signOf(page, 'left')).toHaveCount(0)
  await signOf(page, 'right').click()
  await expect(said(page)).toHaveText('You are in the room Films.')
  await expect(signOf(page, 'left')).toHaveCount(1)
  await expect(item(page, 'Dune')).toHaveCount(0)
})

interface SignFrame { to: string; top: number; bottom: number; y: number; wiresEnd: number }
/** Changes the row of the rooms, as another device or the front desk does, and returns the signs of each frame that are drawn. */
async function signsWhile(page: Page, row: readonly string[]): Promise<SignFrame[][]> {
  await page.evaluate((next) => {
    const { engine } = window.room
    const signs = engine.objects.waySign as unknown as { signs: Hung[]; onMove: () => void }
    interface Hung { to: string; carrier: { visible: boolean; position: { y: number } }; rest: { x: number; y: number; z: number }; hung: { geometry: { boundingBox: { max: { y: number } } | null; computeBoundingBox: () => void } } }
    const frames: unknown[] = []
    Object.assign(window, { signFrames: frames })
    const { onMove } = signs
    signs.onMove = () => {
      frames.push(signs.signs.filter(({ carrier }) => carrier.visible).map(({ to, carrier, rest, hung: { geometry } }) => {
        geometry.computeBoundingBox()
        const at = (up: number) => engine.project(rest.x, rest.y + carrier.position.y + up, rest.z).y
        return { to, top: at(18.4), bottom: at(-18.4), y: carrier.position.y, wiresEnd: at(geometry.boundingBox?.max.y ?? 0) }
      }))
      onMove()
    }
    engine.setRow(next)
  }, row)
  await rest(page)
  return page.evaluate(() => (window as unknown as { signFrames: SignFrame[][] }).signFrames)
}
/** The longest step of a sign in one frame, in pixels. */
const longestStep = (frames: readonly SignFrame[][], to: string) => {
  const heights = frames.flatMap((frame) => frame.filter((sign) => sign.to === to).map(({ top }) => top))
  return Math.max(0, ...heights.slice(1).map((height, index) => Math.abs(height - (heights[index] ?? height))))
}

test('a way sign goes away behind the shutter and comes down from above the view, and nobody sees the end of its wires', async ({ page }) => {
  await openRoom(page)
  let away: SignFrame[][] = []
  await expectSolid(page, 'the sign goes away', async () => { away = await signsWhile(page, ['books']) })
  expect(away.flat().filter(({ y }) => y !== 0), 'It moves only behind the shutter.').toEqual([])

  let down: SignFrame[][] = []
  await expectSolid(page, 'the sign comes down', async () => { down = await signsWhile(page, ['books', 'films']) })
  const first = down.flat()[0]
  expect(first?.bottom, 'Nobody sees it appear.').toBeLessThan(0)
  expect(longestStep(down, 'films')).toBeLessThan(12)
  expect(down.at(-1)?.[0]?.y).toBe(0)
  expect(Math.max(...down.flat().map(({ wiresEnd }) => wiresEnd))).toBeLessThan(0)
  await expectStill(page)
})

test('the wires of the way sign go up out of the view in each window, also in a tall one', async ({ page }) => {
  await openRoom(page)
  for (const [width, height] of [[1150, 650], [1920, 1080], [2560, 1080], [390, 844], [820, 1180], [900, 1600]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const end = await page.evaluate(() => {
      const { engine } = window.room
      const [sign] = (engine.objects.waySign as unknown as { signs: { rest: { x: number; y: number; z: number }; hung: { geometry: { boundingBox: { max: { y: number } } | null; computeBoundingBox: () => void } } }[] }).signs
      if (!sign) throw new Error('No sign hangs in the room.')
      const { rest, hung: { geometry } } = sign
      geometry.computeBoundingBox()
      return engine.project(rest.x, rest.y + (geometry.boundingBox?.max.y ?? 0), rest.z).y
    })
    if (process.env['BUDGET_LOG']) console.log('end of the wires', `${String(width)}x${String(height)}`, Math.round(end))
    expect.soft(end, `${String(width)}x${String(height)}`).toBeLessThan(0)
  }
})

test('a sign with another name comes only after the old one is gone', async ({ page }) => {
  await openRoom(page)
  const frames = await signsWhile(page, ['books', 'games'])
  const inView = frames.map((frame) => frame.filter(({ bottom }) => bottom > 0).map(({ to }) => to))
  expect(inView.every((names) => names.length <= 1)).toBe(true)
  expect(inView.flat().filter((name, index, all) => name !== all[index - 1])).toEqual(['games'])
})

test('the row changes back while the shutter comes down, and the sign is at its place at the end', async ({ page }) => {
  await openRoom(page)
  await page.evaluate(() => { window.room.engine.setRow(['books']) })
  await pass(page, 200)
  await signsWhile(page, ['books', 'films'])
  expect(await page.evaluate(() => [window.room.engine.ways.right, window.room.engine.objects.waySign.liftOf('right')])).toEqual(['films', 0])
})

for (const [id, side, row] of [['books', 'right', ['books', 'films']], ['films', 'left', ['books', 'films']]] as const) {
  test(`the way sign of the room ${id} keeps the budgets while it goes away behind the shutter, comes down, and turns over`, { tag: NIGHTLY }, async ({ page }) => {
    await openRoom(page, id === 'films' ? 'room=films' : '')
    expect(await roomOf(page)).toBe(id)
    await installRecorder(page)
    const budgets = await budgetsOf(page)
    const change = (next: readonly string[]) => page.evaluate((next) => { window.room.engine.setRow(next) }, next)
    const motions = [
      { name: 'goes away', start: () => change([id]) },
      { name: 'comes down', start: () => change(row) },
      { name: 'turns over', start: () => page.evaluate((side) => { window.room.engine.objects.waySign.refuse(side, 'paper') }, side) },
    ]
    for (const { name, start } of motions) {
      const { frames } = await record(page, start, rest)
      expect(frames.length, `The sign that ${name} drew no frames.`).toBeGreaterThan(0)
      expectFramesInBudgets(`the way sign of the ${id} ${name}`, frames, budgets)
    }
  })
}

for (const [id, side] of [['books', 'right'], ['films', 'left']] as const) {
  test(`the way sign of the room ${id} touches nothing while it turns over and goes back`, async ({ page }) => {
    await openRoom(page, id === 'films' ? 'room=films' : '')
    const turned = () => page.evaluate((side) => (window.room.engine.objects.waySign as unknown as { signs: { side: string; near: { value: number } }[] }).signs.find((sign) => sign.side === side)?.near.value ?? 0, side)
    await expectSolid(page, `the sign of the room ${id} turns over`, async () => {
      await page.evaluate((side) => { window.room.engine.objects.waySign.refuse(side, 'paper') }, side)
      await expect.poll(turned).toBeGreaterThan(0.99)
      // It goes back after its time, and `rest` doesn't wait for that, see D-AUDITDESK-1.
      await pass(page, 6000)
      await expect.poll(turned).toBe(0)
    })
  })
}

test.describe('on a laptop', () => {
  test.use({ preparesAhead: true })

  /** The next room is ready without an input. */
  const waitForNext = async (page: Page) => {
    await page.waitForFunction((id) => ['books', 'films'].some((next) => next !== id && window.room.engine.isRoomReady(next)), await roomOf(page), { timeout: START_LIMIT })
    await rest(page)
  }

  test('the next room gets ready without an input, its parts keep the budgets, and then the room draws no frames', async ({ page }) => {
    await openRoom(page)
    await installRecorder(page)
    const { frames } = await record(page, () => waitForNext(page), rest)
    expectFramesInBudgets('the lamp of the next room', frames, await budgetsOf(page))
    expect(await page.evaluate(() => window.room.engine.materials.wayLamp.right.emissiveIntensity)).toBeGreaterThan(0)
    const drawn = await page.evaluate(() => window.room.frames)
    await pass(page, 10_000)
    expect(await page.evaluate(() => window.room.frames), 'A room at rest draws nothing.').toBe(drawn)

    // The way begins at once: nothing of the next room is built after the press.
    await page.evaluate(() => {
      const { engine } = window.room
      const build = Reflect.get(engine, 'build') as (...values: unknown[]) => unknown
      Object.assign(window, { builds: 0 })
      Reflect.set(engine, 'build', (...values: unknown[]) => {
        Object.assign(window, { builds: Number(Reflect.get(window, 'builds')) + 1 })
        return build.apply(engine, values)
      })
    })
    const builds = () => page.evaluate(() => Number(Reflect.get(window, 'builds')))
    await page.keyboard.press(keyOf.right)
    await page.waitForFunction(() => window.room.engine.rig.wayTime !== null || window.room.engine.description.id === 'films')
    expect(await builds(), 'The press builds a room.').toBe(0)
    await arrive(page, 'films')
    await waitForNext(page)
    expect(await builds(), 'The room of the books gets ready for the way back.').toBe(1)
  })

  test('the work for the next room stops while a book is in the hand', async ({ page }) => {
    await openRoom(page)
    // The graphics card doesn't get ready with the next room until the test lets it.
    await page.evaluate(() => {
      const gl = window.room.engine.renderer.getContext() as WebGL2RenderingContext
      const own = gl.getSyncParameter.bind(gl)
      gl.getSyncParameter = () => gl.UNSIGNALED
      const ask = gl.getProgramParameter.bind(gl)
      // The name of KHR_parallel_shader_compile for the question whether a program is ready.
      gl.getProgramParameter = (program: WebGLProgram, name: number) => (name === 0x91b1 ? false : ask(program, name)) as unknown
      Object.assign(window, { letGraphicsGo: () => { Object.assign(gl, { getSyncParameter: own, getProgramParameter: ask }) } })
    })
    await page.waitForFunction(() => Reflect.get(window.room.engine, 'ahead') !== null, null, { timeout: START_LIMIT })
    const { x, y } = await someBook(page)
    await page.mouse.click(x, y)
    await page.waitForFunction(() => window.room.engine.stayReason !== null)
    await page.evaluate(() => { (Reflect.get(window, 'letGraphicsGo') as () => void)() })
    await pass(page, 5000)
    expect(await page.evaluate(() => window.room.engine.isRoomReady('films')), 'The work goes on behind the book.').toBe(false)
    await page.keyboard.press('Escape')
    await waitForNext(page)
    expect(await page.evaluate(() => window.room.engine.isRoomReady('films'))).toBe(true)
  })
})

test.describe('on a phone', () => {
  // Only the size of the window says that it is a phone.
  test.use({ preparesAhead: true, viewport: { width: 390, height: 844 }, hasTouch: true })
  test('nothing gets ready before the reader wants the next room', async ({ page }) => {
    await openRoom(page)
    await pass(page, 10_000)
    expect(await page.evaluate(() => Reflect.get(window.room.engine, 'ahead') as unknown)).toBeNull()
    await signOf(page, 'right').focus()
    await page.waitForFunction(() => window.room.engine.isRoomReady('films'), null, { timeout: START_LIMIT })
  })
})

test.describe('with one room', () => {
  test.use({ preparesAhead: true })
  test('a laptop prepares no other room', async ({ page }) => {
    await openRoom(page, 'wings=BOOKS')
    await pass(page, 10_000)
    expect(await page.evaluate(() => Reflect.get(window.room.engine, 'ahead') as unknown)).toBeNull()
  })
})
