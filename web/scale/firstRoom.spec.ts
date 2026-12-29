import { expect, type Page } from '@playwright/test'
import { announced, objectOf, openWithoutScene, press, rest, slip, someBook, START_LIMIT, test } from './room.ts'

/** The figures of the rooms at the front desk: the first choice, the way out during its question, and a second room (docs/first-room.md). */

/** The measured values of `RoomsSide.probe`. */
interface RoomsProbe {
  isHere: boolean
  isShutterDown: boolean
  isShutterMoving: boolean
  /** The words on the strips with the question. */
  strips: string[]
  order: string[]
  /** Where each figure is now, as in `order`. */
  now: { x: number; z: number }[]
}
/** One frame of the room while another room opens. */
interface Frame {
  isDown: boolean
  isMoving: boolean
  /** Where the wall ends at its right side. It changes with the second room. */
  end: number | null
  /** The way sign takes a press. */
  takesPress: boolean
  /** How far the way sign is above its place. */
  lift: number | null
}

const QUESTION = '/?books=60&opened='
const PASSWORD = 'art-library-demo'
const thing = (page: Page, name: string) => page.locator(`[data-object="${name}"]`)
const card = (page: Page) => page.locator('.reader-card:not(.card-behind)')
const roomOf = (page: Page) => page.evaluate(() => window.room.engine.description.id)

async function openQuestion(page: Page, address = QUESTION) {
  await page.goto(address)
  await thing(page, 'desk-leave').waitFor({ state: 'attached', timeout: START_LIMIT })
  await rest(page)
}

/** Everything that Tab can reach. */
const reachable = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>('a[href], button, input, [tabindex]')]
    .filter((each) => !each.closest('[inert]') && each.tabIndex >= 0 && each.checkVisibility({ visibilityProperty: true }))
    .map((each) => each.dataset['object'] ?? each.outerHTML))
const WAYS_OUT = ['rooms-books', 'rooms-films', 'desk-leave']

async function signIn(page: Page) {
  await card(page).getByLabel('User name', { exact: true }).fill('reader')
  await card(page).getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.keyboard.press('Enter')
}

/** The same reader comes again, and the library asks again. */
async function expectQuestionAgain(page: Page) {
  await expect(card(page).getByLabel('User name', { exact: true })).toBeVisible()
  await signIn(page)
  await thing(page, 'desk-leave').waitFor({ state: 'attached' })
  expect(await reachable(page)).toEqual(WAYS_OUT)
}

test('during the question, the reader reaches only the two rooms and the way out', async ({ page }) => {
  await openQuestion(page)
  expect(await reachable(page)).toEqual(WAYS_OUT)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Shift+ArrowRight')
  await rest(page)
  expect(await reachable(page)).toEqual(WAYS_OUT)
  await expect(announced(page)).not.toContainText('The library opens')
})

test('the page without WebGL has the same question and the same way out', async ({ page }) => {
  await openWithoutScene(page, QUESTION)
  await thing(page, 'desk-leave').waitFor({ state: 'attached' })
  expect(await reachable(page)).toEqual(WAYS_OUT)
  await thing(page, 'desk-leave').press('Enter')
  await expectQuestionAgain(page)
})

for (const { figure, room } of [{ figure: 'rooms-books', room: 'books' }, { figure: 'rooms-films', room: 'films' }]) {
  test(`the first choice brings the reader into the room: ${room}`, async ({ page }) => {
    await openQuestion(page)
    await press(page, figure)
    await expect(thing(page, 'desk-call')).toHaveCount(1)
    await rest(page)
    expect(await roomOf(page)).toBe(room)
    await expect(thing(page, 'desk-leave')).toHaveCount(0)
    expect(await page.evaluate(() => window.room.engine.objects.desk.edge), 'The desk is still in the view.').toBeNull()
  })
}

test('a reader who rings the bell at once after the first choice finds the sign and the figures at the desk', async ({ page }) => {
  await openQuestion(page)
  await press(page, 'rooms-films')
  await expect(announced(page)).toHaveText('You are in the room Films.')
  await thing(page, 'desk-call').press('Enter')
  await expect(thing(page, 'rooms-sign')).toHaveCount(1)
  await thing(page, 'rooms-sign').press('Enter')
  await expect(thing(page, 'rooms-books')).toHaveAccessibleName('Open the room Books')
})

test('a reader who signs out during the question gets it again at the next sign-in, and no room opened', async ({ page }) => {
  await openQuestion(page)
  const box = await card(page).locator('.card-leave').boundingBox()
  if (!box) throw new Error('The edge of the card is not in the view.')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y - 90, { steps: 8 })
  await page.mouse.up()
  await expectQuestionAgain(page)
})

/** Opens the link of `newPassword`. The reader types the new password. */
async function setPassword(page: Page, address: string) {
  await page.goto(address)
  await expect(card(page).getByRole('heading', { name: 'New password' })).toBeVisible({ timeout: START_LIMIT })
  await rest(page)
  await expect(thing(page, 'rooms-books'), 'The question comes before the card.').toHaveCount(0)
  await card(page).getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.keyboard.press('Enter')
}
async function expectQuestion(page: Page) {
  await thing(page, 'desk-leave').waitFor({ state: 'attached' })
  await rest(page)
  expect(await reachable(page)).toEqual(WAYS_OUT)
}

test('a reader without a room comes with a password link, signs in with the new password, and gets the question', async ({ page }) => {
  await setPassword(page, `${QUESTION}&signedOut=1&newPassword=reader`)
  await expect(card(page).getByLabel('User name', { exact: true })).toBeVisible()
  await signIn(page)
  await expectQuestion(page)
  await press(page, 'rooms-books')
  await expect(announced(page)).toHaveText('You are in the room Books.')
})

test('a password link for another person comes before the question of a reader who is signed in', async ({ page }) => {
  await setPassword(page, `${QUESTION}&readers=4&newPassword=reader3`)
  await expectQuestion(page)
  await expect(page.locator('[data-group="rooms"] p')).toHaveText('The new password is set.')
  await expect.poll(async () => (await probeOf(page)).strips).toContain('The new password is set.')
})

test('without the 3D scene, the question of a signed-in reader without a room says that the password is set', async ({ page }) => {
  await openWithoutScene(page, `${QUESTION}&readers=4&newPassword=reader3`)
  await card(page).getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.keyboard.press('Enter')
  await expect(page.getByText('The new password is set.', { exact: true }).and(page.locator('[data-group="rooms"] p'))).toBeVisible()
})

test('a refused room and a refused sign-out say so on a slip, and the reader tries again', async ({ page }) => {
  await openQuestion(page)
  await page.evaluate(() => { window.room.failNextChange() })
  await press(page, 'rooms-books')
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await slip(page).getByRole('button', { name: 'Put away' }).click()
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  expect(await reachable(page)).toEqual(WAYS_OUT)

  await page.evaluate(() => { window.room.failNextChange() })
  await thing(page, 'desk-leave').press('Enter')
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expectQuestionAgain(page)
})

/** The reader of only one room is in its library. */
async function openBooks(page: Page) {
  await page.goto('/?books=60&opened=BOOKS')
  await page.waitForFunction(() => 'room' in window && window.room.engine.extras.has('rooms'), null, { timeout: START_LIMIT })
  await rest(page)
}

/** Notes each frame from now on. */
const watchWall = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const frames: Frame[] = []
  Object.assign(window, { roomFrames: frames })
  const note = () => {
    const { isShutterDown, isShutterMoving } = engine.extras.get('rooms')?.probe?.() as RoomsProbe
    const place = engine.objects.waySign.hotspotOf('right')
    frames.push({ isDown: isShutterDown, isMoving: isShutterMoving, end: engine.room.ends.right, takesPress: place !== null, lift: engine.objects.waySign.liftOf('right') })
    requestAnimationFrame(note)
  }
  note()
})
const framesOf = (page: Page) => page.evaluate(() => Reflect.get(window, 'roomFrames') as Frame[])
/** For each change of the wall: the shutter was completely down. */
const wallChanges = (frames: readonly Frame[]) => frames.flatMap(({ end, isDown }, index) => (index > 0 && end !== frames[index - 1]?.end ? [isDown] : []))
const waitForSign = (page: Page) => page.waitForFunction(() => window.room.engine.objects.waySign.hotspotOf('right') !== null)
const modeOf = (page: Page, itemId: string) => page.evaluate((itemId) => window.room.books.find((book) => book.itemId === itemId)?.mode, itemId)

test('a second room changes the wall only behind the shutter, and its sign takes a press only where it hangs', async ({ page }) => {
  await openBooks(page)
  await press(page, 'desk-call')
  await rest(page)
  await press(page, 'rooms-sign')
  await rest(page)
  await watchWall(page)
  await press(page, 'rooms-films')
  await waitForSign(page)
  await rest(page)
  const frames = await framesOf(page)
  expect(wallChanges(frames), 'The wall changes once, and the shutter is completely down then.').toEqual([true])
  expect(frames.filter(({ takesPress, lift }) => takesPress && lift !== 0), 'The empty wall takes a press.').toEqual([])
  // The reader stays at the desk, and the new room has its figure without the slip.
  expect(await roomOf(page)).toBe('books')
  expect(await page.evaluate(() => (window.room.engine.extras.get('rooms')?.probe?.() as RoomsProbe).isHere)).toBe(true)
  await expect(thing(page, 'rooms-films')).toHaveAccessibleName('Films, open')
  expect(await objectOf(page, 'rooms-films')).toBeTruthy()
})

test('a room that the reader opens on another device comes behind the shutter of the library, and a press during its way does nothing', async ({ page }) => {
  await openBooks(page)
  const { x, y, itemId } = await someBook(page)
  await watchWall(page)
  await page.evaluate(() => window.room.openRoomElsewhere('VIDEO'))
  await page.waitForFunction(() => (window.room.engine.extras.get('rooms')?.probe?.() as RoomsProbe).isShutterMoving)
  await page.mouse.click(x, y)
  await waitForSign(page)
  await rest(page)
  const frames = await framesOf(page)
  expect(wallChanges(frames), 'The wall changes once, and the shutter is completely down then.').toEqual([true])
  expect(frames.filter(({ takesPress, lift }) => takesPress && lift !== 0), 'The empty wall takes a press.').toEqual([])
  expect(await page.evaluate((itemId) => window.room.books.find((book) => book.itemId === itemId)?.isAway, itemId), 'The room kept the press.').toBe(false)
  await expect(announced(page)).toHaveText('The room Films is open.')
  expect(await roomOf(page)).toBe('books')
  // The room takes a press again.
  await page.mouse.click(x, y)
  await expect.poll(() => page.evaluate((itemId) => window.room.books.find((book) => book.itemId === itemId)?.isAway, itemId)).toBe(true)
})

test('the shutter of the library waits until the reader puts the book back', async ({ page }) => {
  await openBooks(page)
  const { x, y, itemId } = await someBook(page)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y - 40, { steps: 8 })
  await expect.poll(() => modeOf(page, itemId)).toBe('hand')
  await rest(page)
  await watchWall(page)
  await page.evaluate(() => window.room.openRoomElsewhere('VIDEO'))
  await expect(announced(page)).toHaveText('The room Films is open.')
  await rest(page)
  expect((await framesOf(page)).some(({ isMoving }) => isMoving), 'The shutter comes down in front of the book in the hand.').toBe(false)
  await page.mouse.up()
  await waitForSign(page)
  await rest(page)
  expect(wallChanges(await framesOf(page))).toEqual([true])
})

const probeOf = (page: Page) => page.evaluate(() => window.room.engine.extras.get('rooms')?.probe?.() as RoomsProbe)
const signsOf = (page: Page) => page.evaluate(() => (['left', 'right'] as const).map((side) => window.room.engine.objects.waySign.hotspotOf(side) !== null))

/** The reader of both rooms is at their figures, and the room of the books is behind the desk. */
async function openFigures(page: Page) {
  await page.goto('/?books=60')
  await page.waitForFunction(() => 'room' in window && window.room.engine.extras.has('rooms'), null, { timeout: START_LIMIT })
  await rest(page)
  await press(page, 'desk-call')
  await rest(page)
  await press(page, 'rooms-sign')
  await rest(page)
  expect((await probeOf(page)).order).toEqual(['books', 'films'])
  expect(await signsOf(page)).toEqual([false, true])
}

test('a drag on a figure changes the order of the rooms, and the wall changes behind the shutter', async ({ page }) => {
  await openFigures(page)
  await watchWall(page)
  const films = await objectOf(page, 'rooms-films')
  const books = await objectOf(page, 'rooms-books')
  await page.mouse.move(films.x, films.y)
  await page.mouse.down()
  await page.mouse.move(books.x - 10, books.y, { steps: 12 })
  await expect.poll(async () => (await probeOf(page)).order).toEqual(['films', 'books'])
  // The order is only on the desk until the hand lets go.
  expect((await framesOf(page)).some(({ isMoving }) => isMoving)).toBe(false)
  await page.mouse.up()
  await expect(announced(page)).toHaveText('The order of the rooms is now Films, Books.')
  await expect.poll(() => signsOf(page)).toEqual([true, false])
  await rest(page)
  expect((await probeOf(page)).now).toEqual([{ x: -80, z: 0 }, { x: 80, z: 0 }])
  expect(wallChanges(await framesOf(page)), 'The wall changes only while the shutter is completely down.').toEqual([true])
  expect(await roomOf(page)).toBe('books')
})

test('the keyboard changes the order of the rooms, and the button keeps the focus for the way back', async ({ page }) => {
  await openFigures(page)
  const move = thing(page, 'rooms-books-move')
  await expect(move).toHaveAccessibleName('Move Books to the right')
  await move.focus()
  await page.keyboard.press('Enter')
  await expect(announced(page)).toHaveText('The order of the rooms is now Films, Books.')
  await expect(move).toHaveAccessibleName('Move Books to the left')
  await expect(move).toBeFocused()
  await rest(page)
  await page.keyboard.press('Enter')
  await expect(announced(page)).toHaveText('The order of the rooms is now Books, Films.')
  await expect.poll(() => signsOf(page)).toEqual([false, true])
  await rest(page)
  expect((await probeOf(page)).order).toEqual(['books', 'films'])
})

test('without the scene, the list of the rooms changes their order too', async ({ page }) => {
  await openWithoutScene(page, '/?books=60')
  await thing(page, 'desk-call').press('Enter')
  await thing(page, 'rooms-sign').press('Enter')
  await thing(page, 'rooms-films-move').press('Enter')
  await expect(thing(page, 'rooms-films-move')).toHaveAccessibleName('Move Films to the right')
  await expect(announced(page)).toHaveText('The order of the rooms is now Films, Books.')
})

test.describe('with calm motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  /** One frame of the shutter and of the figures. */
  interface CalmFrame {
    end: number | null
    /** How much the shutter hides, or `null` while it is not in the scene. */
    hides: number | null
    /** The lower edge of the shutter. */
    low: number
    /** The middle of the figures, and the place of each one in the row. */
    figures: string
  }

  const watchCalm = (page: Page) => page.evaluate(() => {
    const { engine } = window.room
    const frames: CalmFrame[] = []
    Object.assign(window, { calmFrames: frames })
    const note = () => {
      const { middle, now } = engine.extras.get('rooms')?.probe?.() as RoomsProbe & { middle: number }
      const mesh = engine.extras.get('shutter')?.group.children[0] as unknown as { visible: boolean; material: { opacity: number }; geometry: { attributes: { position: { array: ArrayLike<number> } } } }
      const heights = Array.from(mesh.geometry.attributes.position.array).filter((_, index) => index % 3 === 1)
      frames.push({ end: engine.room.ends.right, hides: mesh.visible ? mesh.material.opacity : null, low: Math.min(...heights), figures: JSON.stringify([middle, now]) })
      requestAnimationFrame(note)
    }
    note()
  })
  const calmFramesOf = (page: Page) => page.evaluate(() => Reflect.get(window, 'calmFrames') as CalmFrame[])

  /** The shutter stands at its place, comes and goes with a fade, and hides everything when the wall changes. */
  function expectFade(frames: readonly CalmFrame[]) {
    const changes = frames.filter(({ end }, index) => index > 0 && end !== frames[index - 1]?.end)
    expect(changes.map(({ hides }) => hides), 'The wall changes once, and only behind the complete shutter.').toEqual([1])
    const seen = frames.filter(({ hides }) => hides !== null)
    expect(new Set(seen.map(({ low }) => low)).size, 'The shutter moves.').toBe(1)
    const full = seen.findIndex(({ hides }) => hides === 1)
    const isPart = ({ hides }: CalmFrame) => hides !== null && hides > 0 && hides < 1
    expect(seen.slice(0, full).some(isPart), 'The shutter is there without a fade.').toBe(true)
    expect(seen.slice(full).some(isPart), 'The shutter is gone without a fade.').toBe(true)
  }

  test('the shutter of the library fades at its place, and the wall changes only behind it', async ({ page }) => {
    await openBooks(page)
    await watchCalm(page)
    await page.evaluate(() => window.room.openRoomElsewhere('VIDEO'))
    await waitForSign(page)
    await rest(page)
    expectFade(await calmFramesOf(page))
  })

  test('a new order puts the figures at their places at once, and the shutter fades', async ({ page }) => {
    await openFigures(page)
    await watchCalm(page)
    await thing(page, 'rooms-books-move').press('Enter')
    await expect(announced(page)).toHaveText('The order of the rooms is now Films, Books.')
    await expect.poll(() => signsOf(page)).toEqual([true, false])
    await rest(page)
    const frames = await calmFramesOf(page)
    expect(new Set(frames.map(({ figures }) => figures)).size, 'A frame shows a figure between its places.').toBeLessThanOrEqual(2)
    expect((await probeOf(page)).now).toEqual([{ x: -80, z: 0 }, { x: 80, z: 0 }])
    const seen = frames.filter(({ hides }) => hides !== null)
    expect(new Set(seen.map(({ low }) => low)).size, 'The shutter moves.').toBe(1)
  })

  test('after the first choice, the figures are at their place at once', async ({ page }) => {
    await openQuestion(page)
    await watchCalm(page)
    await press(page, 'rooms-books')
    await expect(announced(page)).toHaveText('You are in the room Books.')
    await rest(page)
    const frames = await calmFramesOf(page)
    expect([...new Set(frames.map(({ figures }) => (JSON.parse(figures) as [number])[0]))]).toEqual([0, 760])
  })
})
