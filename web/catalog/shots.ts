import type { Browser, BrowserContext, Page } from '@playwright/test'
import { fastClock, SCREEN_FRAME } from '../scale/clock.ts'
import { rest } from '../scale/room.ts'
import { prepare } from '../scale/silent.ts'
import { idsOf } from './drives.ts'
import type { Bounds, Ground, Rect, Stand } from './stand.ts'
import type { Chosen, Drive, Motion, State, WorldElement } from './types.ts'
import { animate, type Frame as MotionFrame } from './webp.ts'

declare global {
  interface Window {
    stand: Stand
  }
}

/** The usual window of the product. The papers and the camera have their sizes from it. */
const WINDOW = { width: 1150, height: 650 }
/** The density of the pictures. */
const DENSITY = 2
/** The width of a still picture in CSS pixels, and the limits of its height: a tall element gets a higher picture. */
const WIDTH = 800
const HEIGHTS = [440, WINDOW.height] as const
/** The part of the picture that the element fills. */
const FILL = 0.8
/** The near picture shows the element so many times larger than the product does. */
const NEAR = 4
const NEAR_HEIGHT = 500
/** With less of the element in the near picture, it shows only the wall. */
const LEAST_NEAR = 0.05
/** The view from the side, in degrees. */
const TURN = [34, 20] as const
/** The page gets its frames so many times faster than a screen, while nobody records. */
const SPEED = 8

const MOTION = { width: 480, density: 2, heights: [270, 480] } as const
/** One picture for each 3 frames of the product: 20 in a second. A long motion has fewer. */
const FRAMES_IN_PICTURE = 3
const MOST_PICTURES = 64
/** A motion that takes longer than this never ends. */
const LONGEST_FRAMES = 60 * 14
/** Nothing moves for so long at the end, so no late motion is missing. */
const STILL_FRAMES = 18
/** The animated picture waits at its end before it starts again. */
const PAUSE_MS = 1400
const STRIP = { count: 10, columns: 5, width: 480 }

const QUALITY = { still: 0.92, motion: 0.74, strip: 0.88 }

export interface Still {
  state: string
  light: 'day' | 'night'
  view: 'front' | 'side' | 'near'
  file: string
  width: number
  height: number
  /** How much larger than in the product the element is, for the views from the front. */
  zoom: number | null
}

export interface Recorded {
  motion: string
  how: string
  light: 'day' | 'night'
  animated: string
  strip: string
  width: number
  height: number
  stripWidth: number
  stripHeight: number
  /** The time of the motion in the product. */
  milliseconds: number
}

export interface Shots {
  stills: Still[]
  motions: Recorded[]
  notes: string[]
  files: Map<string, Buffer>
}

const slug = (text: string) => text.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/^-|-$/g, '')

/** Opens the demo, and puts the stand into the page. */
export async function openStand(browser: Browser, server: string, { url, isPage, prepare: change }: { url: string; isPage?: boolean | undefined; prepare?: Drive | undefined }): Promise<Page> {
  const context = await prepare(await browser.newContext({ viewport: WINDOW, deviceScaleFactor: DENSITY, locale: 'en-US', timezoneId: 'UTC' }))
  await context.addInitScript(fastClock, { speed: SPEED, frame: SCREEN_FRAME })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await change?.(page)
  await page.goto(server + url)
  if (isPage) return page
  await page.waitForFunction(() => 'room' in window, null, { timeout: 60_000 })
  await addStand(page)
  return page
}

/** Puts the stand into the page of the demo. */
export async function addStand(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await page.evaluate(async () => {
    const { createStand } = (await window.room.loadStand?.()) ?? {}
    if (!createStand) throw new Error('This build has no stand. Use the demo.')
    window.stand = createStand(window.room.engine)
  })
}

/** The cord of the lamp, without the pointer: a paper can be in front of it. @returns `false` when the reader can't use the lamp now */
async function setLamp(page: Page, isOn: boolean): Promise<boolean> {
  const canUse = await page.evaluate((isOn) => {
    if (window.room.isLampOn === isOn) return true
    const lamp = window.room.engine.itemOf('lamp')
    if (!lamp || !('use' in lamp)) return false
    lamp.use()
    return true
  }, isOn)
  if (canUse) await page.waitForFunction((isOn) => window.room.isLampOn === isOn, isOn)
  await rest(page)
  return canUse
}

/** Chooses the element with the parts of a state or of a motion. */
export async function select(page: Page, element: WorldElement, shown: Partial<Chosen>) {
  const chosen = shown.items ?? element.items
  const items = typeof chosen === 'function' ? await idsOf(page, chosen) : []
  await page.evaluate((selection) => { window.stand.select(selection) }, { parts: shown.parts ?? element.parts, items, papers: shown.papers ?? element.papers })
}

/** Fails when the motion didn't do what its name says. */
async function checkEnd(page: Page, { name, ends }: Motion) {
  if (!ends) return
  const [what, isTrue] = ends
  const items = await page.evaluate(() => window.stand.chosenItems)
  if (items.length === 0 || !isTrue(items)) throw new Error(`${name}: it must end with ${what}. The items at the end: ${items.map(({ title, position, board }) => `"${title}" (${position}, ${board})`).join(', ') || 'none'}.`)
}

export const rectOf = (page: Page) => page.evaluate(() => window.stand.rect)

/** Puts the ground to the element as it stands now. @returns `false` when the element isn't there */
export const setGround = (page: Page, ground: Ground) => page.evaluate((ground) => {
  const { bounds } = window.stand
  if (bounds) window.stand.setGround(ground, bounds)
  return bounds !== null
}, ground)

/** The part of the window for a picture with the element in its middle. @param fill the part of the picture that the element fills */
export function frame({ left, top, right, bottom }: Rect, width: number, [low, high]: readonly [number, number], fill = FILL) {
  const [wide, tall] = [Math.max(1, right - left), Math.max(1, bottom - top)]
  const height = Math.round(Math.min(high, Math.max(low, (width * tall) / wide)))
  const zoom = Math.min((width * fill) / wide, (height * fill) / tall)
  return { left: (left + right) / 2 - width / zoom / 2, top: (top + bottom) / 2 - height / zoom / 2, width, height, zoom }
}

/** Nobody sees more than the window. @param more the part of the window that the picture has on each side of it */
export function inWindow({ left, top, right, bottom }: Rect, more = 0.1): Rect {
  // The column to the next room is beside the window, and it comes in when the reader goes there.
  const aside = Math.max(0, left - WINDOW.width)
  return {
    left: Math.max(left, -WINDOW.width * more),
    top: Math.max(top, -WINDOW.height * more),
    right: Math.min(right, WINDOW.width * (1 + more) + aside),
    bottom: Math.min(bottom, WINDOW.height * (1 + more)),
  }
}

type Frame = ReturnType<typeof frame>

/** Keeps the picture in the window. The page writes no words outside of it, so a wide element with a paper would be there without them. */
export function stayInWindow({ left, top, width, height, zoom: wanted }: Frame): Frame {
  const zoom = Math.max(wanted, width / WINDOW.width, height / WINDOW.height)
  const place = (start: number, size: number, end: number) => Math.min(end - size / zoom, Math.max(0, start + size / wanted / 2 - size / zoom / 2))
  return { left: place(left, width, WINDOW.width), top: place(top, height, WINDOW.height), width, height, zoom }
}

/** Takes a picture of a part of the window with the element. */
export async function crop(page: Page, { left, top, width, height, zoom }: Frame, density: number, hasPapers: boolean, quality: number): Promise<Buffer> {
  await page.evaluate(([left, top, width, height, zoom, density]) => { window.stand.crop({ left, top }, width, height, zoom, density) }, [left, top, width, height, zoom, density] as const)
  return take(page, width, height, hasPapers, quality)
}

/** The picture of the stand. The words of the page are only in a picture of the browser. */
async function take(page: Page, width: number, height: number, hasPapers: boolean, quality: number): Promise<Buffer> {
  if (!hasPapers) {
    const data = await page.evaluate((quality) => window.stand.toFile(quality), quality)
    await page.evaluate(() => { window.stand.showPage() })
    return Buffer.from(data, 'base64')
  }
  const shot = await page.screenshot({ clip: { x: 0, y: 0, width, height }, animations: 'allow', caret: 'initial' })
  await page.evaluate(() => { window.stand.showPage() })
  return shot
}

/** A page without the product, for the work on pictures. */
export async function openDesk(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.goto('about:blank')
  return page
}

const urlOf = (file: Buffer) => `data:image/${file.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : 'png'};base64,${file.toString('base64')}`

export interface Tile { file: Buffer; x: number; y: number; width: number; height: number }

/** Draws pictures on one ground, and makes a WebP of it. The browser does it, so no other package is necessary. */
export async function compose(desk: Page, tiles: readonly Tile[], width: number, height: number, quality: number): Promise<Buffer> {
  const data = await desk.evaluate(
    async ({ tiles, width, height, quality }) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d')
      if (!context) throw new Error('No canvas')
      context.imageSmoothingQuality = 'high'
      Object.assign(context, { fillStyle: '#8d8b88' }).fillRect(0, 0, width, height)
      for (const { url, x, y, width, height } of tiles) {
        const image = new Image()
        image.src = url
        await image.decode()
        context.drawImage(image, x, y, width, height)
      }
      const url = canvas.toDataURL('image/webp', quality)
      if (!url.startsWith('data:image/webp')) throw new Error(`The browser makes no WebP of ${String(width)} x ${String(height)} pixels.`)
      return url.slice(url.indexOf(',') + 1)
    },
    { tiles: tiles.map(({ file, ...place }) => ({ url: urlOf(file), ...place })), width, height, quality },
  )
  return Buffer.from(data, 'base64')
}

/** Takes the still pictures of one state: from the front, from the side, and near, by day and by night. */
async function shootState(browser: Browser, server: string, desk: Page, element: WorldElement, state: State, shots: Shots) {
  let page = await openStand(browser, server, { url: state.url ?? element.url, isPage: element.isPage, prepare: state.prepare })
  try {
    if (element.isPage) {
      await state.go?.(page)
      const name = `${slug(state.name)}-front-day.webp`
      const size = { width: WINDOW.width * DENSITY, height: WINDOW.height * DENSITY }
      shots.files.set(name, await compose(desk, [{ file: await page.screenshot({ animations: 'allow' }), x: 0, y: 0, ...size }], size.width, size.height, QUALITY.still))
      shots.stills.push({ state: state.name, light: 'day', view: 'front', file: name, ...size, zoom: 1 })
      if (state.onlyDay) shots.notes.push(`${state.name}: only by day. ${state.onlyDay}`)
      return
    }
    if (!state.onlyDay) await setLamp(page, true)
    await state.go?.(page)
    await rest(page)
    await select(page, element, state)
    const hasPapers = (state.papers ?? element.papers).length > 0
    for (const light of ['day', 'night'] as const) {
      if (light === 'night') {
        if (state.onlyDay) {
          shots.notes.push(`${state.name}: only by day. ${state.onlyDay}`)
          break
        }
        if (!(await setLamp(page, false))) {
          // The lamp is out of reach in this state, so it goes off before.
          await page.context().close()
          page = await openStand(browser, server, { url: state.url ?? element.url, prepare: state.prepare })
          await setLamp(page, false)
          await state.go?.(page)
          await rest(page)
          await select(page, element, state)
          if (await page.evaluate(() => window.room.isLampOn)) throw new Error(`${state.name}: the lamp doesn't stay off in this state.`)
        }
      }
      const ground = state.ground ?? element.ground
      await setGround(page, ground)
      const whole = await rectOf(page)
      if (!whole) throw new Error(`${state.name}: the element isn't there.`)
      // Behind a wall and a floor is nothing, so they fill the picture.
      const isGround = ground === 'none'
      const isInWindow = element.isWide === true && hasPapers
      const rect = element.isWide ? inWindow(whole, isGround || isInWindow ? 0 : undefined) : whole
      const save = async (view: Still['view'], file: Buffer, width: number, height: number, zoom: number | null) => {
        const name = `${slug(state.name)}-${view}-${light}.webp`
        const size = { width: width * DENSITY, height: height * DENSITY }
        shots.files.set(name, hasPapers && zoom !== null ? await compose(desk, [{ file, x: 0, y: 0, ...size }], size.width, size.height, QUALITY.still) : file)
        shots.stills.push({ state: state.name, light, view, file: name, ...size, zoom })
      }
      const wanted = frame(rect, WIDTH, HEIGHTS, isGround ? 1 : undefined)
      const front = isInWindow ? stayInWindow(wanted) : wanted
      await save('front', await crop(page, front, DENSITY, hasPapers, QUALITY.still), front.width, front.height, front.zoom)
      const turn = state.turn === undefined ? element.turn : state.turn
      if (turn !== null) {
        const [around, above] = turn ?? TURN
        await page.evaluate(([around, above, width, height, density, isWide]) => { window.stand.turn(around, above, width, height, density, isWide) }, [around, above, WIDTH, front.height, DENSITY, element.isWide === true] as const)
        await save('side', await take(page, WIDTH, front.height, false, QUALITY.still), WIDTH, front.height, null)
      }
      // A small element is larger than that from the front already.
      if (front.zoom >= NEAR) continue
      const [x, y] = state.near ?? [0.5, 0.5]
      const near = { width: WIDTH, height: NEAR_HEIGHT, zoom: NEAR, left: rect.left + (rect.right - rect.left) * x - WIDTH / NEAR / 2, top: rect.top + (rect.bottom - rect.top) * y - NEAR_HEIGHT / NEAR / 2 }
      const close = isInWindow ? stayInWindow(near) : near
      const share = await page.evaluate((part) => window.stand.fillOf(part), { left: close.left, top: close.top, right: close.left + close.width / close.zoom, bottom: close.top + close.height / close.zoom })
      if (share < LEAST_NEAR) throw new Error(`${state.name}: the element fills only ${(share * 100).toFixed(0)}% of the near picture. Give the state another place in "near".`)
      await save('near', await crop(page, close, DENSITY, hasPapers, QUALITY.still), WIDTH, NEAR_HEIGHT, NEAR)
    }
  } finally {
    await page.context().close()
  }
}

/** Plays a motion with the held clock. @param onFrames runs after each step, with the number of the frames since the start */
async function play(page: Page, motion: Motion, onFrames: (count: number) => Promise<void>, every: number): Promise<number> {
  let count = 0
  const step = async (frames: number) => {
    for (let left = frames; left > 0; left--) {
      await page.evaluate(() => window.stepClock?.())
      count++
      if (count % every === 0) await onFrames(count)
    }
  }
  await page.evaluate(() => { window.holdClock?.(true) })
  await onFrames(0)
  await motion.play(page, step)
  if (motion.frames !== undefined) await step(Math.max(0, motion.frames - count))
  else {
    // An element that waits for an answer, such as the door to a friend, comes some frames after the action.
    let wasThere = false
    for (let still = 0; still < STILL_FRAMES || !wasThere; ) {
      if (count > LONGEST_FRAMES) throw new Error(wasThere ? `${motion.name}: the motion doesn't end after ${String(count)} frames.` : `${motion.name}: the element isn't there.`)
      await step(1)
      still = (await page.evaluate(() => window.room.isMoving || !window.room.isSettled)) ? 0 : still + 1
      wasThere ||= await page.evaluate(() => window.stand.rect !== null)
    }
  }
  return count
}

async function startMotion(browser: Browser, server: string, element: WorldElement, motion: Motion, light: 'day' | 'night'): Promise<Page> {
  const page = await openStand(browser, server, { url: motion.url ?? element.url, isPage: element.isPage, prepare: motion.prepare })
  if (element.isPage) {
    await motion.before?.(page)
    return page
  }
  await setLamp(page, light === 'day')
  await motion.before?.(page)
  await rest(page)
  await select(page, element, motion)
  if (motion.keepsView) await page.evaluate(() => { window.stand.keepView() })
  return page
}

/** Records a motion two times: first to find the part of the window that it needs, and then with a camera that stands still. */
async function record(browser: Browser, server: string, desk: Page, element: WorldElement, motion: Motion, light: 'day' | 'night', shots: Shots) {
  if (element.isPage) {
    await recordPage(browser, server, desk, element, motion, shots)
    return
  }
  const all: Rect = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  const first = await startMotion(browser, server, element, motion, light)
  let length: number
  // An element that comes has its ground where it is at the end.
  let bounds: Bounds | null
  try {
    bounds = await first.evaluate(() => window.stand.bounds)
    length = await play(first, motion, async () => {
      const rect = await rectOf(first)
      if (!rect) return
      Object.assign(all, { left: Math.min(all.left, rect.left), top: Math.min(all.top, rect.top), right: Math.max(all.right, rect.right), bottom: Math.max(all.bottom, rect.bottom) })
    }, FRAMES_IN_PICTURE)
    await checkEnd(first, motion)
    bounds ??= await first.evaluate(() => window.stand.bounds)
  } finally {
    await first.context().close()
  }
  if (all.left === Infinity) throw new Error(`${motion.name}: the element isn't there.`)
  const hasPapers = (motion.papers ?? element.papers).length > 0
  const isInWindow = element.isWide === true && hasPapers
  const seen = inWindow(all, isInWindow ? 0 : undefined)
  const wanted = frame(seen.right > seen.left && seen.bottom > seen.top ? seen : all, MOTION.width, MOTION.heights)
  const view = isInWindow ? stayInWindow(wanted) : wanted
  const every = Math.max(FRAMES_IN_PICTURE, Math.ceil(length / MOST_PICTURES))
  const pictures: Buffer[] = []
  const page = await startMotion(browser, server, element, motion, light)
  try {
    if (bounds) await page.evaluate(([ground, bounds]) => { window.stand.setGround(ground, bounds) }, [motion.ground ?? element.ground, bounds] as const)
    await play(page, motion, async () => { pictures.push(await crop(page, view, MOTION.density, hasPapers, QUALITY.still)) }, every)
  } finally {
    await page.context().close()
  }
  await save(desk, motion, light, pictures, { width: view.width * MOTION.density, height: view.height * MOTION.density }, every, length, shots)
}

/** A page that isn't a part of the room fills the window. */
async function recordPage(browser: Browser, server: string, desk: Page, element: WorldElement, motion: Motion, shots: Shots) {
  const page = await startMotion(browser, server, element, motion, 'day')
  const pictures: Buffer[] = []
  let count = 0
  try {
    await page.evaluate(() => { window.holdClock?.(true) })
    const take = async () => { pictures.push(await page.screenshot({ animations: 'allow' })) }
    await take()
    await motion.play(page, async (frames) => {
      for (let left = frames; left > 0; left--) {
        await page.evaluate(() => window.stepClock?.())
        if (++count % FRAMES_IN_PICTURE === 0) await take()
      }
    })
    await take()
  } finally {
    await page.context().close()
  }
  // The library loads with the real time, so the pictures before the first change are the same.
  let first = 0
  while (first + 2 < pictures.length && pictures[first + 1]?.equals(pictures[first] ?? Buffer.alloc(0))) first++
  const seen = pictures.slice(first)
  await save(desk, motion, 'day', seen, { width: MOTION.width * MOTION.density, height: Math.round((MOTION.width * MOTION.density * WINDOW.height) / WINDOW.width) }, FRAMES_IN_PICTURE, seen.length * FRAMES_IN_PICTURE, shots)
}

/** A smaller difference of a color comes from the compression, and nobody sees it. */
const SAME_COLOR = 3

/**
 * Makes the frames of a motion. Most of a picture doesn't change, so a frame has only the rectangle with the change. It costs no quality, and the
 * file is much smaller.
 */
export async function toFrames(desk: Page, pictures: readonly Buffer[], size: { width: number; height: number }, milliseconds: number): Promise<MotionFrame[]> {
  const frames: MotionFrame[] = []
  const memory = await desk.evaluateHandle(({ width, height }) => {
    const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('No canvas')
    context.imageSmoothingQuality = 'high'
    return { context, shown: null as ImageData | null }
  }, size)
  for (const file of pictures) {
    const part = await memory.evaluate(async (memory, { url, quality, limit }) => {
      const { context, shown } = memory
      const { width, height } = context.canvas
      const image = new Image()
      image.src = url
      await image.decode()
      context.drawImage(image, 0, 0, width, height)
      const now = context.getImageData(0, 0, width, height)
      let [left, top, right, bottom] = shown ? [width, height, 0, 0] : [0, 0, width, height]
      for (let at = 0; shown && at < now.data.length; at++) {
        if (Math.abs((now.data[at] ?? 0) - (shown.data[at] ?? 0)) <= limit) continue
        const [x, y] = [(at >> 2) % width, Math.floor((at >> 2) / width)]
        ;[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)]
      }
      if (right <= left) return null
      // A frame starts at an even pixel.
      ;[left, top] = [left - (left % 2), top - (top % 2)]
      const place = { x: left, y: top, width: right - left, height: bottom - top }
      const piece = Object.assign(document.createElement('canvas'), { width: place.width, height: place.height })
      piece.getContext('2d')?.drawImage(context.canvas, -left, -top)
      if (shown) for (let y = top; y < bottom; y++) shown.data.set(now.data.subarray((y * width + left) * 4, (y * width + right) * 4), (y * width + left) * 4)
      else memory.shown = now
      const file = piece.toDataURL('image/webp', quality)
      return { ...place, file: file.slice(file.indexOf(',') + 1) }
    }, { url: urlOf(file), quality: QUALITY.motion, limit: SAME_COLOR })
    const last = frames.at(-1)
    if (part) frames.push({ ...part, file: Buffer.from(part.file, 'base64'), milliseconds })
    else if (last) last.milliseconds += milliseconds
  }
  await memory.dispose()
  const last = frames.at(-1)
  if (last) last.milliseconds += PAUSE_MS - milliseconds
  return frames
}

/** Joins the pictures of a motion to the animated one, and to the strip. */
async function save(desk: Page, motion: Motion, light: 'day' | 'night', recorded: readonly Buffer[], size: { width: number; height: number }, every: number, length: number, shots: Shots) {
  // The product can be busy for longer than the reader sees a change.
  const end = recorded.at(-1)
  const pictures = end ? recorded.slice(0, recorded.findLastIndex((each) => !each.equals(end)) + 2) : []
  if (pictures.length < 2) throw new Error(`${motion.name}: nothing changes in the picture. The action doesn't reach the element.`)
  const frames = await toFrames(desk, pictures, size, Math.round((every * 1000) / 60))
  const cell = { width: STRIP.width, height: Math.round((STRIP.width * size.height) / size.width) }
  const chosen = Array.from({ length: Math.min(STRIP.count, pictures.length) }, (_, index) => pictures[Math.round((index * (pictures.length - 1)) / Math.max(1, Math.min(STRIP.count, pictures.length) - 1))]).filter((each) => each !== undefined)
  const strip = { width: STRIP.width * STRIP.columns, height: cell.height * Math.ceil(chosen.length / STRIP.columns) }
  const name = `${slug(motion.name)}-${light}`
  shots.files.set(`motion-${name}.webp`, animate(frames, size.width, size.height))
  shots.files.set(`strip-${name}.webp`, await compose(desk, chosen.map((file, index) => ({ file, x: (index % STRIP.columns) * cell.width, y: Math.floor(index / STRIP.columns) * cell.height, ...cell })), strip.width, strip.height, QUALITY.strip))
  shots.motions.push({ motion: motion.name, how: motion.how, light, animated: `motion-${name}.webp`, strip: `strip-${name}.webp`, ...size, stripWidth: strip.width, stripHeight: strip.height, milliseconds: Math.round((Math.min(length, (pictures.length - 1) * every) * 1000) / 60) })
}

/** All pictures of one element. A part that fails is an error in the result, and the other parts go on. */
export async function shootElement(browser: Browser, server: string, desk: Page, element: WorldElement): Promise<{ shots: Shots; errors: string[] }> {
  const shots: Shots = { stills: [], motions: [], notes: [], files: new Map() }
  const errors: string[] = []
  const attempt = async (what: string, work: () => Promise<void>) => {
    try {
      await work()
    } catch (error) {
      errors.push(`${what}: ${error instanceof Error ? error.message.split('\n').slice(0, 4).join(' ') : String(error)}`)
    }
  }
  for (const state of element.states) await attempt(`the state "${state.name}"`, () => shootState(browser, server, desk, element, state, shots))
  for (const motion of element.motions) {
    for (const light of motion.atNight ? (['day', 'night'] as const) : (['day'] as const)) await attempt(`the motion "${motion.name}"`, () => record(browser, server, desk, element, motion, light, shots))
  }
  return { shots, errors }
}
