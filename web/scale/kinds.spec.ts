import { expect, type Page } from '@playwright/test'
import type { createCanRoom } from './cans/canRoom.ts'
import { countPrograms, installRecorder, record } from './recorder.ts'
import { findProblems, logDifference, MOST_DIFFERENT, NIGHTLY, open, paintHidden, rest, restTexts, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'

/** The cans of the tests are in the page, see `cans/canRoom.ts`. */
type Cans = ReturnType<typeof createCanRoom>
type Changes = Parameters<Cans['put']>[1]

/** The cans of the tests stand in the room of the books, and the real cans in their own room. */
const KINDS = ['test can', 'film can'] as const
type Kind = (typeof KINDS)[number]

async function openRoom(page: Page, kind: Kind) {
  if (kind === 'test can') return open(page)
  await page.goto('/?room=films&books=2000')
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
}

/** Changes the room of the books for the one of the cans, or back. */
async function enter(page: Page, name: 'cans' | 'books') {
  await page.evaluate(async (name) => {
    const { engine, loadCans } = window.room
    const kept = Reflect.get(window, 'kept') as { first: typeof engine.description; cans: Cans } | undefined
    let rooms = kept
    if (!rooms) {
      if (!loadCans) throw new Error('This build has no cans.')
      const { createCanRoom } = await loadCans()
      rooms = { first: engine.description, cans: createCanRoom(engine.description) }
      Object.assign(window, { kept: rooms })
    }
    await engine.enterRoom(name === 'cans' ? rooms.cans.description : rooms.first)
  }, name)
  await settle(page)
}

async function settle(page: Page) {
  await rest(page)
  await restTexts(page)
  await rest(page)
}

const put = (page: Page, changes: Changes) => page.evaluate((changes) => { (Reflect.get(window, 'kept') as { cans: Cans }).cans.put(window.room.engine, changes) }, changes)
const madePrograms = (page: Page) => page.evaluate(() => (Reflect.get(window, 'programCounter') as { programs: number }).programs)

/** The cans on the first board of the first bay, from the left to the right. */
const rowOf = (page: Page) => page.evaluate(() => {
  const { field, room } = window.room.engine
  const all = field.visible.filter(({ place, mode }) => place.area === 'bookcase' && mode === 'shelf' && place.x < (room.bays[0]?.right ?? 0))
  const board = Math.min(...all.map(({ place }) => place.board))
  return all.filter(({ place }) => place.board === board).sort((a, b) => a.place.x - b.place.x).map(({ place }) => place.book.itemId)
})

/** The middle of a can on the screen, and its state. */
const one = (page: Page, itemId: string) => page.evaluate((itemId) => {
  const { engine } = window.room
  const found = engine.field.visible.find(({ place }) => place.book.itemId === itemId)
  if (!found) throw new Error(`The can ${itemId} isn't in the view.`)
  const { front, position, mode, pose, place } = found
  const { x, y } = engine.project((front.left + front.right) / 2, (front.bottom + front.top) / 2, 0)
  return { x, y, position, mode, height: Math.round(pose.y - engine.field.floorOf(place)) }
}, itemId)

/** The first four cans of the row in the two other positions. */
const mixed = ([a = '', b = '', c = '', d = '']: string[]): Changes => ({
  [a]: { position: 'lying', stack: 's' }, [b]: { position: 'lying', stack: 's' }, [c]: { position: 'lying', stack: 's' }, [d]: { position: 'face-out' },
})

async function openCans(page: Page, kind: Kind): Promise<string[]> {
  await page.addInitScript(countPrograms)
  await openRoom(page, kind)
  await restTexts(page)
  await enter(page, 'cans')
  const ids = await rowOf(page)
  expect(ids.length).toBeGreaterThan(6)
  return ids
}

/** What the scene holds on the graphics card. */
const heldOf = (page: Page) => page.evaluate(() => {
  const { memory, programs } = window.room.engine.renderer.info
  return { geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0 }
})

const stateOf = (page: Page) => page.evaluate(() => {
  const { awayId, progress } = window.room.engine.pulled
  return { awayId, isOut: progress > 0.99 }
})

async function openCan(page: Page, itemId: string) {
  const { x, y } = await one(page, itemId)
  await page.mouse.click(x, y)
  await expect.poll(() => stateOf(page), 'The can never comes to the reader.').toEqual({ awayId: itemId, isOut: true })
}

async function closeCan(page: Page) {
  await page.keyboard.press('Escape')
  await expect.poll(() => stateOf(page), 'The can never goes back.').toEqual({ awayId: null, isOut: false })
}

for (const kind of KINDS) test(`a second kind of items stands, lies, and shows its front, and it touches nothing: ${kind}`, { tag: NIGHTLY }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', ({ message }) => errors.push(message))
  const ids = await openCans(page, kind)
  const [a = '', b = '', c = '', d = '', e = ''] = ids
  await expectSolid(page, 'cans lie down, and one shows its front', () => put(page, mixed(ids)))
  expect(await Promise.all([a, b, c, d, e].map(async (id) => (await one(page, id)).position))).toEqual(['lying', 'lying', 'lying', 'face-out', 'standing'])
  expect(await page.evaluate((id) => window.room.books.find(({ itemId }) => itemId === id)?.hasCover, d), 'The front that the reader sees is empty.').toBe(true)
  const thick = await page.evaluate((ids) => ids.map((id) => window.room.books.find(({ itemId }) => itemId === id)?.thickness ?? 0), [a, b])
  const [first = 0, ...others] = await Promise.all([a, b, c].map(async (id) => (await one(page, id)).height))
  // The test cans lie on two strips of 3 mm.
  expect([first, ...others]).toEqual([kind === 'test can' ? 3 : 0, first + (thick[0] ?? 0), first + (thick[0] ?? 0) + (thick[1] ?? 0)])
  for (const id of [b, d, e]) {
    await expectSolid(page, `the can ${id} comes out and goes back`, async () => {
      await openCan(page, id)
      await rest(page)
      await closeCan(page)
    })
  }
  await expectSolid(page, 'the hand takes a can out of the stack', async () => {
    const { x, y } = await one(page, a)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 60, y - 120, { steps: 6 })
    await rest(page)
    expect((await one(page, a)).mode).toBe('hand')
    await page.keyboard.press('Escape')
    await page.mouse.up()
  })
  await expectSolid(page, 'all cans stand again', () => put(page, Object.fromEntries(ids.map((id) => [id, { position: 'standing' as const }]))))
  expect(errors).toEqual([])
})

for (const kind of KINDS) test(`the pictures of two items stay apart, also for a second kind: ${kind}`, { tag: NIGHTLY }, async ({ page }) => {
  const ids = await openCans(page, kind)
  await put(page, mixed(ids))
  await settle(page)
  const difference = async () => logDifference(await page.evaluate(() => window.room.engine.comparePicture()))
  expect((await difference()).most, 'The picture on the screen is not the room.').toBeLessThanOrEqual(MOST_DIFFERENT)
  expect((await paintHidden(page)).texts).toBeGreaterThan(10)
  expect((await difference()).most, 'A picture of a hidden can changes a visible one.').toBeLessThanOrEqual(MOST_DIFFERENT)
  // A kind can have an own atlas.
  const levels = await page.evaluate(() => {
    const { atlas, materials, renderer } = window.room.engine
    const source = Reflect.get(atlas, 'source') as { constructor: new (canvas: HTMLCanvasElement) => Parameters<typeof materials.keepItemsApart>[0] & { dispose: () => void } }
    const own = new source.constructor(document.createElement('canvas'))
    materials.keepItemsApart(own)
    const gl = renderer.getContext() as WebGL2RenderingContext
    renderer.state.bindTexture(gl.TEXTURE_2D, (renderer.properties.get(own) as { __webglTexture: WebGLTexture }).__webglTexture)
    const last = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL) as number
    renderer.state.unbindTexture()
    own.dispose()
    return last
  })
  expect(levels).toBe(2)
})

for (const kind of KINDS) test(`the shaders of a second kind are ready before its first motion, and it stays in the budgets: ${kind}`, { tag: NIGHTLY }, async ({ page }) => {
  const ids = await openCans(page, kind)
  const [a = '', , , d = '', e = ''] = ids
  await installRecorder(page)
  const budgets = await page.evaluate(() => window.room.engine.description.budgets)
  const programs = await madePrograms(page)
  const motions: { name: string; start: () => Promise<void> }[] = [
    { name: 'the first can out', start: () => openCan(page, e) },
    { name: 'the first can back', start: () => closeCan(page) },
    { name: 'three positions', start: () => put(page, mixed(ids)) },
    { name: 'a can out that shows its front', start: () => openCan(page, d) },
    { name: 'its way back', start: () => closeCan(page) },
    { name: 'the stack stands up', start: () => put(page, { [a]: { position: 'standing' } }) },
  ]
  for (const { name, start } of motions) {
    const { frames } = await record(page, start, rest)
    expect(frames.length, name).toBeGreaterThan(0)
    const most = (key: 'programs' | 'drawCalls' | 'triangles') => Math.max(...frames.map((frame) => frame[key]))
    expect.soft(most('programs'), `The motion "${name}" compiles a shader.`).toBe(0)
    expect.soft(most('drawCalls'), name).toBeLessThanOrEqual(budgets.drawCalls)
    expect.soft(most('triangles'), name).toBeLessThanOrEqual(budgets.triangles)
  }
  expect(await madePrograms(page)).toBe(programs)
  const stats = await page.evaluate(() => window.room.stats)
  expect.soft((await heldOf(page)).programs, 'programs').toBeLessThanOrEqual(budgets.programs)
  for (const key of ['lights', 'textures', 'textBytes'] as const) expect.soft(stats[key], key).toBeLessThanOrEqual(budgets[key])
  await rest(page)
  const frames = await page.evaluate(() => window.room.frames)
  await page.waitForTimeout(1000)
  expect(await page.evaluate(() => window.room.frames), 'Cans at rest draw nothing.').toBe(frames)
})

test('the books come back after a room with another kind, and nothing of it stays', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  await restTexts(page)
  const booksOf = () => page.evaluate(() => window.room.books.map(({ itemId, x, y, z }) => [itemId, ...[x, y, z].map((each) => each.toFixed(1))].join(' ')).sort())
  const books = await booksOf()
  await enter(page, 'cans')
  await put(page, mixed(await rowOf(page)))
  await settle(page)
  await enter(page, 'books')
  const first = await heldOf(page)
  expect(await booksOf()).toEqual(books)
  expect(await findProblems(page)).toEqual([])
  await enter(page, 'cans')
  await enter(page, 'books')
  expect(await heldOf(page), 'Each change leaves something on the graphics card.').toEqual(first)
})
