import type { Page } from '@playwright/test'
import { labelOf, objectOf, openBook as takeBook, pointOf, press, rest } from '../scale/room.ts'
import type { Area } from '../src/world/books/Actor.ts'
import { goTo } from '../scale/visits.ts'
import { pickTogether, type Pick } from './pick.ts'
import type { Drive, Step } from './types.ts'

export { goTo, labelOf, objectOf, pointOf, press, rest }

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

/** Writes with the pen that is on a paper now. The catalog has no other use of the keyboard: each motion starts as the pointer starts it (P-214). */
export const written = (text: string): Drive => (page) => page.keyboard.type(text)

/** Presses the wall beside an open thing, which goes back then. */
export const pressedBeside: Drive = (page) => page.mouse.click(12, 320)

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

/** The IDs of the items as the room has them now. It fails when the room doesn't have what the entry says. */
export async function idsOf(page: Page, pick: Pick): Promise<string[]> {
  return pickTogether(pick, await page.evaluate(() => window.stand.shownItems)).map(({ id }) => id)
}

/** The middle of the first item of a choice. */
export async function placeOf(page: Page, pick: Pick): Promise<Point> {
  const [id] = await idsOf(page, pick)
  const place = await page.evaluate((id) => {
    const found = window.room.books.find(({ itemId }) => itemId === id)
    return found && { x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
  }, id)
  if (!place) throw new Error('The item isn\'t in the view.')
  return place
}

export const takePointerAway: Drive = (page) => page.mouse.move(12, 320)

/** A right click turns an item to its next position. */
export const turned = (pick: Pick): Drive => async (page) => {
  const { x, y } = await placeOf(page, pick)
  await page.mouse.click(x, y, { button: 'right' })
}

/** Turns an item some times, and takes the pointer away. */
export const turnedTimes = (pick: Pick, times: number): Drive => inTurn(...Array.from({ length: times }, () => turned(pick)), takePointerAway)

/** Presses the first item in the crate, and its strip of paper comes. */
export const pressedInCrate: Drive = async (page) => {
  const name = await page.locator('[data-object^="crate-book "]').first().getAttribute('data-object')
  await press(page, name ?? '')
}

/** Turns the wheel over a piece of furniture. */
export const wheeled = (area: Area, pixels: number): Drive => async (page) => {
  const { left, right, top, bottom } = await page.evaluate((area) => window.room.openings[area], area)
  await page.mouse.move((left + right) / 2, (top + bottom) / 2)
  await page.mouse.wheel(0, pixels)
}

/** Turns the wheel over the bookcase until the reader sees an item completely. */
export const broughtIntoView = (title: string): Drive => async (page) => {
  const look = () => page.evaluate((title) => {
    const { books, openings } = window.room
    const book = books.find((each) => each.title === title)
    return book !== undefined && book.top > openings[book.area].top - 4 && book.bottom < openings[book.area].bottom + 4
  }, title)
  for (let turns = 0; turns < 40; turns++) {
    if (await look()) return
    await wheeled('bookcase', 120)(page)
    await rest(page)
  }
  throw new Error(`The reader finds no item "${title}" with the wheel.`)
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

/** Carries an item to the place of another one. */
export const carriedTo = (title: string, other: string): Drive => async (page) => {
  const [from, to] = [await pointOf(page, title), await pointOf(page, other)]
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await rest(page)
  await page.mouse.up()
}

export const openBook = (title: string): Drive => (page) => takeBook(page, title)

/** Presses an item that the reader sees. */
export const pressedItem = (title: string): Drive => async (page) => {
  const { x, y } = await pointOf(page, title)
  await page.mouse.click(x, y)
}

const openFilm = (title: string, page: string): Drive => inTurn(broughtIntoView(title), pressedItem(title), (each) => each.locator(`${page}[data-ready="true"]`).waitFor())

/** Takes a can, also when its board is out of the view. */
export const openCan = (title: string): Drive => openFilm(title, '.film-page')

/** Takes the travel case of a series, also when its board is out of the view. */
export const openCase = (title: string): Drive => openFilm(title, '.series-page')

export const openLabel = (shelf: string): Drive => async (page) => { await press(page, await labelOf(page, shelf)) }

/** Removes a shelf, and its books go to the first shelf of the list. Its label goes to the ring. */
export const removeShelf = (shelf: string): Drive => inTurn(openLabel(shelf), word('Take the shelf away'), chooseShelf)

/** Removes the second shelf with books so many times. The books go to the last shelf, so the next label comes to a place that the reader sees. */
export const removeShelves = (count: number): Drive => inTurn(...Array.from({ length: count }, (): Drive => inTurn(async (page) => {
  const books = await page.locator('.mirror section').evaluateAll((all) => all.map((each) => each.querySelectorAll('[data-item]').length))
  const at = books.findIndex((size, index) => index > 0 && size > 0)
  await press(page, await page.locator('[data-object^="label "]').nth(at).getAttribute('data-object') ?? '')
}, word('Take the shelf away'), (page) => page.locator('.targets').getByRole('button').last().click())))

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

/** Another device puts a thing on the wishlist, and the page asks for the library again. The timers of the page move only with the steps. */
export const fromElsewhere = (thing: string) => async (page: Page, step: Step) => {
  const progress = { isAdded: false }
  const added = page.evaluate((thing) => window.room.addElsewhere(thing), thing).then(() => { progress.isAdded = true })
  for (let waits = 0; waits < 60 && !progress.isAdded; waits++) await step(5)
  await added
  for (let waits = 0; waits < 60 && !(await page.evaluate(() => window.room.isMoving)); waits++) await step(5)
}

/** Carries a label over the counter of the lift, down in front of it, and back to its place. */
export const pastCounter = (name: string | ((page: Page) => Promise<string>)) => async (page: Page, step: Step) => {
  const start = await objectOf(page, typeof name === 'string' ? name : await name(page))
  const [above, low] = await page.evaluate(() => {
    const { engine } = window.room
    const { left, right, top, front } = engine.room.lift.counter
    return [top + 90, top / 2].map((y) => {
      const { x, y: down } = engine.project((left + right) / 2, y, front)
      return { x, y: down }
    })
  })
  if (!above || !low) throw new Error('The room has no counter.')
  await page.mouse.move(start.x, start.y)
  await step(4)
  await page.mouse.down()
  await glide(page, step, start, above)
  // An old label leaves its case first, which takes 2 s.
  await step(150)
  await glide(page, step, above, low, 10)
  await step(40)
  await glide(page, step, low, start)
  await step(10)
  await page.mouse.up()
}

export const overCrate = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const { x, y } = engine.project(engine.room.crate.x, engine.room.floor + 150, 0)
  return { x, y }
})

/** The next change of the library fails, so a slip or a note comes. */
export const failing: Drive = (page) => page.evaluate(() => { window.room.failNextChange() })

/** The new thing stays on the platform of the lift at the top, because its way across the room isn't free. @param place the last press on its card */
export const stopsOnLift = (place: Drive): Drive => async (page) => {
  await page.evaluate(() => { window.room.engine.field.isWayFree = (depth) => depth === 0 })
  await place(page)
  await page.waitForFunction(() => window.room.engine.objects.lift.isUp)
  // A thing that waits counts as a motion, and the picture needs a room at rest.
  await page.evaluate(() => {
    const { motor, field } = window.room.engine
    motor.stop(Reflect.get(field, 'step') as (seconds: number) => boolean)
  })
}

/** The wall has no sign, as before the second room opened. */
export const takeWaySign = async (page: Page) => {
  await page.evaluate(() => { window.room.engine.objects.waySign.setWays(window.room.engine.room, { left: null, right: null }, null) })
}
/** The sign comes down, as it does after the shutter of the room went up. The shutter has its own element. */
export const hangWaySign = async (page: Page) => {
  await page.evaluate(() => {
    const { engine } = window.room
    engine.objects.waySign.setWays(engine.room, engine.ways, Reflect.get(engine, 'viewTop') as () => number)
    engine.objects.waySign.print(Reflect.get(engine, 'density') as number)
  })
}
