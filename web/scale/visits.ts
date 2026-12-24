import { expect, type Page } from '@playwright/test'
import type {} from '../src/world/visit/entrance.ts'
import { rest } from './room.ts'

/** The demo waits this long for each answer. No other timer of the page has this time, so a test can hold the answers. */
const ANSWER_MS = 1234

/** Opens the own room of the demo with friends. @param options more of the address, for example `books=2000` */
export async function openHome(page: Page, options = '') {
  await page.goto(`/?friends=1${options && `&${options}`}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

/** Opens the own room. From then on, an answer comes only when the test releases it. */
export async function openWithHeldAnswers(page: Page) {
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
  await openHome(page, `delay=${String(ANSWER_MS)}`)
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

/** Goes to a friend and waits until the door is open. */
export async function visit(page: Page, friend: string, name: string) {
  await goTo(page, friend)
  await expect(heading(page, name)).toBeAttached({ timeout: 30_000 })
  await expect.poll(() => doorAt(page), { timeout: 30_000 }).toBe(1)
  await rest(page)
}

/** Waits until the reader is at home and the door is out of the window. */
export async function isHome(page: Page) {
  await expect(page.locator('.door-card')).toHaveCount(0, { timeout: 30_000 })
  await rest(page)
}

export async function goHome(page: Page) {
  await page.keyboard.press('Escape')
  await isHome(page)
}

/** The note on the shut door with the reason. */
export async function refused(page: Page) {
  const reason = page.getByRole('group', { name: 'Note on the door' }).getByRole('alert')
  await expect(reason).toBeAttached({ timeout: 30_000 })
  // The first door waits for its shaders, and the room is at rest in this time.
  await expect.poll(() => doorAt(page), { timeout: 30_000 }).toBe(0)
  await rest(page)
  return reason.innerText()
}
