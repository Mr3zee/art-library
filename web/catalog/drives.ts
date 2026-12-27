import type { Page } from '@playwright/test'
import { item, labelOf, objectOf, openBook as takeBook, pointOf, press, rest } from '../scale/room.ts'
import { goTo } from '../scale/visits.ts'
import { pickTogether, type Pick } from './pick.ts'
import type { Drive, Step } from './types.ts'

export { goTo, item, labelOf, objectOf, pointOf, press, rest }

export interface Point { x: number; y: number }

/** Several actions of the reader, each one after the end of the motions before it. */
export const inTurn = (...drives: Drive[]): Drive => async (page) => {
  for (const drive of drives) {
    await drive(page)
    await rest(page)
  }
}

/** Presses objects of the room one after the other. */
export const pressed = (...names: string[]): Drive => inTurn(...names.map((name): Drive => (page) => press(page, name)))

/** Presses a word or a sign on a paper. */
export const clicked = (selector: string): Drive => (page) => page.locator(selector).first().click()

/** Presses a button by its name. @param within the paper with the button */
export const word = (name: string | RegExp, within = 'body'): Drive => (page) => page.locator(within).getByRole('button', { name, ...(typeof name === 'string' && { exact: true }) }).first().click()

export const filled = (name: string | RegExp, text: string, within = 'body'): Drive => (page) => page.locator(within).getByRole('textbox', { name }).first().fill(text)

export const keyed = (...keys: string[]): Drive => async (page) => {
  for (const key of keys) await page.keyboard.press(key)
}

/** The pointer is over an object. */
export const hovered = (name: string): Drive => async (page) => {
  const { x, y } = await objectOf(page, name)
  await page.mouse.move(x, y, { steps: 2 })
}

/** The pointer is over an item on its board. */
export const hoveredItem = (title: string): Drive => async (page) => {
  const { x, y } = await pointOf(page, title)
  await page.mouse.move(x, y, { steps: 2 })
}

/** The keyboard is at an object. The line of light around it is a part of the room. */
export const focused = (name: string): Drive => (page) => page.locator(`[data-object="${name}"]`).focus()

/** The IDs of the items as the room has them now. It fails when the room doesn't have what the entry says. */
export async function idsOf(page: Page, pick: Pick): Promise<string[]> {
  return pickTogether(pick, await page.evaluate(() => window.stand.shownItems)).map(({ id }) => id)
}

/** The keyboard is at the first item of a choice. */
export const focusedItem = (pick: Pick): Drive => async (page) => {
  const [id = ''] = await idsOf(page, pick)
  await page.locator(`.mirror [data-item="${id}"]`).focus()
}

/** Puts items into the crate with the pointer, one after the other. */
export const giveAway = (...titles: string[]): Drive => inTurn(...titles.map((title): Drive => async (page) => {
  const [from, to] = [await pointOf(page, title), await overCrate(page)]
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await rest(page)
  await page.mouse.up()
}))

export const openBook = (title: string): Drive => (page) => takeBook(page, title)

/** Takes a can. The keyboard takes one that is out of the view, and the pointer all others, so the papers have no focus line. */
export const openCan = (title: string): Drive => async (page) => {
  const isInView = await page.evaluate((title) => window.room.books.some((each) => each.title === title), title)
  if (isInView) {
    const { x, y } = await pointOf(page, title)
    await page.mouse.click(x, y)
  } else await item(page, title).press('Enter')
  await page.locator('.film-page[data-ready="true"]').waitFor()
  await rest(page)
}

/** Takes the travel case of a series with the keyboard, also when its board is out of the view. */
export const openCase = (title: string): Drive => async (page) => {
  await item(page, title).press('Enter')
  await page.locator('.series-page[data-ready="true"]').waitFor()
  await rest(page)
}

export const openLabel = (shelf: string): Drive => async (page) => { await press(page, await labelOf(page, shelf)) }

/** Removes a shelf, and its books go to the first shelf of the list. Its label goes to the ring. */
export const removeShelf = (shelf: string): Drive => inTurn(openLabel(shelf), word('Take the shelf away'), chooseShelf)

/** Removes so many shelves with books, from the second one on. The keyboard does it, because a shelf can be out of the view. */
export const removeShelves = (count: number): Drive => inTurn(...Array.from({ length: count }, (): Drive => async (page) => {
  const books = await page.locator('.mirror section').evaluateAll((all) => all.map((each) => each.querySelectorAll('[data-item]').length))
  const at = books.findIndex((size, index) => index > 0 && size > 0)
  await page.locator('[data-object^="label "]').nth(at).press('Enter')
  await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
  await page.locator('.targets').getByRole('button').first().press('Enter')
}))

export const chooseShelf: Drive = (page) => page.locator('.targets').getByRole('button').first().click()

/** Lets the frames pass until nothing moves. */
export async function settle(page: Page, step: Step) {
  for (let still = 0, count = 0; still < 6 && count < 600; count++) {
    await step(1)
    still = (await page.evaluate(() => window.room.isMoving)) ? 0 : still + 1
  }
}

/** Moves the pointer as a hand does: it starts and stops softly. */
export async function glide(page: Page, step: Step, from: Point, to: Point, frames = 30) {
  for (let at = 2; at <= frames; at += 2) {
    const share = 0.5 - Math.cos((at / frames) * Math.PI) / 2
    await page.mouse.move(from.x + (to.x - from.x) * share, from.y + (to.y - from.y) * share)
    await step(2)
  }
}

/** Takes a thing with the pointer, brings it to another place, and lets it go. */
export async function drag(page: Page, step: Step, from: Point, to: Point, frames = 40) {
  await page.mouse.move(from.x, from.y)
  await step(4)
  await page.mouse.down()
  await glide(page, step, from, to, frames)
  await step(10)
  await page.mouse.up()
}

/** Pulls a thing by a way, holds it a moment, and lets it go. */
export async function pull(page: Page, step: Step, name: string, way: Point, frames = 26) {
  const from = await objectOf(page, name)
  await drag(page, step, from, { x: from.x + way.x, y: from.y + way.y }, frames)
}

export const overCrate = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const { x, y } = engine.project(engine.room.crate.x, engine.room.floor + 150, 0)
  return { x, y }
})

/** The keyboard isn't at an item any more, so the item has no line of light. */
export const leave: Drive = (page) => page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur() })

/** The next change of the library fails, so a slip or a note comes. */
export const failing: Drive = (page) => page.evaluate(() => { window.room.failNextChange() })
