import { expect, type Page } from '@playwright/test'
import { countPrograms } from './recorder.ts'
import { BOOKS, findProblems, NIGHTLY, open, openBook, press, rest, restTexts, test } from './room.ts'

/** Counts what the page holds on the graphics card. three.js knows only the things that it made itself. */
function countGraphics() {
  const held = { textures: 0, buffers: 0, programs: 0, framebuffers: 0 }
  Object.assign(window, { held })
  const { prototype } = WebGL2RenderingContext
  for (const [key, name] of Object.entries({ textures: 'Texture', buffers: 'Buffer', programs: 'Program', framebuffers: 'Framebuffer' }) as [keyof typeof held, string][]) {
    const [create, remove] = [`create${name}`, `delete${name}`]
    const [make, drop] = [create, remove].map((method) => Reflect.get(prototype, method) as (this: unknown, ...args: unknown[]) => unknown) as [() => unknown, (each: unknown) => unknown]
    const alive = new WeakSet()
    Reflect.set(prototype, create, function (this: unknown) {
      held[key]++
      const made = make.call(this) as object
      alive.add(made)
      return made
    })
    Reflect.set(prototype, remove, function (this: unknown, each: object | null) {
      if (each && alive.delete(each)) held[key]--
      return drop.call(this, each)
    })
  }
}

const readHeld = (page: Page) =>
  page.evaluate(() => {
    const { memory, programs } = window.room.engine.renderer.info
    return { ...(Reflect.get(window, 'held') as Record<'textures' | 'buffers' | 'programs' | 'framebuffers', number>), geometriesOfScene: memory.geometries, texturesOfScene: memory.textures, programsOfScene: programs?.length ?? 0 }
  })

/** The description of a room that only the tests have: another color and another pattern on the wall. */
async function enter(page: Page, name: 'the test room' | 'the first room') {
  await page.evaluate(async (name) => {
    const { engine } = window.room
    const { description } = engine
    const first = (Reflect.get(window, 'firstRoom') as typeof description | undefined) ?? description
    Object.assign(window, { firstRoom: first })
    const { look } = first
    const other: typeof description = { ...first, id: 'test', look: { ...look, wall: { surface: look.lowerWall.surface, color: '#7a3b2e' } } }
    await engine.enterRoom(name === 'the first room' ? first : other)
  }, name)
  await rest(page)
  await restTexts(page)
  await rest(page)
}

const wallOf = (page: Page) => page.evaluate(() => window.room.engine.materials.wall.color.getHexString())
const booksOf = (page: Page) => page.evaluate(() => window.room.books.map(({ itemId, x, y, z }) => [itemId, ...[x, y, z].map((each) => each.toFixed(1))].join(' ')).sort())
/** The largest difference between the picture on the screen and a complete new one. */
const difference = (page: Page) => page.evaluate(() => {
  const { count, most } = window.room.engine.comparePicture()
  return count === 0 ? 0 : most
})
/**
 * The texts of the hidden boards come at rest, without a frame, and they change the visible spines a little, see `picture.spec.ts`. After a jump of the
 * shelves over 6 rows, the difference is 6 of 255, also without another room.
 */
const MOST_AFTER_JUMP = 8
/** Thin lines of the shadows, see `picture.spec.ts`. */
const THIN_LINES = 24

test('another room comes and leaves nothing behind', { tag: NIGHTLY }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(countGraphics)
  await page.addInitScript(countPrograms)
  await open(page)
  await restTexts(page)
  const [wall, books, start] = [await wallOf(page), await booksOf(page), await readHeld(page)]
  const madePrograms = () => page.evaluate(() => (Reflect.get(window, 'programCounter') as { programs: number }).programs)
  const programs = await madePrograms()

  await enter(page, 'the test room')
  expect(await wallOf(page)).toBe('7a3b2e')
  expect(await booksOf(page), 'The same books stand at the same places.').toEqual(books)
  expect(await findProblems(page)).toEqual([])
  expect(await difference(page), 'The picture on the screen is not the room.').toBe(0)
  const second = await readHeld(page)
  const { stats, budgets } = await page.evaluate(() => ({ stats: window.room.stats, budgets: window.room.engine.description.budgets }))
  for (const key of ['lights', 'textures', 'textBytes'] as const) expect(stats[key], key).toBeLessThanOrEqual(budgets[key])
  expect(await madePrograms(), 'The new room compiles only the shaders that draw the two pictures of its wall.').toBe(programs + 2)
  const frames = await page.evaluate(() => window.room.frames)
  await page.waitForTimeout(1000)
  expect(await page.evaluate(() => window.room.frames), 'A room at rest draws nothing.').toBe(frames)

  await enter(page, 'the first room')
  expect(await wallOf(page)).toBe(wall)
  expect(await difference(page)).toBe(0)
  const back = await readHeld(page)
  await enter(page, 'the test room')
  await enter(page, 'the first room')
  expect(await readHeld(page), 'Each change leaves something on the graphics card.').toEqual(back)
  expect(second).toEqual(back)
  // A change shows the hood of the bell for a frame, and the first load doesn't. So the shapes have one more.
  for (const key of ['textures', 'programs', 'framebuffers', 'texturesOfScene', 'programsOfScene'] as const) expect(back[key], key).toBe(start[key])
  expect(back.geometriesOfScene).toBeLessThanOrEqual(start.geometriesOfScene + 1)
  expect(errors).toEqual([])
})

test('behind an open book is the new room, not the kept picture of the last one', async ({ page }) => {
  await open(page)
  await restTexts(page)
  const title = await page.evaluate(() => {
    const { books } = window.room
    return books.find(({ title, area }) => area === 'bookcase' && books.filter((each) => each.title === title).length === 1)?.title ?? ''
  })
  /** Opens a book, and looks at a place of the wall beside the furniture. */
  const lookBehind = async () => {
    await openBook(page, title)
    await rest(page)
    const seen = await page.evaluate(() => {
      const { engine } = window.room
      const { picture, room, renderer: { domElement: canvas } } = engine
      const wall = engine.project(room.width - 40, room.height * 0.9, 0)
      const scale = canvas.width / canvas.clientWidth
      const [red = 0, green = 0] = picture.read(Math.round(wall.x * scale), canvas.height - Math.round(wall.y * scale), 1, 1)
      return { isRed: red > green * 1.3 }
    })
    const most = await difference(page)
    await page.keyboard.press('Escape')
    await rest(page)
    return { ...seen, most }
  }
  const first = await lookBehind()
  await enter(page, 'the test room')
  const second = await lookBehind()
  await enter(page, 'the first room')
  const third = await lookBehind()
  for (const { most } of [first, second, third]) expect(most, 'The picture on the screen is not the room.').toBeLessThanOrEqual(THIN_LINES)
  expect([first, second, third].map(({ isRed }) => isRed)).toEqual([false, true, false])
})

test('the things of the new room work, and the lamp stays as it was', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  const shelf = () => page.evaluate(() => window.room.engine.travels.bookcase.shelf)
  await page.evaluate(() => { window.room.engine.travels.bookcase.goTo(6) })
  await rest(page)
  await press(page, 'lamp')
  await rest(page)
  await enter(page, 'the test room')
  expect(await page.evaluate(() => window.room.engine.objects.lamp.isLampOn)).toBe(false)
  expect(await difference(page)).toBeLessThanOrEqual(MOST_AFTER_JUMP)
  await press(page, 'lamp')
  await rest(page)
  expect(await page.evaluate(() => window.room.engine.objects.lamp.isLampOn)).toBe(true)
  // The new room starts at its first shelf, and the first room waits where the reader left it.
  expect(await shelf()).toBe(0)
  const title = await page.evaluate(() => {
    const { books } = window.room
    return books.find(({ title, area }) => area === 'bookcase' && books.filter((each) => each.title === title).length === 1)?.title ?? ''
  })
  await openBook(page, title)
  await page.keyboard.press('Escape')
  await rest(page)
  await press(page, 'lever')
  await rest(page)
  expect(await shelf()).toBeGreaterThan(0)
  await enter(page, 'the first room')
  expect(await shelf()).toBe(6)
  expect(await difference(page)).toBeLessThanOrEqual(MOST_AFTER_JUMP)
})

test('the room of the films comes in place of the books and leaves nothing behind', { tag: NIGHTLY }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(countGraphics)
  // Some books are in the crate. They stay in the room of the books.
  await open(page, BOOKS, 'full')
  await restTexts(page)
  const go = async (id: string) => {
    await page.evaluate((id) => window.room.enterRoom(id), id)
    await rest(page)
    await restTexts(page)
    await rest(page)
    expect(await page.evaluate(() => window.room.engine.description.id)).toBe(id)
    expect(await difference(page), `The picture on the screen is not the room "${id}".`).toBe(0)
    const { stats, budgets } = await page.evaluate(() => ({ stats: window.room.stats, budgets: window.room.engine.description.budgets }))
    for (const key of ['lights', 'textures', 'textBytes'] as const) expect(stats[key], `${id}: ${key}`).toBeLessThanOrEqual(budgets[key])
  }
  const crated = () => page.evaluate(() => window.room.books.filter(({ mode }) => mode === 'crate').length)
  const [wall, books, count, problems] = [await wallOf(page), await booksOf(page), await crated(), await findProblems(page)]
  expect(count).toBeGreaterThan(0)
  await go('films')
  expect(await wallOf(page)).not.toBe(wall)
  expect(await booksOf(page), 'The books stay in their own room.').toEqual([])
  await press(page, 'lever')
  await rest(page)
  await go('books')
  expect(await booksOf(page), 'The same books stand at the same places.').toEqual(books)
  expect(await wallOf(page)).toBe(wall)
  expect(await crated()).toBe(count)
  expect(await findProblems(page)).toEqual(problems)
  const back = await readHeld(page)
  await go('films')
  await go('books')
  expect(await readHeld(page), 'Each change leaves something on the graphics card.').toEqual(back)
  expect(errors).toEqual([])
})

test('the books stay in the crate when another room comes, and they can fall there', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, BOOKS, 'full')
  const crated = () => page.evaluate(() => window.room.books.filter(({ mode }) => mode === 'crate').length)
  // It counts the books in the crate, because they stand on no board.
  const problems = await findProblems(page)
  const [books, count] = [await booksOf(page), await crated()]
  expect(count).toBeGreaterThan(0)
  await press(page, 'crate-ring')
  await rest(page)
  await expect(enter(page, 'the test room'), 'The floor is open.').rejects.toThrow('The room is in use.')
  await page.keyboard.press('Escape')
  await rest(page)
  await enter(page, 'the test room')
  expect(await booksOf(page)).toEqual(books)
  expect(await findProblems(page)).toEqual(problems)
  await press(page, 'crate-ring')
  await rest(page)
  expect(await crated()).toBe(count)
  await press(page, 'crate-ring')
  // Wait until the books fall and no paper is in front of the room. From then on, only the crate can refuse another room.
  const inFall = await page.evaluate(async () => {
    const { engine } = window.room
    while (engine.papers.all.length > 0 || window.room.crate.angle === 0) await new Promise(requestAnimationFrame)
    return { isShut: window.room.crate.isShut, canLeave: engine.canLeaveRoom }
  })
  expect(inFall).toEqual({ isShut: false, canLeave: false })
  await rest(page)
  expect(await crated()).toBe(0)
  expect(await page.evaluate(() => window.room.engine.canLeaveRoom)).toBe(true)
  expect(await page.evaluate(() => window.room.crate.isShut)).toBe(true)
  expect(await difference(page)).toBe(0)
})
