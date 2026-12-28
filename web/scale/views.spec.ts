import { expect, type Page } from '@playwright/test'
import { labelOf, objectOf, open, press, rest, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'

/**
 * The views of the camera: the library, the ring of old labels from near, the desk, and its drawer. A new view of `CameraRig` needs its way into it and
 * out of it here.
 */

/** An administrator has the key on its board, on the rail of the desk. It comes with its own script. */
const waitForKey = (page: Page) => page.waitForFunction(() => window.desk.keeper !== null, null, { timeout: START_LIMIT })

const bell = (page: Page) => page.locator('[data-object="desk-call"]')

async function openRoom(page: Page, room: 'books' | 'films') {
  if (room === 'books') await open(page, 0)
  else {
    await page.goto('/?room=films')
    await page.waitForFunction(() => 'room' in window, null, { timeout: START_LIMIT })
    await page.evaluate(() => document.fonts.ready)
  }
  await rest(page)
}

/** The label of a removed shelf comes to the ring. */
async function hangLabel(page: Page, shelf: string) {
  await page.locator(`[data-object="${await labelOf(page, shelf)}"]`).press('Enter')
  await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
  await page.locator('.targets').getByRole('button').first().press('Enter')
  await expect(page.locator('.label-editor')).toHaveCount(0)
  await rest(page)
}

const goNear = async (page: Page) => {
  await press(page, 'old-labels')
  await expect(page.locator('.old-labels')).toHaveCount(1)
}

/** Looks at each frame from now on. */
const watchViews = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const { desk } = engine.objects
  const seen = { near: 0, wrong: 0, desk: 0, key: 0, loose: 0 }
  const keeper = engine.root.getObjectByName('keeper')
  if (!keeper) throw new Error('The desk has no key.')
  let wasDesk = false
  Object.assign(window, { seenViews: seen })
  const draw = engine.draw.bind(engine)
  engine.draw = () => {
    draw()
    const isDesk = desk.edge !== null
    if (isDesk) seen.desk++
    if (keeper.visible) seen.key++
    // The key, its board, and the rail with the cord, the pulley, and the catch are there with the desk and away with it.
    let hidden = Number(!desk.rail.group.visible)
    desk.rail.group.traverseAncestors((parent) => { hidden += Number(!parent.visible) })
    if (keeper.visible !== isDesk || (hidden === 0) !== isDesk) seen.wrong++
    // The board stays in its catch, and the cord stays at the board.
    const board = window.desk.keeper as { x: number; rail: { hook: number; tooth: number } } | null
    if (!board || board.rail.tooth > 0.01 || Math.abs(board.rail.hook - board.x + 49.9) > 0.01) seen.loose++
    if (!engine.rig.isAtUsualPlace) {
      seen.near++
      // The desk is never in a near view, and it doesn't disappear at the start of one.
      if (isDesk || wasDesk) seen.wrong++
    }
    wasDesk = isDesk
  }
})
const seenViews = (page: Page) => page.evaluate(() => (window as unknown as { seenViews: { near: number; wrong: number; desk: number; key: number; loose: number } }).seenViews)

for (const [room, shelf] of [['books', 'Ideas'], ['films', 'Long evenings']] as const) {
  test(`nothing goes through another thing on the way into and out of each view, ${room}`, async ({ page }) => {
    await openRoom(page, room)
    await waitForKey(page)
    await hangLabel(page, shelf)
    const before = await page.evaluate(() => window.room.engine.rig.view)
    await expectSolid(page, 'to the ring', () => goNear(page))
    await expectSolid(page, 'back from the ring', () => page.keyboard.press('Escape'))
    expect(await page.evaluate(() => window.room.engine.rig.view)).toEqual(before)
    await expectSolid(page, 'to the desk', () => press(page, 'desk-call'))
    await expectSolid(page, 'into the drawer', () => press(page, 'desk-drawer'))
    await expectSolid(page, 'out of the drawer', () => page.keyboard.press('Escape'))
    await expectSolid(page, 'back from the desk', () => page.keyboard.press('Escape'))
    expect(await page.evaluate(() => window.room.engine.rig.view)).toEqual(before)
  })
}

for (const [name, call] of [
  // The bell is above the view, so only the keyboard and a screen reader find it.
  ['near the ring', async (page: Page) => { await bell(page).press('Enter') }],
  ['on the way to the ring', async (page: Page) => { await callOnWay(page, false) }],
  ['on the way back from the ring', async (page: Page) => { await callOnWay(page, true) }],
] as const) {
  test(`the bell ${name}: the near view ends first, and then the desk comes`, async ({ page }) => {
    await open(page, 0)
    await waitForKey(page)
    await hangLabel(page, 'Ideas')
    await watchViews(page)
    await expectSolid(page, name, async () => {
      if (name === 'near the ring') {
        await goNear(page)
        await rest(page)
      }
      await call(page)
      await expect(page.locator('.old-labels')).toHaveCount(0)
      await expect(page.locator('.reader-card:not(.card-behind)')).toBeVisible()
    })
    const { near, wrong, desk, key, loose } = await seenViews(page)
    expect(near).toBeGreaterThan(10)
    expect(desk).toBeGreaterThan(10)
    expect(key).toBe(desk)
    expect(wrong).toBe(0)
    expect(loose).toBe(0)
    // The desk is where it is without the ring.
    const place = await objectOf(page, 'desk-drawer')
    await page.keyboard.press('Escape')
    await rest(page)
    await press(page, 'desk-call')
    await rest(page)
    const usual = await objectOf(page, 'desk-drawer')
    expect(Math.hypot(place.x - usual.x, place.y - usual.y)).toBeLessThan(0.5)
  })
}

/** Presses the bell in the middle of a way of the camera. */
async function callOnWay(page: Page, isBack: boolean) {
  if (isBack) {
    await goNear(page)
    await rest(page)
  }
  await page.evaluate((isBack) => new Promise<void>((resolve) => {
    const { rig } = window.room.engine
    const look = () => {
      if (isBack ? rig.nearShare < 0.6 : rig.nearShare > 0.3) {
        document.querySelector<HTMLElement>('[data-object="desk-call"]')?.click()
        resolve()
      } else requestAnimationFrame(look)
    }
    if (isBack) document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    else document.querySelector<HTMLElement>('[data-object="old-labels"]')?.click()
    requestAnimationFrame(look)
  }), isBack)
}

test('the key on the desk is away while the reader is near the ring, and it is at its place after that', async ({ page }) => {
  await open(page, 0)
  await waitForKey(page)
  await hangLabel(page, 'Ideas')
  const atDesk = async () => {
    await press(page, 'desk-call')
    await rest(page)
    const key = await objectOf(page, 'keeper-key')
    await page.keyboard.press('Escape')
    await rest(page)
    return key
  }
  const before = await atDesk()
  await watchViews(page)
  await expectSolid(page, 'to the ring', () => goNear(page))
  await expectSolid(page, 'back from the ring', () => page.keyboard.press('Escape'))
  const { near, wrong, key } = await seenViews(page)
  expect(near).toBeGreaterThan(20)
  expect(key).toBe(0)
  expect(wrong).toBe(0)
  const after = await atDesk()
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(0.5)
})

// The test counts the frames in which the desk goes down, to see that it goes at all. Their number must not depend on the computer.
test.describe('with the same time for each frame', () => {
  test.use({ clock: 'counted' })
  test('the ring just after the desk: the desk goes down first, and then the camera goes near', async ({ page }) => {
    await open(page, 0)
    await waitForKey(page)
    await hangLabel(page, 'Ideas')
    await press(page, 'desk-call')
    await rest(page)
    await watchViews(page)
    await expectSolid(page, 'from the desk to the ring', async () => {
      await page.keyboard.press('Escape')
      await page.locator('[data-object="old-labels"]').press('Enter')
      await expect(page.locator('.old-labels')).toHaveCount(1)
    })
    const { near, wrong, desk } = await seenViews(page)
    expect(near).toBeGreaterThan(10)
    expect(desk).toBeGreaterThan(5)
    expect(wrong).toBe(0)
    expect(await page.evaluate(() => window.room.engine.rig.nearShare)).toBeCloseTo(1, 2)
  })
})

test('a new size of the window near the ring changes nothing of the way back', async ({ page }) => {
  await open(page, 0)
  await hangLabel(page, 'Ideas')
  const before = await page.evaluate(() => window.room.engine.rig.view)
  const size = page.viewportSize() ?? { width: 0, height: 0 }
  await goNear(page)
  await rest(page)
  const near = await page.evaluate(() => window.room.engine.rig.view)
  const lens = () => page.evaluate(() => window.room.engine.rig.camera.projectionMatrix.elements[9])
  const shift = await lens()
  await page.setViewportSize({ width: size.width - 120, height: size.height })
  await rest(page)
  await page.setViewportSize(size)
  await rest(page)
  expect(await lens()).toBeCloseTo(shift, 3)
  expect((await page.evaluate(() => window.room.engine.rig.view)).x).toBeCloseTo(near.x, 0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.old-labels')).toHaveCount(0)
  await rest(page)
  const after = await page.evaluate(() => window.room.engine.rig.view)
  for (const key of ['x', 'y', 'height'] as const) expect(after[key]).toBeCloseTo(before[key], 0)
})
