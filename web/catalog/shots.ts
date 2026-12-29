import type { Browser, BrowserContext, Page } from '@playwright/test'
import { deflateRawSync } from 'node:zlib'
import { fastClock, SCREEN_FRAME } from '../scale/clock.ts'
import { rest } from '../scale/room.ts'
import { prepare } from '../scale/silent.ts'
import { idsOf } from './drives.ts'
import type { Bounds, Ground, Own, Rect, Stand } from './stand.ts'
import type { Chosen, Drive, Motion, State, WorldElement } from './types.ts'
import { drawFrames, type Frame as MotionFrame } from './frames.ts'
import { maskOf } from './mask.ts'
import { steadyPage } from './steadyPage.ts'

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
/** A near picture with fewer pixels of things than this part shows only the wall. The boxes of the element can't say it: they also have the air between its parts. */
const LEAST_THINGS = 0.01
/** The view from the side, in degrees. */
const TURN = [34, 20] as const
/** The page gets its frames so many times faster than a screen, while nobody records. */
const SPEED = 8

/** The papers say dates such as the last day of an invitation, so each shoot has the same day. */
const DATE = Date.UTC(2026, 11, 1, 10)

const MOTION = { width: 480, density: 2, heights: [270, 480], mask: 0.5 } as const
/** One picture for each 3 frames of the product: 20 in a second. A long motion has the same rate, or it looks as if the product were slow. */
const FRAMES_IN_PICTURE = 3
const PICTURE_MS = (FRAMES_IN_PICTURE * 1000) / 60
/** A motion that takes longer than this never ends. */
const LONGEST_FRAMES = 60 * 17
/** The longest time without a step in the action of a motion. It is longer than the waits of Playwright, which have better words. */
const LONGEST_WAIT_MS = 45_000
/** Nothing moves for so long at the end, so no late motion is missing. */
export const STILL_FRAMES = 18
/** The page waits at its end before it starts again. */
const PAUSE_MS = 1400

const QUALITY = 0.92

export interface Still {
  state: string
  light: 'day' | 'night'
  view: 'front' | 'side' | 'near'
  file: string
  width: number
  height: number
  /** How much larger than in the product the element is, for the views from the front. */
  zoom: number | null
  /** The file for the comparison with other shoots. A picture from the side has a light and words that the room doesn't have, so it has another one. */
  look: string
  mask: MaskFile | null
}

/** The pixels of the element itself, see `mask.ts`. A motion has one mask after the other in the file. */
export interface MaskFile {
  file: string
  width: number
  height: number
}

export interface Recorded {
  motion: string
  how: string
  light: 'day' | 'night'
  /** The file with all frames. */
  sheet: string
  frames: MotionFrame[]
  width: number
  height: number
  /** The time of the motion in the product. */
  milliseconds: number
  /** One mask for each `every` milliseconds. */
  mask: (MaskFile & { every: number }) | null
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
  await context.addInitScript(fastClock, { speed: SPEED, frame: SCREEN_FRAME, date: DATE })
  await context.addInitScript(steadyPage)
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
    const { createStand } = await window.room.loadStand()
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

/**
 * Tells the element itself from the things that carry it or are around it.
 *
 * @returns `undefined` when everything in the picture is the element
 */
export function ownOf(element: Pick<WorldElement, 'parts' | 'items' | 'itemsOf' | 'fit'>, shown: Partial<Chosen>): Own | undefined {
  const fit = shown.fit ?? element.fit
  if (fit === 'items') return { parts: [], hasItems: true }
  if (fit !== undefined) return { parts: fit, hasItems: false }
  const hasItems = ({ items, itemsOf }: Partial<Chosen>) => typeof items === 'function' || itemsOf !== undefined
  const parts = shown.parts ?? element.parts
  // An item has no parts. The furniture and the objects beside it, for example the crate, are never the item.
  if (element.parts.length === 0 && hasItems(element)) {
    const own = parts.filter((part) => !/^(objects\.|piece:)/.test(part))
    return own.length < parts.length ? { parts: own, hasItems: true } : undefined
  }
  // A state or a motion that shows more than the element has the other things around it.
  if (element.parts.length === 0 || !element.parts.every((part) => parts.includes(part))) return undefined
  const isMore = parts.length > element.parts.length || (hasItems(shown) && !hasItems(element))
  return isMore ? { parts: element.parts, hasItems: hasItems(element) } : undefined
}

/** Chooses the element with the parts of a state or of a motion. */
export async function select(page: Page, element: WorldElement, shown: Partial<Chosen>) {
  const chosen = shown.items ?? element.items
  const items = typeof chosen === 'function' ? await idsOf(page, chosen) : []
  await page.evaluate((selection) => { window.stand.select(selection) }, { parts: shown.parts ?? element.parts, items, papers: shown.papers ?? element.papers, itemsOf: shown.itemsOf ?? element.itemsOf, fit: shown.fit ?? element.fit, own: ownOf(element, shown) })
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
export async function crop(page: Page, { left, top, width, height, zoom }: Frame, density: number, hasPapers: boolean, quality: number | null): Promise<Buffer> {
  await page.evaluate(([left, top, width, height, zoom, density]) => { window.stand.crop({ left, top }, width, height, zoom, density) }, [left, top, width, height, zoom, density] as const)
  return take(page, width, height, hasPapers, quality)
}

type Bits = { width: number; height: number; planes: string } | null

/** The mask of the last picture. */
const takeMask = (page: Page, density: number): Promise<Bits> => page.evaluate((density) => window.stand.mask(density), density)

/** The part of a picture with the element or with the things around it. */
function thingsIn(mask: Bits): number {
  if (!mask) return 1
  let count = 0
  for (const byte of Buffer.from(mask.planes, 'base64')) for (let bits = byte; bits > 0; bits >>= 1) count += bits & 1
  return count / (mask.width * mask.height)
}

/** The brightness of a wall changes slowly, and by less than this over a near picture. */
const PLAIN = 45

/** If a picture shows only a wall with its light. */
const isPlain = (desk: Page, file: Buffer): Promise<boolean> => desk.evaluate(async ({ url, limit }) => {
  const image = new Image()
  image.src = url
  await image.decode()
  const [width, height] = [80, 50]
  const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')
  if (!context) throw new Error('No canvas')
  context.drawImage(image, 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  const greens = Array.from({ length: width * height }, (_, at) => data[at * 4 + 1] ?? 0)
  return Math.max(...greens) - Math.min(...greens) < limit
}, { url: urlOf(file), limit: PLAIN })

/** Keeps masks of one size in a file. A moment without the element has an empty mask. */
function saveMasks(shots: Shots, name: string, masks: readonly Bits[]): MaskFile | null {
  const size = masks.find((mask) => mask !== null)
  if (!size) return null
  const empty = Buffer.alloc(Math.ceil((size.width * size.height) / 8) * 2)
  shots.files.set(name, deflateRawSync(Buffer.concat(masks.map((mask) => (mask ? Buffer.from(mask.planes, 'base64') : empty)))))
  return { file: name, width: size.width, height: size.height }
}

/** The picture of the stand. The words of the page are only in a picture of the browser. */
async function take(page: Page, width: number, height: number, hasPapers: boolean, quality: number | null): Promise<Buffer> {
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

/** The room is at rest, and no paper has a motion of the page, for example a line that closes. The room doesn't wait for these. */
async function restAll(page: Page) {
  await rest(page)
  await page.waitForFunction(() => !document.getAnimations().some(({ playState, effect }) => playState === 'running' && effect?.getComputedTiming().endTime !== Infinity))
  await rest(page)
}

/** Brings the room into the state, and chooses the element there. */
async function enter(page: Page, element: WorldElement, state: State) {
  await state.go?.(page)
  await restAll(page)
  await select(page, element, state)
  if (!state.pointer) return
  await page.evaluate(() => { window.stand.keepFrame() })
  await state.pointer(page)
  await rest(page)
}

/** Takes the still pictures of one state: from the front, from the side, and near, by day and by night. */
async function shootState(browser: Browser, server: string, desk: Page, element: WorldElement, state: State, shots: Shots) {
  let page = await openStand(browser, server, { url: state.url ?? element.url, isPage: element.isPage, prepare: state.prepare })
  try {
    if (element.isPage) {
      await state.go?.(page)
      const name = `${slug(state.name)}-front-day.webp`
      const size = { width: WINDOW.width * DENSITY, height: WINDOW.height * DENSITY }
      shots.files.set(name, await compose(desk, [{ file: await page.screenshot({ animations: 'allow' }), x: 0, y: 0, ...size }], size.width, size.height, QUALITY))
      shots.stills.push({ state: state.name, light: 'day', view: 'front', file: name, ...size, zoom: 1, look: name, mask: null })
      if (state.onlyDay) shots.notes.push(`${state.name}: only by day. ${state.onlyDay}`)
      return
    }
    if (!state.onlyDay) await setLamp(page, true)
    await enter(page, element, state)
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
          await enter(page, element, state)
          if (await page.evaluate(() => window.room.isLampOn)) throw new Error(`${state.name}: the lamp doesn't stay off in this state.`)
        } else if (state.pointer) {
          // The element lost the pointer when the lamp went out.
          await state.pointer(page)
          await rest(page)
        }
      }
      const ground = state.ground ?? element.ground
      await setGround(page, ground)
      const whole = await rectOf(page)
      if (!whole) throw new Error(`${state.name}: the element isn't there.`)
      // Behind a wall and a floor is nothing, so they fill the picture.
      const isGround = ground === 'none'
      // With a list in `fit`, the papers are only around the element, and they can lie anywhere in the window.
      const isInWindow = element.isWide === true && hasPapers && !Array.isArray(state.fit ?? element.fit)
      const rect = element.isWide ? inWindow(whole, isGround || isInWindow ? 0 : undefined) : whole
      const save = async (view: Still['view'], file: Buffer, width: number, height: number, zoom: number | null, plain?: Buffer) => {
        const base = `${slug(state.name)}-${view}-${light}`
        const [name, look] = [`${base}.webp`, plain ? `${base}-plain.webp` : `${base}.webp`]
        const bits = await takeMask(page, 1)
        // The mask doesn't know a thing that the light goes through, so the picture itself must be plain too.
        if (view === 'near' && thingsIn(bits) < LEAST_THINGS && await isPlain(desk, file)) throw new Error(`${state.name}: the near picture shows only the wall. Give the state another place in "near".`)
        const mask = saveMasks(shots, `${base}.mask`, [bits])
        if (plain) shots.files.set(look, plain)
        const size = { width: width * DENSITY, height: height * DENSITY }
        shots.files.set(name, hasPapers && zoom !== null ? await compose(desk, [{ file, x: 0, y: 0, ...size }], size.width, size.height, QUALITY) : file)
        shots.stills.push({ state: state.name, light, view, file: name, ...size, zoom, look, mask })
      }
      const wanted = frame(rect, WIDTH, HEIGHTS, isGround ? 1 : undefined)
      const front = isInWindow ? stayInWindow(wanted) : wanted
      await save('front', await crop(page, front, DENSITY, hasPapers, QUALITY), front.width, front.height, front.zoom)
      const turn = state.turn === undefined ? element.turn : state.turn
      if (turn !== null) {
        const [around, above] = turn ?? TURN
        const from = async (isPlain: boolean) => {
          await page.evaluate(([around, above, width, height, density, isWide, isLit, isPlain]) => { window.stand.turn(around, above, width, height, density, isWide, isLit, isPlain) }, [around, above, WIDTH, front.height, DENSITY, element.isWide === true, light === 'day', isPlain] as const)
          return take(page, WIDTH, front.height, false, QUALITY)
        }
        await save('side', await from(false), WIDTH, front.height, null, await from(true))
      }
      // A small element is larger than that from the front already.
      if (front.zoom >= NEAR) continue
      const [x, y] = state.near ?? [0.5, 0.5]
      const near = { width: WIDTH, height: NEAR_HEIGHT, zoom: NEAR, left: rect.left + (rect.right - rect.left) * x - WIDTH / NEAR / 2, top: rect.top + (rect.bottom - rect.top) * y - NEAR_HEIGHT / NEAR / 2 }
      const close = isInWindow ? stayInWindow(near) : near
      const share = await page.evaluate((part) => window.stand.fillOf(part), { left: close.left, top: close.top, right: close.left + close.width / close.zoom, bottom: close.top + close.height / close.zoom })
      if (share < LEAST_NEAR) throw new Error(`${state.name}: the element fills only ${(share * 100).toFixed(0)}% of the near picture. Give the state another place in "near".`)
      await save('near', await crop(page, close, DENSITY, hasPapers, QUALITY), WIDTH, NEAR_HEIGHT, NEAR)
    }
  } finally {
    await page.context().close()
  }
}

/** The room doesn't know about the motions of the page, for example a line of a card that closes. With the held clock, each one is paused. It runs in the page. */
const isAnythingMoving = () => window.room.isMoving || !window.room.isSettled || document.getAnimations().some(({ playState, effect }) => (playState === 'running' || playState === 'paused') && Number.isFinite(Number(effect?.getComputedTiming().endTime)))

/** Plays a motion with the held clock. @param onFrames runs after each step, with the number of the frames since the start */
export async function play(page: Page, motion: Motion, onFrames: (count: number) => Promise<void>, every: number): Promise<number> {
  let count = 0
  let lastStep = Date.now()
  const step = async (frames: number) => {
    for (let left = frames; left > 0; left--) {
      lastStep = Date.now()
      await page.evaluate(() => window.stepClock())
      count++
      if (count % every === 0) await onFrames(count)
    }
  }
  await page.evaluate(() => { window.holdClock(true) })
  await onFrames(0)
  // The clock stands still here, so a drive that waits for the rest of the room would wait for all time.
  const played = motion.play(page, step)
  const isOver = await Promise.race([played.then(() => true), (async () => {
    while (Date.now() - lastStep < LONGEST_WAIT_MS) await new Promise((resolve) => setTimeout(resolve, 500).unref())
    return false
  })()])
  if (!isOver) {
    // It still waits, and it fails when the page closes.
    played.catch(() => undefined)
    throw new Error(`${motion.name}: the action waits, but the clock stands still. Use step, and not rest.`)
  }
  if (motion.frames !== undefined) await step(Math.max(0, motion.frames - count))
  else {
    // An element that waits for an answer, such as the door to a friend, comes some frames after the action.
    let wasThere = false
    for (let still = 0; still < STILL_FRAMES || !wasThere; ) {
      if (count > LONGEST_FRAMES) throw new Error(wasThere ? `${motion.name}: the motion doesn't end after ${String(count)} frames.` : `${motion.name}: the element isn't there.`)
      await step(1)
      still = (await page.evaluate(isAnythingMoving)) ? 0 : still + 1
      wasThere ||= await page.evaluate(() => window.stand.rect !== null)
    }
  }
  return count
}

export async function startMotion(browser: Browser, server: string, element: WorldElement, motion: Motion, light: 'day' | 'night'): Promise<Page> {
  const page = await openStand(browser, server, { url: motion.url ?? element.url, isPage: element.isPage, prepare: motion.prepare })
  if (element.isPage) {
    await motion.before?.(page)
    return page
  }
  await setLamp(page, light === 'day')
  await motion.before?.(page)
  await restAll(page)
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
  const viewOf = () => first.evaluate(() => window.stand.viewOfReader)
  try {
    bounds = await first.evaluate(() => window.stand.bounds)
    const view = await viewOf()
    length = await play(first, motion, async () => {
      const rect = await rectOf(first)
      if (!rect) return
      Object.assign(all, { left: Math.min(all.left, rect.left), top: Math.min(all.top, rect.top), right: Math.max(all.right, rect.right), bottom: Math.max(all.bottom, rect.bottom) })
    }, FRAMES_IN_PICTURE)
    await checkEnd(first, motion)
    if (light === 'day' && view !== (await viewOf())) shots.notes.push(`${motion.name}: the view of the reader moves too. ${motion.keepsView ? 'The picture keeps the view from the start.' : 'The picture goes with it.'}`)
    bounds ??= await first.evaluate(() => window.stand.bounds)
  } finally {
    await first.context().close()
  }
  if (all.left === Infinity) throw new Error(`${motion.name}: the element isn't there.`)
  const hasPapers = (motion.papers ?? element.papers).length > 0
  const isInWindow = (element.isWide === true && hasPapers) || motion.leavesWindow === true
  const seen = inWindow(all, isInWindow ? 0 : undefined)
  const wanted = frame(seen.right > seen.left && seen.bottom > seen.top ? seen : all, MOTION.width, MOTION.heights)
  const view = isInWindow ? stayInWindow(wanted) : wanted
  const pictures: Buffer[] = []
  const masks: Bits[] = []
  const page = await startMotion(browser, server, element, motion, light)
  try {
    if (bounds) await page.evaluate(([ground, bounds]) => { window.stand.setGround(ground, bounds) }, [motion.ground ?? element.ground, bounds] as const)
    // Each frame has only its changes, and the noise of a compression would be a change too.
    // The stand changes the styles of the papers for each picture, and this starts motions of the page. So the first run says when the motion ends.
    await play(page, { ...motion, frames: length }, async () => {
      pictures.push(await crop(page, view, MOTION.density, hasPapers, null))
      masks.push(await takeMask(page, MOTION.mask))
    }, FRAMES_IN_PICTURE)
  } finally {
    await page.context().close()
  }
  await save(desk, motion, light, pictures, { width: view.width * MOTION.density, height: view.height * MOTION.density }, length, shots, masks)
}

/** The pixels of the shutter itself, and not the ones of the room behind it: they are the same on a white and on a black page. */
async function maskOfPage(page: Page, desk: Page, own: string): Promise<Bits> {
  const [width, height] = [MOTION.width * MOTION.mask, Math.round((MOTION.width * MOTION.mask * WINDOW.height) / WINDOW.width)]
  const grounds: Uint8Array[] = []
  for (const color of ['white', 'black']) {
    const style = await page.addStyleTag({ content: `html,body{background:${color}!important}body>:not(${own}){opacity:0!important;transition:none!important}` })
    const url = urlOf(await page.screenshot({ animations: 'allow' }))
    await style.evaluate((node) => { (node as Element).remove() })
    const data = await desk.evaluate(async ({ url, width, height }) => {
      const image = new Image()
      image.src = url
      await image.decode()
      const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')
      if (!context) throw new Error('No canvas')
      // `maskOf` reads the lowest row first.
      context.setTransform(1, 0, 0, -1, 0, height)
      context.drawImage(image, 0, 0, width, height)
      return Array.from(context.getImageData(0, 0, width, height).data)
    }, { url, width, height })
    grounds.push(Uint8Array.from(data))
  }
  const { bits, others } = maskOf(grounds, [], width, height)
  return { width, height, planes: Buffer.concat([bits, others]).toString('base64') }
}

/** A page that isn't a part of the room fills the window. */
async function recordPage(browser: Browser, server: string, desk: Page, element: WorldElement, motion: Motion, shots: Shots) {
  const page = await startMotion(browser, server, element, motion, 'day')
  const pictures: Buffer[] = []
  const masks: Bits[] = []
  let count = 0
  try {
    await page.evaluate(() => { window.holdClock(true) })
    const take = async () => {
      pictures.push(await page.screenshot({ animations: 'allow' }))
      masks.push(await maskOfPage(page, desk, element.papers.join()))
    }
    await take()
    await motion.play(page, async (frames) => {
      for (let left = frames; left > 0; left--) {
        await page.evaluate(() => window.stepClock())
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
  await save(desk, motion, 'day', seen, { width: MOTION.width * MOTION.density, height: Math.round((MOTION.width * MOTION.density * WINDOW.height) / WINDOW.width) }, seen.length * FRAMES_IN_PICTURE, shots, masks.slice(first))
}

/** Joins the pictures of a motion to the sheet of its frames. */
async function save(desk: Page, motion: Motion, light: 'day' | 'night', recorded: readonly Buffer[], size: { width: number; height: number }, length: number, shots: Shots, masks: readonly Bits[] = []) {
  // The product can be busy for longer than the reader sees a change.
  const end = recorded.at(-1)
  const pictures = end ? recorded.slice(0, recorded.findLastIndex((each) => !each.equals(end)) + 2) : []
  if (pictures.length < 2) throw new Error(`${motion.name}: nothing changes in the picture. The action doesn't reach the element.`)
  const { file, frames } = await drawFrames(desk, pictures.map(urlOf), size, PICTURE_MS, PAUSE_MS)
  const name = `${slug(motion.name)}-${light}`
  shots.files.set(`frames-${name}.webp`, file)
  const mask = saveMasks(shots, `frames-${name}.mask`, masks.slice(0, pictures.length))
  shots.motions.push({ motion: motion.name, how: motion.how, light, sheet: `frames-${name}.webp`, frames, ...size, milliseconds: Math.round((Math.min(length, (pictures.length - 1) * FRAMES_IN_PICTURE) * 1000) / 60), mask: mask && { ...mask, every: PICTURE_MS } })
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
