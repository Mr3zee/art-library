import { expect, type Page } from '@playwright/test'
import type {} from '../src/world/visit/entrance.ts'
import { rest, START_LIMIT } from './room.ts'

/** The demo waits this long for each answer. No other timer of the page has this time, so a test can hold the answers. */
const ANSWER_MS = 1234

/** Opens the own room of the demo with friends. @param options more of the address, for example `books=2000`, or `friends=40` for other friends */
export async function openHome(page: Page, options = '') {
  const friends = new URLSearchParams(options).has('friends') ? '' : 'friends=1&'
  await page.goto(`/?${friends}${options}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

/** Opens the own room. From then on, an answer comes only when the test releases it. @param options more of the address, as in `openHome` */
export async function openWithHeldAnswers(page: Page, options = '') {
  await page.addInitScript((time) => {
    const start = window.setTimeout.bind(window)
    const held: (() => void)[] = []
    let isHolding = false
    const wait = (callback: () => void, milliseconds?: number, ...values: unknown[]) => {
      if (!isHolding || milliseconds !== time) return start(callback, milliseconds === time ? 1 : milliseconds, ...values)
      return -held.push(callback)
    }
    Object.assign(window, {
      setTimeout: wait,
      holdAnswers: () => { isHolding = true },
      releaseAnswer: () => {
        const next = held.splice(0)
        for (const callback of next) callback()
        return next.length
      },
    })
  }, ANSWER_MS)
  await openHome(page, `delay=${String(ANSWER_MS)}${options && `&${options}`}`)
  await page.evaluate(() => { (window as unknown as { holdAnswers: () => void }).holdAnswers() })
}

/** Lets the next answer of the friend arrive. */
export const releaseAnswer = (page: Page) =>
  expect.poll(() => page.evaluate(() => (window as unknown as { releaseAnswer: () => number }).releaseAnswer())).toBeGreaterThan(0)

export const goTo = (page: Page, friend: string) => page.evaluate((name) => { window.visitFriend?.(name) }, friend)
export const heading = (page: Page, name: string) => page.getByRole('heading', { name: `Library of ${name}` })

/** The way of the door, from 0 for a shut door to 1 for the edge in a visit. */
export const doorAt = (page: Page) => page.evaluate(() => {
  const door = window.room.engine.extras.get('door')
  return door && 'progress' in door ? Number(door.progress) : -1
})

/** No part of a visit needs more frames, also when the friend answers after some seconds. */
const MOST_FRAMES = 3000
/** So long, the room can wait for an answer or for its shaders without a frame. */
const NO_FRAME_MS = 30_000

/**
 * Waits for a step of a visit. On a busy computer, the same frames need much more time, so the limit isn't a time: the step fails when the
 * room draws no frame anymore, or too many.
 */
async function arrive(page: Page, name: string, isThere: () => Promise<boolean>) {
  const count = () => page.evaluate(() => window.room.frames)
  const first = await count()
  let [last, since] = [first, Date.now()]
  while (!(await isThere())) {
    const frames = await count()
    if (frames !== last) [last, since] = [frames, Date.now()]
    if (frames - first > MOST_FRAMES || Date.now() - since > NO_FRAME_MS) throw new Error(`The visit doesn't come to this step: ${name}. The room drew ${String(frames - first)} frames, and the door is at ${String(await doorAt(page))}.`)
    await page.waitForTimeout(50)
  }
}

/** Goes to a friend and waits until the door is open. */
export async function visit(page: Page, friend: string, name: string) {
  await goTo(page, friend)
  await arrive(page, `the room of ${name}`, async () => (await heading(page, name).count()) > 0)
  await arrive(page, 'the open door', async () => (await doorAt(page)) === 1)
  await rest(page)
}

/** Waits until the reader is at home and the door is out of the window. */
export async function isHome(page: Page) {
  await arrive(page, 'the own room without the door', async () => (await page.locator('.door-card').count()) === 0)
  await rest(page)
}

export async function goHome(page: Page) {
  await page.keyboard.press('Escape')
  await isHome(page)
}

/** The note on the shut door with the reason. */
export async function refused(page: Page) {
  const reason = page.getByRole('group', { name: 'Note on the door' }).getByRole('alert')
  await arrive(page, 'the reason on the door', async () => (await reason.count()) > 0)
  // The first door waits for its shaders, and the room is at rest in this time.
  await arrive(page, 'the shut door', async () => (await doorAt(page)) === 0)
  await rest(page)
  return reason.innerText()
}
