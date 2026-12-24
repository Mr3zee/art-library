import { expect, type Page } from '@playwright/test'
import { expectFaster } from './measure.ts'
import { MOTIONS } from './motions.ts'
import { installLoadRecorder, type LoadRecording } from './loadRecorder.ts'
import { countCommits, countPrograms, installRecorder, percentile, record, slowGraphics, type FrameRecord } from './recorder.ts'
import { ALONE, BOOKS, NIGHTLY, open, press, rest, test } from './room.ts'
import { goHome, goTo, openHome, refused, visit } from './visits.ts'

/**
 * The most that one frame of any motion costs, with 2,000 books in a window of 1150x650 with one pixel for one. The numbers don't depend on the
 * speed of the computer. A bound for a number that grows with the room is about 10 percent above the value of today. The others are exact.
 *
 * To raise a bound on purpose, see "Performance budgets" in `docs/architecture.md`.
 */
const FRAME_BUDGETS = {
  drawCalls: 195,
  triangles: 760_000,
  /** Pictures of the shadows. Each one draws the things of the room again. */
  shadows: 2,
  /** Bytes that go to the graphics card in one frame. */
  bufferBytes: 750_000,
  /** A late frame can have the picture of the open page and a group of spine texts together. */
  textureBytes: 4_200_000,
  /** Shaders that compile. One of them can stop a motion for 200 ms, so `Engine.compile` needs all of them before the first frame. */
  programs: 0,
}
type Budget = keyof typeof FRAME_BUDGETS & keyof FrameRecord
const KEYS = Object.keys(FRAME_BUDGETS) as Budget[]

const ROOM_BUDGETS = {
  /** Each light costs time in each pixel, also a light without shadows. */
  lights: 4,
  textures: 40,
  /** The pictures of the texts on the spines. */
  textBytes: 70_000_000,
}
/** The commits of React in one motion. 12 turns of the wheel have 24. A motion never needs one for each frame. */
const MAX_COMMITS = 30

/** What the page does between an input and the first frame after it. */
const INPUT_BUDGETS = { commits: 5, layoutReads: 230 }
/** The shaders of the whole visit. Firefox needs up to 250 ms for each of them on the first one. */
const MAX_PROGRAMS = 40

const RAISE = 'Make it cheaper, or raise the budget on purpose: see "Performance budgets" in docs/architecture.md.'

test('no motion goes over the budgets of a frame', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countCommits)
  await page.addInitScript(countPrograms)
  await open(page, BOOKS, 'full')
  const programs = await page.evaluate(() => (Reflect.get(window, 'programCounter') as { programs: number }).programs)
  expect.soft(programs, `The room needs more shaders than its budget. ${RAISE}`).toBeLessThanOrEqual(MAX_PROGRAMS)
  await installRecorder(page)
  const stats = await page.evaluate(() => window.room.stats)
  for (const key of ['lights', 'textures', 'textBytes'] as const) expect.soft(stats[key], `The room at rest goes over its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(ROOM_BUDGETS[key])
  for (const motion of MOTIONS) {
    await motion.prepare?.(page)
    const { frames, beforeAnswer } = await record(page, () => motion.start(page), rest)
    for (const key of ['commits', 'layoutReads'] as const) expect.soft(beforeAnswer?.[key] ?? 0, `The first frame of the motion "${motion.name}" waits for more than its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(INPUT_BUDGETS[key])
    expect(frames.length, `The motion "${motion.name}" drew no frames.`).toBeGreaterThan(0)
    for (const key of KEYS) expect.soft(Math.max(...frames.map((frame) => frame[key])), `A frame of the motion "${motion.name}" goes over its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(FRAME_BUDGETS[key])
    const commits = frames.reduce((sum, frame) => sum + frame.commits, 0)
    expect.soft(commits, `The motion "${motion.name}" goes over its budget of React commits. ${RAISE}`).toBeLessThanOrEqual(MAX_COMMITS)
  }
})

test('no frame of a visit goes over the budgets', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countCommits)
  await openHome(page, 'books=2000')
  await installRecorder(page)
  const motions: { name: string; start: () => Promise<void> }[] = [
    { name: 'to a friend with 2,105 books', start: () => visit(page, 'bea', 'Bea') },
    { name: 'the lever of the friend', start: () => press(page, 'lever') },
    { name: 'home', start: () => goHome(page) },
    { name: 'a door that stays shut', start: async () => { await goTo(page, 'lee'); await refused(page) } },
    { name: 'home from the shut door', start: () => goHome(page) },
  ]
  for (const { name, start } of motions) {
    const { frames } = await record(page, start, rest)
    const { drawCalls, triangles, shadows, bufferBytes, textureBytes, programs } = Object.fromEntries(KEYS.map((key) => [key, Math.max(...frames.map((frame) => frame[key]))])) as Record<Budget, number>
    const stats = await page.evaluate(() => window.room.stats)
    if (process.env['BUDGET_LOG']) console.log(name, { frames: frames.length, commits: frames.reduce((sum, { commits }) => sum + commits, 0), drawCalls, triangles, shadows, bufferBytes, textureBytes, programs, firstPrograms: frames[0]?.programs, lights: stats.lights, textures: stats.textures, textBytes: stats.textBytes })
    // The first door compiles its shaders while the room is at rest. No frame of a motion compiles one.
    const moving = frames.filter(({ interval }) => interval !== null)
    for (const key of KEYS) expect.soft(Math.max(...(key === 'programs' ? moving : frames).map((frame) => frame[key])), `A frame of the motion "${name}" goes over its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(FRAME_BUDGETS[key])
    for (const key of ['lights', 'textures', 'textBytes'] as const) expect.soft(stats[key], `The room after the motion "${name}" goes over its budget "${key}". ${RAISE}`).toBeLessThanOrEqual(ROOM_BUDGETS[key])
  }
})

/** The motions that a reader sees most often. The other ones cost less, or they are the same frames again. */
const TIMED = ['lever', 'scroll', 'tidy up', 'book out', 'book back', 'drag a book', 'into the crate', 'floor closes', 'books fall', 'lamp off', 'desk away']

/** The times of the frames of `TIMED`. The motions between them run too, because they depend on each other. */
async function measureMotions(page: Page) {
  await installRecorder(page)
  const intervals: number[] = []
  let firstRatio: number | null = null
  let worstDelay = { milliseconds: 0, motion: '' }
  for (const motion of MOTIONS) {
    await motion.prepare?.(page)
    const { frames, inputDelay } = await record(page, () => motion.start(page), rest)
    firstRatio ??= frames[0]?.ratio ?? null
    if (!TIMED.includes(motion.name)) continue
    intervals.push(...frames.flatMap(({ interval }) => interval ?? []))
    if (inputDelay !== null && inputDelay > worstDelay.milliseconds) worstDelay = { milliseconds: inputDelay, motion: motion.name }
  }
  return { p95: percentile(intervals, 0.95), p99: percentile(intervals, 0.99), firstRatio, worstDelay }
}

test.describe('on the stand-in for an average computer', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium can slow down its scripts and draw with a known card.')

  test('a graphics card that is 10 times slower draws the motions in time', { tag: [NIGHTLY, ALONE] }, async ({ page, context }) => {
    await slowGraphics(context, 10)
    await open(page, BOOKS, 'full')
    const { p95, firstRatio } = await measureMotions(page)
    // Later, slow frames also give a lower level. But then the reader has seen them.
    expect(firstRatio, 'The first motion after the shutter has the best quality on a slow card. See `QualityControl.start` in `quality.ts`.').toBeLessThan(2)
    expectFaster('a slow frame (95 %) with a slow card', p95, 20)
  })

  test('the shutter shows its progress all the time while slow scripts load the room', { tag: [NIGHTLY, ALONE] }, async ({ page, context }) => {
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.addInitScript(installLoadRecorder, 0)
    await open(page)
    const { block } = await page.evaluate(() => (Reflect.get(window, 'loadRecording') as () => LoadRecording)())
    expectFaster('the longest stop of the page behind the shutter', block, 900)
  })

  test('scripts that are 4 times slower keep the motions smooth', { tag: [NIGHTLY, ALONE] }, async ({ page, context }) => {
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await open(page, BOOKS, 'full')
    const { p95, p99, worstDelay } = await measureMotions(page)
    expectFaster(`the first frame after an input (${worstDelay.motion}) with slow scripts`, worstDelay.milliseconds, 110)
    expectFaster('a slow frame (95 %) with slow scripts', p95, 20)
    expectFaster('a slow frame (99 %) with slow scripts', p99, 60)
  })
})
