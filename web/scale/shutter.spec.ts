import { expect, type Page } from '@playwright/test'
import type { DeskProbe } from '../src/world/deskHook.ts'
import { pagePolicy } from './csp.ts'
import { announced, expectStill, pass, rest, START_LIMIT, test } from './room.ts'

/** What a page wrote down about its shutter. */
interface Log {
  lifts: { duration: number; properties: string[]; isFinished: boolean; elapsed: number }[]
  /** The place of the rail at each quarter of the lift. */
  rail: number[]
  /** How the knob goes on from the start of the lift: its last place from 0 to 1, and the milliseconds until then. */
  knobAtLift: { end: number; left: number } | null
  /** The place of the knob in each frame, from 0 to 1. */
  knob: number[]
  /** The largest distance in a frame between the end of the filled part of the slot and the middle of the knob, in pixels. */
  fillError: number
  opacity: number
  /** The room at the start of the lift, see `describe`. */
  room: unknown
  runningAtLift: string[]
  /** A motion of the scene ran at the start of the lift. */
  isMovingAtLift: boolean
  status: string[]
  announcedEarly: string
  focusEarly: string
}

declare global {
  interface Window {
    log: Log
    desk: DeskProbe
    describe: () => unknown
    releaseLibrary?: () => void
  }
}

/** Writes down each change of the shutter, from the start of the page. */
function watch() {
  const round = (value: unknown) => JSON.parse(JSON.stringify(value), (_, each: unknown) => (typeof each === 'number' ? Math.round(each * 10) / 10 : each)) as unknown
  window.describe = () => {
    const { engine, books, isLampOn } = window.room
    const { slotLine, parts, cardOnWindow, isAway } = window.desk
    return round({
      camera: engine.rig.camera.position.toArray(),
      lens: engine.rig.camera.projectionMatrix.elements,
      isLampOn,
      books: books.map(({ itemId, x, y, z, hasText }) => ({ itemId, x, y, z, hasText })),
      bell: window.room.object('desk-call'),
      desk: { slotLine, parts, cardOnWindow, isAway },
      papers: [...document.querySelectorAll('.desk-paper')].map((paper) => paper.getAttribute('style')),
    })
  }
  const log: Log = { lifts: [], rail: [], knobAtLift: null, knob: [], fillError: 0, opacity: 1, room: null, runningAtLift: [], isMovingAtLift: false, status: [], announcedEarly: '', focusEarly: '' }
  window.log = log
  const animate = Reflect.get(Element.prototype, 'animate')
  Element.prototype.animate = function (this: Element, frames, options) {
    const motion = animate.call(this, frames, options)
    if (this.matches('.first-cloth, #first')) {
      const properties = [frames].flat().flatMap((frame) => Object.keys(frame ?? {})).filter((name) => name !== 'offset' && name !== 'easing')
      const lift = { duration: typeof options === 'object' ? Number(options.duration) : 0, properties: [...new Set(properties)], isFinished: false, elapsed: 0 }
      const start = performance.now()
      log.lifts.push(lift)
      void motion.finished.then(() => {
        lift.isFinished = true
        lift.elapsed = performance.now() - start
      })
      // A slow machine can skip frames, so the test looks at the places of the motion itself.
      if (log.rail.length === 0 && this.matches('.first-cloth')) {
        const { delay = 0 } = options as KeyframeAnimationOptions
        log.rail = [0, 0.25, 0.5, 0.75, 1].map((share) => {
          motion.currentTime = delay + share * lift.duration
          return document.querySelector('.first-rail')?.getBoundingClientRect().bottom ?? 0
        })
        motion.currentTime = 0
        const knob = document.querySelector('.first-knob')
        const run = document.querySelector('.first-run')?.getBoundingClientRect()
        const way = knob?.getAnimations().find((each) => each instanceof CSSTransition)
        if (knob && run) {
          const place = () => (knob.getBoundingClientRect().left - run.left) / run.width
          const now = Number(way?.currentTime ?? 0)
          const end = Number(way?.effect?.getComputedTiming().endTime ?? 0)
          if (way) way.currentTime = end - 0.01
          // Without a motion, the knob is at its last place already.
          log.knobAtLift = { end: place(), left: way ? (end - now) / way.playbackRate : 0 }
          if (way) way.currentTime = now
        }
      }
      if (log.room === null && 'room' in window) {
        log.room = window.describe()
        log.isMovingAtLift = window.room.isMoving
        log.runningAtLift = document.getAnimations().flatMap(({ effect }) => (effect instanceof KeyframeEffect && effect.target?.closest('#root') ? [`${effect.target.localName} ${effect.target.className}`] : []))
      }
    }
    return motion
  }
  const look = () => {
    const root = document.getElementById('first')
    if (root) {
      const run = root.querySelector('.first-run')?.getBoundingClientRect()
      const knob = root.querySelector('.first-knob')?.getBoundingClientRect()
      const fill = root.querySelector('.first-fill')?.getBoundingClientRect()
      if (run && knob && fill) {
        log.knob.push((knob.left - run.left) / run.width)
        log.fillError = Math.max(log.fillError, Math.abs(fill.right - knob.left))
      }
      log.opacity = Math.min(log.opacity, Number(getComputedStyle(root).opacity))
      const status = root.querySelector('[role=status]')?.textContent ?? ''
      if (status !== (log.status.at(-1) ?? '')) log.status.push(status)
      log.announcedEarly ||= document.querySelector('.world [aria-live]')?.textContent ?? ''
      if (root.dataset['phase'] !== 'open' && document.activeElement !== document.body) log.focusEarly ||= document.activeElement?.outerHTML.slice(0, 80) ?? ''
    }
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

const shutter = (page: Page) => page.locator('#first')
const phase = (page: Page) => shutter(page).getAttribute('data-phase')
const log = (page: Page) => page.evaluate(() => window.log)
const share = (page: Page) => page.evaluate(() => Number(document.getElementById('first')?.style.getPropertyValue('--first-progress')))
const isWorld = (url: URL) => /\/assets\/World-.*\.js$/.test(url.pathname)

/** The page thinks that its first paint was this time ago, because the speed of the machine must not choose the lift. */
const setFirstPaint = (page: Page, milliseconds: number) =>
  page.addInitScript((time) => {
    Object.defineProperty(performance, 'getEntriesByName', { value: () => [{ startTime: performance.now() - time }] })
  }, milliseconds)

const HOLD_MS = 3000

/** The shutter stays closed until `releaseLibrary`: a slow machine can need more time for the room than a fixed hold has. */
async function openWithHold(page: Page, query: string) {
  await page.addInitScript((hold) => {
    const wait = window.setTimeout.bind(window)
    window.setTimeout = ((handler: () => void, time?: number) => {
      if (time !== hold) return wait(handler, time)
      window.releaseLibrary = handler
      return 0
    }) as typeof window.setTimeout
  }, HOLD_MS)
  await page.goto(`/?hold=${String(HOLD_MS)}${query}`)
}

const releaseLibrary = (page: Page) => page.evaluate(() => { window.releaseLibrary?.() })

// The lift is a motion of the browser itself, and these tests look at its time.
test.use({ clock: 'real' })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(watch)
})

/** The whole lift ran: the rail went from its place out of the window, with places between them, and nothing faded. */
function expectLift({ lifts, rail, opacity, fillError }: Log, duration: number, height: number) {
  expect(lifts).toHaveLength(5)
  for (const { elapsed, ...lift } of lifts) {
    expect(lift).toEqual({ duration, properties: ['transform'], isFinished: true })
    expect(elapsed).toBeGreaterThanOrEqual(duration - 20)
  }
  expect(opacity).toBe(1)
  expect(fillError).toBeLessThan(1)
  const [start = 0, , middle = 0, , end = 0] = rail
  expect(start).toBeCloseTo(height, 0)
  expect(middle).toBeLessThan(height * 0.9)
  expect(middle).toBeGreaterThan(height * 0.2)
  expect(end).toBeLessThan(0)
  expect(rail).toEqual([...rail].sort((a, b) => b - a))
}

/** The knob goes its whole way before the shutter is gone. A long frame can have the end of both motions, so this looks at the motion of the knob itself. */
function expectWholeWay({ knobAtLift }: Log, liftMs: number) {
  expect(knobAtLift?.end).toBeCloseTo(1, 2)
  expect(knobAtLift?.left).toBeLessThan(liftMs)
}

/** The delay of a slow lift and the lift itself, see `src/world/first/shutter.ts`. */
const SLOW_LIFT_MS = 180 + 900

for (const [name, query] of [['a signed-in reader', ''], ['the front desk', '?signedOut=1']] as const) {
  test(`the shutter rolls up for ${name} when the room is ready and still`, async ({ page }) => {
    // The first paint of a slow load.
    await setFirstPaint(page, 1000)
    // Without a hold, the motions of the room and the shutter start as near together as they can.
    await page.goto(`/${query}`)
    await rest(page)
    await expect(shutter(page)).toHaveCount(0)
    const result = await log(page)
    expectLift(result, 900, 650)
    // The camera, the books, the desk, and its card were at their last places already when the shutter started.
    expect(result.room).toEqual(await page.evaluate(() => window.describe()))
    expect(result.room).toMatchObject(query ? { desk: { isAway: true, parts: { cards: { reader: { isThere: true } } } } } : { isLampOn: true, desk: { slotLine: null, isAway: false } })
    expect(await page.evaluate(() => window.room.books.length > 0)).toBe(!query)
    expect(result.runningAtLift).toEqual([])
    expect(result.isMovingAtLift).toBe(false)
    expectWholeWay(result, SLOW_LIFT_MS)
  })
}

test.describe('on a screen with two pixels for one', () => {
  test.use({ deviceScaleFactor: 2 })
  test('the last picture of a computer without a graphics card is there before the shutter starts', async ({ page }) => {
    await setFirstPaint(page, 1000)
    // The page thinks that the processor draws. The switch of the tests is on, so the room starts with few pixels.
    await page.addInitScript(() => {
      const getParameter = Reflect.get(WebGL2RenderingContext.prototype, 'getParameter')
      WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, name) {
        return name === this.RENDERER ? 'SwiftShader' : (getParameter.call(this, name) as unknown)
      }
      const animate = Reflect.get(Element.prototype, 'animate')
      Element.prototype.animate = function (this: Element, frames, options) {
        if (this.matches('.first-cloth') && !('lift' in window)) {
          const lift = { isSettled: window.room.isSettled, ratios: [] as number[] }
          Object.assign(window, { lift })
          const look = () => {
            const { ratio } = window.room.sharpness
            if (lift.ratios.at(-1) !== ratio) lift.ratios.push(ratio)
            requestAnimationFrame(look)
          }
          look()
        }
        return animate.call(this, frames, options)
      }
    })
    await page.goto('/')
    await rest(page)
    expectLift(await log(page), 900, 650)
    expectWholeWay(await log(page), SLOW_LIFT_MS)
    // The sharp picture of a pause comes after one second. It must not come while the reader looks at the room.
    await page.waitForTimeout(1200)
    expect(await page.evaluate(() => Reflect.get(window, 'lift') as unknown)).toEqual({ isSettled: true, ratios: [1] })
  })
})

test('the shutter doesn’t come back when the session ends', async ({ page }) => {
  await page.goto('/')
  await rest(page)
  await page.evaluate(() => {
    window.desk.endSession()
    document.dispatchEvent(new Event('visibilitychange'))
  })
  // The name of the reader is on the card already.
  const password = page.locator('.reader-card').getByLabel('Password', { exact: true })
  await expect(password).toBeFocused()
  await expect(page.locator('.world')).not.toHaveAttribute('inert')
  await page.keyboard.type('secret')
  await expect(password).toHaveValue('secret')
  await rest(page)
  await expect(shutter(page)).toHaveCount(0)
  expect((await log(page)).lifts).toHaveLength(5)
})

test('the shutter waits for a motion of the style sheet in the room', async ({ page }) => {
  await page.goto('/?hold=1000&signedOut=1')
  // The ink of a card comes in this way. A slow one shows that the shutter waits.
  await page.waitForFunction(() => {
    document.querySelector('.world h1')?.animate({ opacity: [0, 1] }, { duration: 4000 })
    return document.querySelector('.world h1') !== null
  })
  await rest(page)
  const { lifts, runningAtLift } = await log(page)
  expect(lifts).toHaveLength(5)
  expect(runningAtLift).toEqual([])
})

test('the sign of progress follows the real load and never goes backward', async ({ page }) => {
  let release: () => void = () => undefined
  const isReleased = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(isWorld, async (route) => {
    await isReleased
    await route.continue()
  })
  await openWithHold(page, '')
  await expect.poll(() => share(page)).toBe(0.1)
  // Without an event, nothing moves.
  await page.waitForTimeout(1500)
  expect(await share(page)).toBe(0.1)
  release()
  // The library is held, so everything else is there before it.
  await expect.poll(() => share(page), { timeout: START_LIMIT }).toBe(0.85)
  expect(await phase(page)).toBe('load')
  await releaseLibrary(page)
  await rest(page)
  // A busy machine can skip the frame of a short state, so the test reads the sums themselves.
  const progress = await page.evaluate(() => [...window.room.progressSums])
  expect(progress.length).toBeGreaterThan(3)
  expect(progress).toEqual([...progress].sort((a, b) => a - b))
  expect(progress.at(-2)).toBe(0.85)
  expect(progress.at(-1)).toBe(1)
})

test('the light between the slats is the sign of progress in the other form', async ({ page }) => {
  await page.goto('/?hold=4500&bar=slats')
  await expect.poll(() => share(page)).toBeGreaterThan(0.1)
  await expect(page.locator('.first-gauge').first()).toBeHidden()
  await expect(page.locator('.first-leaks').first()).not.toHaveCSS('clip-path', 'none')
})

test('a fast load has the same whole lift in less time', async ({ page }) => {
  // No test machine is always fast enough, so the page gets a first paint that was a moment ago.
  await setFirstPaint(page, 100)
  await page.goto('/')
  await rest(page)
  const result = await log(page)
  expectLift(result, 320, 650)
  expect(result.knob[0]).toBeLessThan(0.2)
  expectWholeWay(result, 320)
})

test('the room gets no input and says nothing while the shutter is closed', async ({ page }) => {
  await openWithHold(page, '&signedOut=1')
  await page.waitForFunction(() => 'room' in window && window.room.frames > 3, null, { timeout: START_LIMIT })
  await expect(page.locator('.world')).toHaveAttribute('inert')
  for (const key of ['Tab', 'Enter', 'PageDown', 'a']) await page.keyboard.press(key)
  await page.mouse.click(575, 330)
  await page.mouse.wheel(0, 500)
  expect(await page.evaluate(() => document.elementFromPoint(575, 330)?.closest('#first')?.id)).toBe('first')
  expect(await phase(page)).toBe('load')
  await releaseLibrary(page)
  await rest(page)
  const { status, announcedEarly, focusEarly } = await log(page)
  expect(status).toEqual(['The library is opening.'])
  expect(announcedEarly).toBe('')
  expect(focusEarly).toBe('')
  // Then the room speaks, and the pen goes to the first line of the card.
  await expect(announced(page)).toHaveText(/You are at the front desk/)
  await expect(page.locator('.reader-card input').first()).toBeFocused()
  await expect(page.locator('.reader-card input').first()).toHaveValue('')
})

test('the keys don’t move the shelves behind the shutter', async ({ page }) => {
  await openWithHold(page, '&books=2000')
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.keyboard.press('PageDown')
  expect(await phase(page)).toBe('load')
  await releaseLibrary(page)
  await rest(page)
  expect(await page.evaluate(() => window.room.scroll.bookcase)).toBe(0)
  await page.keyboard.press('PageDown')
  await expect.poll(() => page.evaluate(() => window.room.scroll.bookcase)).toBeGreaterThan(0)
})

test('the shutter opens on the dark room when neither the session nor the library answers', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort())
  await page.goto('/?http=1')
  await rest(page)
  expect((await log(page)).lifts).toHaveLength(5)
  expect(await page.evaluate(() => window.room.isLampOn)).toBe(false)
  await expect(announced(page)).toHaveText(/Pull the lamp cord to try again/)
  await expectStill(page)
})

test('the shutter gives way to the lists without WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (this: HTMLCanvasElement, type: string) => unknown
    Reflect.set(HTMLCanvasElement.prototype, 'getContext', function (this: HTMLCanvasElement, type: string) {
      return type.startsWith('webgl') ? null : getContext.call(this, type)
    })
  })
  await page.goto('/')
  await expect(shutter(page)).toHaveCount(0)
  expect((await log(page)).lifts).toMatchObject([{ duration: 160, properties: ['opacity'], isFinished: true }])
  await expect(page.locator('.mirror-visible')).toBeVisible()
  await expect(page.locator('.world')).not.toHaveAttribute('inert')
})

for (const [name, isSaved] of [['of the device', false], ['in the drawer', true]] as const) {
  test(`the shutter is still and fades with the calm setting ${name}`, async ({ page }) => {
    if (isSaved) await page.addInitScript(() => { localStorage.setItem('art-library.motion', 'REDUCED') })
    else await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/?hold=2000')
    await expect.poll(() => share(page)).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    await rest(page)
    const { lifts, knob, fillError } = await log(page)
    expect(fillError).toBeLessThan(1)
    expect(lifts).toMatchObject([{ duration: 160, properties: ['opacity'], isFinished: true }])
    // The knob has only the places of the stages.
    expect(new Set(knob.map((place) => Math.round(place * 100))).size).toBeLessThanOrEqual(7)
    expect(knob.every((place) => Math.abs(place * 20 - Math.round(place * 20)) < 0.1)).toBe(true)
  })
}

test('nothing on the shutter moves before the app knows the setting', async ({ page }) => {
  await page.route(/\/assets\/index-.*\.js$/, (route) => route.abort())
  await page.goto('/')
  await expect(page.locator('.first-plate').first()).toBeVisible()
  const motions = await page.evaluate(() => document.getAnimations().map(({ effect }) => (effect instanceof KeyframeEffect ? effect.target?.className : '')))
  // Only the time limit of the paper runs.
  expect(motions).toEqual(['first-note'])
})

test('a paper on the shutter offers another try when the app doesn’t start', async ({ page }) => {
  const isIndex = /\/assets\/index-.*\.js$/
  await page.route(isIndex, (route) => route.abort())
  await page.goto('/')
  const link = page.getByRole('link', { name: 'Try again' })
  await expect(link).toBeHidden()
  // The style sheet waits 20 seconds.
  await page.evaluate(() => { for (const motion of document.getAnimations()) motion.finish() })
  await expect(link).toBeVisible()
  await page.unroute(isIndex)
  await page.keyboard.press('Tab')
  // Safari goes to a link only with the Option key.
  if (!(await link.evaluate((element) => element === document.activeElement))) await link.focus()
  await page.keyboard.press('Enter')
  await rest(page)
  expect(await page.evaluate(() => window.room.books.length)).toBeGreaterThan(0)
})

test('a paper on the shutter tells at once that the room can’t load', async ({ page }) => {
  await page.route(isWorld, (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Try again' })).toBeVisible()
  await expect(page.locator('.first-status')).toHaveText('The library didn’t open.')
})

test('the page works with the policy of the gateway', async ({ page }) => {
  await page.addInitScript(() => {
    const problems: string[] = []
    Object.assign(window, { problems })
    document.addEventListener('securitypolicyviolation', ({ violatedDirective, blockedURI }) => problems.push(`${violatedDirective} ${blockedURI}`))
  })
  await page.route(({ pathname }) => pathname === '/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': pagePolicy() } })
  })
  await page.goto('/?hold=1000')
  await rest(page)
  expect((await log(page)).lifts).toHaveLength(5)
  // The covers of the demo data are on other sites, and the policy stops them.
  expect(await page.evaluate(() => (window as unknown as { problems: string[] }).problems.filter((each) => !each.startsWith('img-src https:')))).toEqual([])
})

for (const query of ['', '?signedOut=1']) {
  test(`the room draws no frames after the shutter is gone, with "${query}"`, async ({ page }) => {
    await page.goto(`/${query}`)
    await rest(page)
    await page.mouse.move(0, 0)
    await rest(page)
    const frames = await page.evaluate(() => window.room.frames)
    await pass(page, 10_000)
    expect(await page.evaluate(() => window.room.frames)).toBe(frames)
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  })
}
