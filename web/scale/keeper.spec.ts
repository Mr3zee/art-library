import { expect, type Page, type Route } from '@playwright/test'
import type { DeskProbe } from '../src/world/deskHook.ts'
import { turnLampOff } from './contrast.ts'
import { expectStill, focusFrame, objectOf, open, openWithoutScene, pass, press, rest, START_LIMIT, test } from './room.ts'
import { openHome } from './visits.ts'
import { expectSolid } from './watch.ts'

declare global {
  interface Window {
    desk: DeskProbe
  }
}

/** The measured values of `KeeperSide.probe`. */
interface KeeperProbe {
  stops: readonly number[]
  /** 0: outside of the view, and 1: at its place on the desk. */
  way: number
  x: number
  /** The place of the hook that pulls the board, and how far the tooth of the catch is down. */
  rail: { hook: number; tooth: number }
  metal: { min: [number, number, number]; max: [number, number, number] }
}

/** The script with the objects of the keeper's side: a file of the build, or a module of the dev server. */
const isKeeperScript = (url: string) => /keeperRoom|\/keeper\/KeeperSide/.test(url)
const PASSWORD = 'art-library-demo'
const card = (page: Page) => page.locator('.reader-card:not(.card-behind)')
const line = (page: Page, name: string) => card(page).getByLabel(name, { exact: true })
const keyButton = (page: Page) => page.locator('[data-object="keeper-key"]')
const group = (page: Page) => page.getByRole('region', { name: 'Keeper’s side' })
const keeperOf = (page: Page) => page.evaluate(() => window.desk.keeper) as Promise<KeeperProbe | null>
const walkOf = (page: Page) => page.evaluate(() => window.desk.walk)
/** The room loads the script while it is at rest. */
const waitForKey = (page: Page) => page.waitForFunction(() => window.desk.keeper !== null, null, { timeout: START_LIMIT })

async function callDesk(page: Page) {
  await press(page, 'desk-call')
  await rest(page)
}

async function openDesk(page: Page) {
  await open(page, 0)
  await waitForKey(page)
  await callDesk(page)
}

async function goToKeeper(page: Page) {
  await press(page, 'keeper-key')
  await rest(page)
  await expect(group(page)).toHaveCount(1)
}

const endSession = (page: Page) =>
  page.evaluate(() => {
    window.desk.endSession()
    document.dispatchEvent(new Event('visibilitychange'))
  })

/** Everything that the page has of the keeper's side: elements, words, things in the room, and places for the pointer. */
const tracesOf = (page: Page) =>
  page.evaluate(() => {
    const words = [...document.querySelectorAll<HTMLElement>('body *')].flatMap((element) => [element.getAttribute('aria-label') ?? '', ...[...element.childNodes].flatMap((node) => (node instanceof Text ? [node.data] : []))])
    const meshes: string[] = []
    window.room.engine.root.traverse(({ name }) => { if (name === 'keeper') meshes.push(name) })
    return {
      elements: document.querySelectorAll('[data-object^="keeper"], [data-group^="keeper"]').length,
      words: words.filter((text) => /keeper|copy of the key|key refused|proxy/i.test(text)),
      meshes,
      probe: window.desk.keeper,
      hasPlace: window.room.object('keeper-key') !== null || window.room.object('keeper-board') !== null,
    }
  })
const NOTHING = { elements: 0, words: [], meshes: [], probe: null, hasPlace: false }

/** Records in each frame where the key, the walk, and the cards are. */
const watchDesk = (page: Page) =>
  page.evaluate(() => {
    const samples: { walk: number; keeper: unknown; reader: number; blank: number; words: string }[] = []
    let isOn = true
    const look = () => {
      const { reader, new: blank } = window.desk.parts.cards
      samples.push({ walk: window.desk.walk, keeper: window.desk.keeper, reader: reader.isThere ? reader.top : -Infinity, blank: blank.isThere ? blank.top : -Infinity, words: document.querySelector('.reader-card:not(.card-behind)')?.textContent ?? '' })
      if (isOn) requestAnimationFrame(look)
    }
    look()
    Object.assign(window, { stopDesk: () => { isOn = false; return samples } })
  })
interface Sample { walk: number; keeper: KeeperProbe | null; reader: number; blank: number; words: string }
const stopDesk = (page: Page) => page.evaluate(() => (Reflect.get(window, 'stopDesk') as () => unknown)()) as Promise<Sample[]>

/** The key hangs on its board in each frame, so it is always at the same place of the board. It swings a little. */
const expectOnHook = (samples: readonly Sample[]) => {
  const places = samples.flatMap(({ keeper }) => (keeper ? [{ x: keeper.metal.min[0] - keeper.x, y: keeper.metal.min[1] }] : []))
  expect(places.length).toBeGreaterThan(5)
  for (const [axis, most] of [['x', 4], ['y', 1]] as const) {
    const values = places.map((place) => place[axis])
    expect(Math.max(...values) - Math.min(...values)).toBeLessThan(most)
  }
}

/** A server for one account. The test changes its role, ends its session, or holds the answers to the calls below `/admin` back. */
async function serve(page: Page, role = 'ADMINISTRATOR') {
  const server = { role, hasSession: true, requests: [] as string[], admin: Promise.resolve() }
  const account = () => ({ id: 'a1', userName: 'ann', displayName: 'Ann Lee', role: server.role })
  const library = (wing: string) => ({ wing, shelves: [{ id: 's1', name: 'Shelf', itemIds: [] }], cart: [], items: [], customStatuses: [], editions: [], revision: 1, accountId: 'a1' })
  const answer = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  const refuse = (route: Route, status: number, code: string) => answer(route, status, { code, message: 'No.' })
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace(/^.*\/api\/v1\//, '')
    server.requests.push(path)
    if (path === 'instance') return answer(route, 200, { name: 'Home', registrationMode: 'INVITE', hasAccounts: true })
    if (!server.hasSession) return refuse(route, 401, 'UNAUTHORIZED')
    if (path.startsWith('admin/')) await server.admin
    if (path.startsWith('admin/')) return server.role === 'ADMINISTRATOR' ? refuse(route, 503, 'UNAVAILABLE') : refuse(route, 403, 'FORBIDDEN')
    if (path === 'auth/me') return answer(route, 200, account())
    if (path === 'library') return answer(route, 200, library(url.searchParams.get('wing') ?? 'BOOKS'))
    if (path === 'library/wings') return answer(route, 200, { opened: ['BOOKS'], openable: [] })
    return refuse(route, 404, 'NOT_FOUND')
  })
  await page.goto('/?http=1')
  await page.waitForFunction(() => 'desk' in window)
  await rest(page)
  return server
}
const comeBack = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })

test('the key leads along the desk to the keeper’s side, and back to the card', async ({ page }) => {
  await openDesk(page)
  await expect(keyButton(page)).toHaveAccessibleName('Keeper’s side')
  const before = await page.evaluate(() => window.room.engine.rig.view.x)
  await watchDesk(page)
  await press(page, 'keeper-key')
  await rest(page)
  const there = await stopDesk(page)
  // The card is in the desk before the desk moves. The desk never goes back on its way.
  const moving = there.filter(({ walk }) => walk < 0 && walk > -899)
  expect(moving.length).toBeGreaterThan(5)
  for (const { reader, keeper } of moving) {
    expect(reader).toBeLessThan(0)
    expect(keeper?.way).toBe(1)
    // The catch let the board go before, and the cord goes along with the board.
    if (keeper && keeper.x < 139 && keeper.x > 100) expect(keeper.rail.tooth).toBeGreaterThan(0.95)
    expect((keeper?.rail.hook ?? 0) - (keeper?.x ?? 0)).toBeCloseTo(-49.9, 6)
  }
  expect(there.some(({ walk, keeper }) => walk === 0 && keeper !== null && keeper.rail.tooth > 0)).toBe(true)
  expectOnHook(there)
  there.slice(1).forEach(({ walk }, index) => { expect(walk).toBeLessThanOrEqual((there[index]?.walk ?? 0) + 0.01) })
  expect(await walkOf(page)).toBe(-900)
  // The room behind moves a little, and only a little.
  const aside = before - (await page.evaluate(() => window.room.engine.rig.view.x))
  expect(aside).toBeGreaterThan(60)
  expect(aside).toBeLessThan(200)
  expect(await keeperOf(page)).toMatchObject({ way: 1, x: -654 })
  await expect(card(page)).not.toBeInViewport()
  await expect(page.locator('[data-object="desk-slot"], [data-object="desk-drawer"]')).toHaveCount(0)
  await expectStill(page)
  await watchDesk(page)
  await press(page, 'keeper-key')
  await rest(page)
  expectOnHook(await stopDesk(page))
  expect(await walkOf(page)).toBe(0)
  expect(await page.evaluate(() => window.room.engine.rig.view.x)).toBeCloseTo(before, 3)
  await expect(group(page)).toHaveCount(0)
  await expect(card(page)).toBeInViewport()
  await expectStill(page)
})

test('the key swings under the pointer and comes to rest, and on the walk it shows its flat side', async ({ page }) => {
  await openDesk(page)
  const widthOf = (probe: KeeperProbe | null) => (probe ? probe.metal.max[0] - probe.metal.min[0] : 0)
  const still = await keeperOf(page)
  await watchDesk(page)
  const { x, y } = await objectOf(page, 'keeper-key')
  await page.mouse.move(x, y, { steps: 2 })
  await rest(page)
  const sides = (await stopDesk(page)).flatMap(({ keeper }) => (keeper ? [keeper.metal.max[0]] : []))
  expect(Math.max(...sides) - Math.min(...sides)).toBeGreaterThan(1)
  expect((await keeperOf(page))?.metal).toEqual(still?.metal)
  await expectStill(page)
  await watchDesk(page)
  await press(page, 'keeper-key')
  await rest(page)
  // The bow is 20 mm wide, and the bit makes the key wider on one side. A thin edge has 5 mm.
  for (const { keeper } of await stopDesk(page)) expect(widthOf(keeper)).toBeGreaterThan(15)
})

test('an open drawer closes before the desk moves', async ({ page }) => {
  await openDesk(page)
  const frontOf = () => page.evaluate(() => window.desk.parts.drawer.max[2])
  const shut = await frontOf()
  await press(page, 'desk-drawer')
  await rest(page)
  expect(await frontOf()).toBeGreaterThan(shut + 20)
  // The front of the drawer in the first frame of the walk.
  const first = page.evaluate(() => new Promise<number>((resolve) => {
    const look = () => { if (window.desk.walk < 0) resolve(window.desk.parts.drawer.max[2]); else requestAnimationFrame(look) }
    look()
  }))
  await press(page, 'keeper-key')
  expect(await first).toBeCloseTo(shut, 3)
  await rest(page)
  expect(await walkOf(page)).toBe(-900)
})

test('the keyboard goes to the keeper’s side, Escape goes back step by step, and a held key counts one time', async ({ page }) => {
  await openDesk(page)
  await keyButton(page).focus()
  await page.keyboard.down('Enter')
  for (let count = 0; count < 6; count++) await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await rest(page)
  expect(await walkOf(page)).toBe(-900)
  // The key is in the group now, before the ledger, and it keeps the focus.
  await expect(group(page).getByRole('button')).toHaveText(['Back to your card', 'Open the ledger with all readers'])
  await expect(keyButton(page)).toBeFocused()
  await expect(keyButton(page)).toHaveAccessibleName('Back to your card')
  await page.keyboard.press('Escape')
  await rest(page)
  expect(await walkOf(page)).toBe(0)
  await expect(keyButton(page)).toBeFocused()
  await expect(card(page)).toBeInViewport()
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(keyButton(page)).toHaveCount(0)
  await expect(page.locator('[data-object="desk-call"]')).toBeFocused()
})

test('a press into the room goes back to the card, and the bell sends the desk away', async ({ page }) => {
  await openDesk(page)
  await goToKeeper(page)
  await page.mouse.click(300, 200)
  await rest(page)
  expect(await walkOf(page)).toBe(0)
  await expect(card(page)).toBeInViewport()
  await goToKeeper(page)
  await press(page, 'desk-call')
  await rest(page)
  expect(await page.evaluate(() => window.desk.edgeLine)).toBe(null)
  expect(await walkOf(page)).toBe(0)
  await callDesk(page)
  await expect(card(page)).toBeInViewport()
  expect(await keeperOf(page)).toMatchObject({ way: 1, x: 139 })
})

for (const [width, height, count] of [[1150, 650, 1], [820, 600, 2], [390, 844, 3], [3440, 1440, 1]] as const) {
  test(`the arrow keys and the hand go from stop to stop, ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openDesk(page)
    await keyButton(page).focus()
    await page.keyboard.press('Enter')
    await rest(page)
    const stops = (await keeperOf(page))?.stops ?? []
    expect(stops).toHaveLength(count)
    const key = await objectOf(page, 'keeper-key')
    expect(key.left).toBeGreaterThanOrEqual(0)
    expect(key.right).toBeLessThanOrEqual(width)
    // The board goes on beyond both edges of the window, at each stop.
    const ends = () => page.evaluate(() => {
      const { desk } = window.room.engine.objects
      const { x, y, z } = desk.group.position
      return [desk.project(x - 1800, y, z - 200).x, desk.project(x + 1500, y, z - 200).x]
    })
    for (const [index, stop] of stops.entries()) {
      if (index > 0) await page.keyboard.press('ArrowLeft')
      await rest(page)
      expect(await walkOf(page)).toBeCloseTo(stop, 3)
      const [left = 0, right = 0] = await ends()
      expect(left).toBeLessThan(0)
      expect(right).toBeGreaterThan(width)
      await expectStill(page)
    }
    await page.keyboard.press('ArrowLeft')
    await rest(page)
    expect(await walkOf(page)).toBeCloseTo(stops.at(-1) ?? 0, 3)
    for (const stop of [...stops].reverse().slice(1)) {
      await page.keyboard.press('ArrowRight')
      await rest(page)
      expect(await walkOf(page)).toBeCloseTo(stop, 3)
    }
    // The hand pulls the board to the right, and the board stops at the nearest stop. It never goes back to the card.
    const y = height - 40
    const pull = async (from: number, to: number) => {
      await page.mouse.move(from, y)
      await page.mouse.down()
      await page.mouse.move(to, y, { steps: 8 })
      await page.mouse.up()
      await rest(page)
    }
    for (let count = 1; count < stops.length || count === 1; count++) await pull(width * 0.1, width * 0.9)
    expect(await walkOf(page)).toBeCloseTo(stops.at(-1) ?? 0, 3)
    for (let count = 1; count < stops.length + 1; count++) await pull(width * 0.9, width * 0.1)
    expect(await walkOf(page)).toBeCloseTo(stops[0] ?? 0, 3)
    // A click on the board does nothing.
    await page.mouse.click(width / 2, y)
    await rest(page)
    await expect(group(page)).toHaveCount(1)
  })
}

test('a new size of the window keeps the reader at the keeper’s side', async ({ page }) => {
  await openDesk(page)
  await goToKeeper(page)
  await page.setViewportSize({ width: 820, height: 600 })
  await rest(page)
  const { stops = [] } = (await keeperOf(page)) ?? {}
  expect(stops).toHaveLength(2)
  expect(stops.some((stop) => Math.abs(stop - -900) < 80)).toBe(true)
  expect(stops).toContain(await walkOf(page))
  await page.setViewportSize({ width: 1150, height: 650 })
  await rest(page)
  expect(await walkOf(page)).toBe(-900)
})

for (const lamp of ['on', 'off']) test(`nothing goes through another thing on the walk along the desk, with the lamp ${lamp}`, async ({ page }) => {
  await openHome(page, 'each=0')
  await waitForKey(page)
  if (lamp === 'off') await turnLampOff(page)
  expect(await page.evaluate(() => window.room.letters.standing.length)).toBeGreaterThan(0)
  await expectSolid(page, 'the desk comes with the key', () => press(page, 'desk-call'))
  await expectSolid(page, 'the walk with the card out', () => press(page, 'keeper-key'))
  await expectSolid(page, 'the walk back', () => press(page, 'keeper-key'))
  await press(page, 'desk-drawer')
  await rest(page)
  await expectSolid(page, 'the walk with an open drawer', () => press(page, 'keeper-key'))
  await expectSolid(page, 'the reader turns around on the way', async () => {
    await press(page, 'keeper-key')
    await page.waitForFunction(() => window.desk.walk > -700)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.desk.walk < -720)
    await page.keyboard.press('Escape')
  })
  await press(page, 'keeper-key')
  await rest(page)
  await expectSolid(page, 'the end of the session', () => endSession(page))
  await line(page, 'Password').fill(PASSWORD)
  await expectSolid(page, 'the next session', async () => {
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => !window.desk.isAway)
  })
})

test('the key comes on the desk before the card, and it goes out of the view before the next card', async ({ page }) => {
  const server = await serve(page, 'MEMBER')
  await callDesk(page)
  expect(await tracesOf(page)).toMatchObject({ meshes: [], probe: null })
  // The role comes while the card is up. The key waits for the next card, so it never appears.
  server.role = 'ADMINISTRATOR'
  await comeBack(page)
  await page.waitForFunction(() => window.desk.keeper !== null)
  await rest(page)
  expect(await keeperOf(page)).toMatchObject({ way: 0 })
  expect(await page.evaluate(() => window.desk.parts.cards.reader.isThere)).toBe(true)
  await watchDesk(page)
  await press(page, 'desk-drawer')
  await rest(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await keyButton(page).focus()
  await press(page, 'desk-call')
  await rest(page)
  await callDesk(page)
  expect(await keeperOf(page)).toMatchObject({ way: 1, x: 139 })
  server.role = 'MEMBER'
  await comeBack(page)
  await expect(keyButton(page)).toHaveCount(0)
  await page.waitForFunction(() => window.desk.keeper === null)
  await rest(page)
  const samples = await stopDesk(page)
  const onWay = samples.filter(({ keeper }) => keeper && keeper.way > 0 && keeper.way < 1)
  expect(onWay.length).toBeGreaterThan(5)
  for (const { reader, blank } of onWay) expect(Math.max(reader, blank)).toBeLessThan(0)
  await expect(card(page)).toBeInViewport()
  expect(await tracesOf(page)).toMatchObject({ elements: 0, meshes: [], probe: null, hasPlace: false })
  // The weight pulled the empty hook back to its wheel, as on each desk.
  expect(await page.evaluate(() => window.room.engine.objects.desk.rail.probe())).toEqual({ hook: -703.9, tooth: 0 })
})

for (const { name, change, isForbidden } of [
  { name: 'the answer 403 to a call of the administration', change: { role: 'MEMBER' }, isForbidden: true },
  { name: 'a changed role', change: { role: 'MEMBER' }, isForbidden: false },
  { name: 'the end of the session', change: { hasSession: false }, isForbidden: false },
]) {
  test(`${name} at the keeper’s side leads back to the card without the key`, async ({ page }) => {
    const server = await serve(page)
    await waitForKey(page)
    await callDesk(page)
    let release = () => {}
    if (isForbidden) server.admin = new Promise((resolve) => { release = resolve })
    server.requests.length = 0
    await goToKeeper(page)
    // The room asks the administration at the keeper's side.
    expect(server.requests.filter((path) => path.startsWith('admin/'))).not.toEqual([])
    await watchDesk(page)
    Object.assign(server, change)
    // Without `comeBack`, only the answer 403 can tell the page that the role is gone.
    if (isForbidden) release()
    else await comeBack(page)
    await page.waitForFunction(() => window.desk.keeper === null)
    await rest(page)
    const samples = await stopDesk(page)
    // A card is up only when the desk is back and the key is gone.
    const withCard = samples.filter(({ reader, blank }) => Math.max(reader, blank) > 0)
    expect(withCard.length).toBeGreaterThan(0)
    for (const { walk, keeper } of withCard) {
      expect(walk).toBe(0)
      expect(keeper?.way ?? 0).toBe(0)
    }
    expect(await tracesOf(page)).toEqual(NOTHING)
    await expect(card(page)).toBeInViewport()
    await expectStill(page)
    // The role comes again, and the reader stays at the card.
    if (!server.hasSession) return
    server.role = 'ADMINISTRATOR'
    await comeBack(page)
    await rest(page)
    expect(await walkOf(page)).toBe(0)
    await expect(group(page)).toHaveCount(0)
  })
}

test('after a sign-out, the next reader of this computer finds nothing of the keeper’s side', async ({ page }) => {
  const admin: string[] = []
  page.on('request', (request) => { if (request.url().includes('/admin')) admin.push(request.url()) })
  await openDesk(page)
  await watchDesk(page)
  const { left, top } = await page.evaluate(() => window.desk.cardOnWindow)
  await page.mouse.move(left + 6, top + 90)
  await page.mouse.down()
  await page.mouse.move(left + 6, top, { steps: 6 })
  await page.mouse.up()
  await page.waitForFunction(() => window.desk.isAway && window.desk.keeper === null)
  await rest(page)
  for (const { keeper, reader, blank, words } of await stopDesk(page)) {
    // The blank card has no name on it.
    if (keeper && keeper.way > 0 && Math.max(reader, blank) > 0) expect(words).toContain('Demo Reader')
  }
  expect(await tracesOf(page)).toEqual(NOTHING)
  await page.locator('.card-behind .card-tab').click()
  await rest(page)
  await line(page, 'User name').fill('ann')
  await line(page, 'Your name').fill('Ann Other')
  await line(page, 'Password').fill('a long new password')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.desk.isAway)
  await rest(page)
  await callDesk(page)
  await expect(card(page)).toContainText('Ann Other')
  await pass(page, 1500)
  expect(await tracesOf(page)).toEqual(NOTHING)
  expect(admin).toEqual([])
})

test('a reader without the role loads no script of the keeper’s side and asks for nothing of it', async ({ page }) => {
  const scripts: string[] = []
  page.on('request', (request) => { if (isKeeperScript(request.url())) scripts.push(request.url()) })
  const server = await serve(page, 'MEMBER')
  await callDesk(page)
  await pass(page, 3000)
  await rest(page)
  expect(await tracesOf(page)).toEqual(NOTHING)
  expect(scripts).toEqual([])
  expect(server.requests.filter((path) => path.startsWith('admin'))).toEqual([])
  await expectStill(page)
})

test('without WebGL, the keeper’s side is a group in the lists, only for an administrator', async ({ page }) => {
  await openWithoutScene(page)
  await page.locator('[data-object="desk-call"]').press('Enter')
  await expect(keyButton(page)).toHaveAccessibleName('Keeper’s side')
  await keyButton(page).press('Enter')
  await expect(group(page).getByRole('button', { name: 'Back to your card' })).toBeFocused()
  await expect(card(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(group(page)).toHaveCount(0)
  await expect(card(page)).toBeVisible()
  await expect(keyButton(page)).toBeFocused()
})

test('with less motion, the walk is a fade at the same place', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openDesk(page)
  await page.evaluate(() => {
    const canvas = window.room.engine.renderer.domElement
    const animate = canvas.animate.bind(canvas)
    Object.assign(window, { fades: 0 })
    canvas.animate = (...values) => {
      Object.assign(window, { fades: (Reflect.get(window, 'fades') as number) + 1 })
      return animate(...values)
    }
  })
  await watchDesk(page)
  await press(page, 'keeper-key')
  await rest(page)
  const places = new Set((await stopDesk(page)).map(({ walk }) => walk))
  expect([...places].sort((a, b) => a - b)).toEqual([-900, 0])
  expect(await page.evaluate(() => Reflect.get(window, 'fades') as number)).toBe(1)
  expect(await keeperOf(page)).toMatchObject({ way: 1, x: -654 })
  await expectStill(page)
})

test('the tag of the key says what needs attention, in words and for a screen reader', async ({ page }) => {
  // This demo has a domain, and nobody confirmed a copy of its key.
  await openHome(page, 'each=0')
  await waitForKey(page)
  await callDesk(page)
  await expect(keyButton(page)).toHaveAccessibleName('Keeper’s side. No copy of the key.')
  await goToKeeper(page)
  await expect(keyButton(page)).toHaveAccessibleName('Back to your card. No copy of the key.')
})

test('a click on the brass key leaves no focus ring', async ({ page }) => {
  await openDesk(page)
  await goToKeeper(page)
  expect(await focusFrame(page), 'at the side of the keeper').toBeNull()
  await press(page, 'keeper-key')
  await rest(page)
  expect(await focusFrame(page), 'back at the card').toBeNull()
})
