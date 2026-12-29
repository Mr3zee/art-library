import { expect, type Locator, type Page } from '@playwright/test'
import { callTrolley, isTrolleyHere } from './deliveries.ts'
import { labelOf, lift, NIGHTLY, objectOf, press, rest, restTexts, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'

/**
 * Each thing that a reader can hold goes past each object of the room, with the check for collisions on. The room says which objects it has, so a new
 * piece of furniture meets all of these things without a change here. A new thing for the hand needs a test here.
 */

type RoomName = 'books' | 'films'
interface Point { x: number; y: number }

const ROOMS = ['books', 'films'] as const
/** A shelf of each room that can go, so its label comes to the ring. */
const REMOVED: Record<RoomName, string> = { books: 'Ideas', films: 'Long evenings' }
const RING = '[data-object="old-labels"]'

const strip = (page: Page) => page.locator('.crate-strip')

/** The demo with friends has the most furniture. @param crated the things in the crate @param more more words of the address */
async function openRoom(page: Page, room: RoomName, crated = 3, more = '') {
  await page.goto(`/?room=${room}&friends=1&crate=${String(crated)}${more}`)
  await page.waitForFunction((crated) => 'room' in window && window.room.books.length > 0 && window.room.books.filter(({ mode }) => mode === 'crate').length >= Math.min(1, crated), crated, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
  await rest(page)
}

/** The middle of each object in the view, from the left to the right. All labels count, because each one is at another height of the bookcase. */
async function furnitureOf(page: Page): Promise<(Point & { name: string })[]> {
  const found = await page.evaluate(() => {
    const names = new Set(['crate', ...[...document.querySelectorAll('[data-object]')].map((each) => each.getAttribute('data-object') ?? '')])
    return [...names].filter((name) => !name.startsWith('crate-book')).flatMap((name) => {
      const place = window.room.object(name)
      return place && place.x > 0 && place.x < innerWidth && place.y > 0 && place.y < innerHeight ? [{ name, x: place.x, y: place.y }] : []
    })
  })
  return found.sort((a, b) => a.x - b.x || a.y - b.y)
}

/**
 * Takes a thing past all objects and back to its first place. At each stop, the room comes to rest with the thing in the hand.
 *
 * @param isHeld says if the hand still has the thing. Without it, an empty hand would pass.
 */
async function carryPastAll(page: Page, from: Point, isHeld: () => Promise<boolean>) {
  const stops = await furnitureOf(page)
  expect(stops.length, 'The room has too few objects.').toBeGreaterThan(8)
  for (const { name, x, y } of [...stops, { name: 'its first place', ...from }]) {
    await page.mouse.move(x, y, { steps: 8 })
    await rest(page)
    expect(await isHeld(), `The hand is empty at ${name}.`).toBe(true)
  }
}

const hasLabel = (page: Page) => page.evaluate(() => window.room.engine.objects.labels.isInWay)
const hasOldLabel = (page: Page) => page.evaluate(() => Reflect.get(window.room.engine.objects.oldLabels, 'hand') !== null)
const hasDuster = (page: Page) => page.evaluate(() => !window.room.engine.objects.duster.isHome)
const hasItem = (page: Page, itemId: string) => page.evaluate((itemId) => window.room.books.some((each) => each.itemId === itemId && each.mode === 'hand'), itemId)

/** Presses an object and moves the pointer so far that the press is no click. */
async function take(page: Page, { x, y }: Point) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 30, y - 20, { steps: 4 })
}

/** Finds an item of the shelves, and brings its board into the view. */
async function findItem(page: Page, isCase: boolean): Promise<Point & { itemId: string }> {
  const itemId = await page.evaluate((isCase) => {
    const { field, travels, room } = window.room.engine
    const found = field.places.find(({ area, book }) => area === 'bookcase' && (book.case != null) === isCase)
    if (!found) return null
    const now = Math.round(travels.bookcase.position / room.row)
    if (found.board < now || found.board >= now + room.visibleRows) travels.bookcase.stepBy(found.board - now)
    return found.book.itemId
  }, isCase)
  if (itemId === null) throw new Error('The shelves have no such item.')
  await rest(page)
  const place = await page.evaluate((itemId) => {
    const found = window.room.books.find((each) => each.itemId === itemId)
    return found && { x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
  }, itemId)
  if (!place) throw new Error(`The item ${itemId} isn't in the view.`)
  return { itemId, ...place }
}

async function carryItem(page: Page, name: string, isCase = false) {
  const { itemId, x, y } = await findItem(page, isCase)
  await expectSolid(page, `${name} in the hand`, async () => {
    await lift(page, { x, y })
    await carryPastAll(page, { x, y }, () => hasItem(page, itemId))
    await page.mouse.up()
  })
  await expectSolid(page, `${name} opens and goes back`, async () => {
    await page.locator(`.mirror [data-item="${itemId}"]`).press('Enter')
    await page.waitForFunction((itemId) => window.room.engine.pulled.awayId === itemId, itemId)
    await rest(page)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => window.room.engine.pulled.awayId === null)
  })
}

for (const room of ROOMS) {
  test(`a label and an old label touch nothing on their whole way: ${room}`, { tag: NIGHTLY }, async ({ page }) => {
    await openRoom(page, room)
    const names = (await furnitureOf(page)).filter(({ name }) => name.startsWith('label '))
    const [first] = names
    if (!first) throw new Error('No label is in the view.')
    await expectSolid(page, 'a label from its holder', async () => {
      await take(page, first)
      await carryPastAll(page, first, () => hasLabel(page))
      await page.mouse.up()
    })
    await expectSolid(page, 'a label goes to the ring', async () => {
      await page.locator(`[data-object="${await labelOf(page, REMOVED[room])}"]`).press('Enter')
      await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
      await page.locator('.targets').getByRole('button').first().press('Enter')
      await expect(page.locator('.label-editor')).toHaveCount(0)
    })
    await expect(page.locator(RING)).toHaveCount(1)
    const ring = await objectOf(page, 'old-labels')
    await expectSolid(page, 'the reader looks at the old label', async () => {
      await page.locator(RING).press('Enter')
      await expect(page.locator('button.old-label')).toBeFocused()
      await rest(page)
      await page.keyboard.press('Escape')
      await expect(page.locator('.old-labels')).toHaveCount(0)
    })
    await expectSolid(page, 'an old label from the ring to a shelf', async () => {
      await take(page, ring)
      await carryPastAll(page, ring, () => hasOldLabel(page))
      const goal = (await furnitureOf(page)).find(({ name }) => name.startsWith('label '))
      if (!goal) throw new Error('No label is in the view.')
      await page.mouse.move(goal.x, goal.y, { steps: 8 })
      await page.mouse.up()
      await expect(page.locator(RING)).toHaveCount(0)
    })
  })

  test(`the duster, an index card, and the strip of the crate touch nothing on their whole way: ${room}`, { tag: NIGHTLY }, async ({ page }) => {
    await openRoom(page, room)
    const hook = await objectOf(page, 'duster')
    await expectSolid(page, 'the duster', async () => {
      await press(page, 'duster')
      await carryPastAll(page, hook, () => hasDuster(page))
      await page.keyboard.press('Escape')
    })
    expect(await hasDuster(page)).toBe(false)
    const drawers = (await furnitureOf(page)).filter(({ name }) => name.startsWith('drawer-'))
    expect(drawers.length).toBeGreaterThan(0)
    for (const { name } of drawers) {
      await expectSolid(page, `the index card of ${name}`, async () => {
        await press(page, name)
        await expect(page.locator('.catalog-card:not([inert])')).toHaveAttribute('data-still', 'true')
        await rest(page)
        await press(page, name)
        await expect(page.locator('.catalog-card')).toHaveCount(0)
      })
    }
    const crated = page.locator('[data-object^="crate-book"]')
    for (let index = 0; index < await crated.count(); index++) {
      await expectSolid(page, `the strip of thing ${String(index + 1)} in the crate`, async () => {
        await crated.nth(index).press('Enter')
        await expect(strip(page)).toHaveCount(1)
        await rest(page)
        await page.keyboard.press('Escape')
        await expect(strip(page)).toHaveCount(0)
      })
    }
  })
}

type Held = 'labels' | 'oldLabels' | 'duster'

/** The middle of a thing in the hand on the screen. */
const middleOf = (page: Page, thing: Held): Promise<Point> => page.evaluate((thing) => {
  const { engine } = window.room
  const { labels, oldLabels, duster } = engine.objects
  const placeOf = () => {
    if (thing === 'duster') {
      const feathers = Reflect.get(duster, 'feathers') as typeof engine.objects.labels.group.children[0] & { geometry: { boundingBox: { getCenter: (to: object) => typeof engine.objects.labels.group.position } | null; computeBoundingBox: () => void } }
      feathers.geometry.computeBoundingBox()
      return feathers.geometry.boundingBox?.getCenter(feathers.position.clone()).applyMatrix4(feathers.matrixWorld)
    }
    if (thing === 'oldLabels') {
      const box = oldLabels.boxOf(oldLabels.frontId)
      return box?.low.clone().add(box.high).multiplyScalar(0.5)
    }
    const held = [...(Reflect.get(labels, 'labels') as Map<string, { shelfId: string } & Record<'x' | 'y' | 'z', { value: number }>>).values()].find(({ shelfId }) => shelfId === Reflect.get(labels, 'dragged'))
    return held && { x: held.x.value, y: held.y.value + labels.group.matrixWorld.elements[13], z: held.z.value }
  }
  const place = placeOf()
  if (!place) throw new Error(`The hand has no thing of ${thing}.`)
  const { x, y } = engine.project(place.x, place.y, place.z)
  return { x, y }
}, thing)

/** The share of the color values at the middle of a thing that change when the thing isn't there. A thing that is cut or hidden has a small one. */
const shownShare = (page: Page, thing: Held, middle: Point) => page.evaluate(({ thing, middle }) => {
  const { engine } = window.room
  const canvas = document.querySelector<HTMLCanvasElement>('canvas')
  if (!canvas) throw new Error('The room has no canvas.')
  const { group } = engine.objects[thing]
  const box = canvas.getBoundingClientRect()
  const density = canvas.width / box.width
  const [width, height] = [Math.round(40 * density), Math.round(6 * density)]
  // The canvas keeps its picture only until the end of the task, and a screenshot can still show the frame before it.
  const look = (isThere: boolean) => {
    group.visible = isThere
    engine.draw()
    const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')
    if (!context) throw new Error('There is no canvas for the pixels.')
    context.drawImage(canvas, Math.round((middle.x - box.left) * density - width / 2), Math.round((middle.y - box.top) * density - height / 2), width, height, 0, 0, width, height)
    return context.getImageData(0, 0, width, height).data
  }
  const [empty, complete] = [look(false), look(true)]
  // Each pixel has three colors, and the fourth value never changes.
  return empty.filter((value, index) => value !== complete[index]).length / (width * height * 3)
}, { thing, middle })

/** Places in front of each part of the furniture that a hand can go to. */
const placesOf = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const { opening, bays, crate, drawers, floor, lift } = engine.room
  const at = (x: number, y: number, z: number) => {
    const { x: left, y: down } = engine.project(x, y, z)
    return { x: left, y: down }
  }
  const [drawer, bay] = [drawers[0], bays[0]]
  if (!drawer || !bay) throw new Error('The room has no drawer.')
  return {
    // Between two labels: the frame around the label that the hand would drop on covers a part of the thing in the hand.
    shelves: at((bay.left + bay.right) / 2, opening.bottom + (opening.top - opening.bottom) * 0.3, 0),
    cornice: at((bay.left + bay.right) / 2, opening.top + 8, 0),
    drawers: at(drawer.x + drawer.width / 2 + 20, drawer.y + drawer.height / 2, 0),
    counter: at((lift.counter.left + lift.counter.right) / 2, lift.counter.top / 2, lift.counter.front),
    crate: at(crate.x, floor + 150, 0),
  }
})

for (const room of ROOMS) {
  test(`the reader sees all of a label, an old label, and the duster in the hand in front of the shelves, the drawers, the counter, and the crate: ${room}`, async ({ page }) => {
    await openRoom(page, room)
    const places = await placesOf(page)
    const expectShown = async (thing: Held, isHeld: () => Promise<boolean>) => {
      for (const [name, place] of Object.entries(places)) {
        await page.mouse.move(place.x, place.y, { steps: 8 })
        await rest(page)
        expect(await isHeld(), `${thing}: ${name}`).toBe(true)
        // A black tape in front of a dark door changes 80 percent of the values, and a label that is cut in the middle at most half of them.
        expect.soft(await shownShare(page, thing, await middleOf(page, thing)), `${thing}: ${name}`).toBeGreaterThan(0.7)
      }
    }
    const start = (await furnitureOf(page)).find(({ name }) => name.startsWith('label '))
    if (!start) throw new Error('No label is in the view.')
    await take(page, start)
    await expectShown('labels', () => hasLabel(page))
    await page.mouse.move(start.x, start.y, { steps: 8 })
    await page.mouse.up()
    await rest(page)
    await press(page, 'duster')
    await expectShown('duster', () => hasDuster(page))
    await page.keyboard.press('Escape')
    await rest(page)
    await page.locator(`[data-object="${await labelOf(page, REMOVED[room])}"]`).press('Enter')
    await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
    await page.locator('.targets').getByRole('button').first().press('Enter')
    await expect(page.locator(RING)).toHaveCount(1)
    await rest(page)
    await take(page, await objectOf(page, 'old-labels'))
    await rest(page)
    await expectShown('oldLabels', () => hasOldLabel(page))
    await page.mouse.up()
    await rest(page)
  })
}

/** Measures the paper of the label editor in each frame until `stop`. The canvas has its picture only in the task that draws it. */
const watchPaper = (page: Page) => page.evaluate(() => {
  const { engine } = window.room
  const canvas = document.querySelector<HTMLCanvasElement>('canvas')
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!canvas || !context) throw new Error('There is no canvas.')
  const draw = engine.draw.bind(engine)
  const seen: { share: number; width: number; z: number }[] = []
  Object.assign(window, { paperFrames: seen, stopPaper: () => { engine.draw = draw } })
  engine.draw = () => {
    draw()
    const own = engine.papers.all.find(({ element }) => element.classList.contains('label-editor'))
    // The holder, the paper with the name, and the tag.
    const paper = own?.group.children.flatMap((each) => (each.type === 'Group' && each.children.length === 1 ? [each] : []))[0]
    if (!own || !paper) return
    const size = { x: 60, y: 10 }
    paper.updateWorldMatrix(true, true)
    const at = (x: number, y: number) => {
      const place = paper.localToWorld(paper.position.clone().set(x, y, 0)).project(engine.rig.camera)
      return { x: ((place.x + 1) / 2) * canvas.width, y: ((1 - place.y) / 2) * canvas.height }
    }
    const [low, high] = [at(-size.x / 4, -size.y / 4), at(size.x / 4, size.y / 4)]
    const [width, height] = [Math.round(high.x - low.x), Math.round(low.y - high.y)]
    if (width < 2 || height < 2) return
    const look = () => {
      Object.assign(context.canvas, { width, height })
      context.drawImage(canvas, Math.round(low.x), Math.round(high.y), width, height, 0, 0, width, height)
      return context.getImageData(0, 0, width, height).data
    }
    const complete = look()
    own.group.visible = false
    draw()
    const empty = look()
    own.group.visible = true
    draw()
    seen.push({ share: empty.filter((value, index) => value !== complete[index]).length / (width * height * 3), width, z: paper.matrixWorld.elements[14] })
  }
})

for (const room of ROOMS) {
  test(`the reader sees all of the paper of a removed shelf on its whole way to the ring: ${room}`, async ({ page }) => {
    // In the room of the films, a can that stands out of the crate hides the place of the paper on the ring.
    await openRoom(page, room, 0)
    await page.locator(`[data-object="${await labelOf(page, REMOVED[room])}"]`).press('Enter')
    await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
    await rest(page)
    await watchPaper(page)
    await page.locator('.targets').getByRole('button').first().press('Enter')
    await expect(page.locator(RING)).toHaveCount(1)
    await expect(page.locator('.label-editor')).toHaveCount(0)
    await rest(page)
    const frames = await page.evaluate(() => {
      (Reflect.get(window, 'stopPaper') as () => void)()
      return Reflect.get(window, 'paperFrames') as { share: number; width: number; z: number }[]
    })
    if (process.env['BUDGET_LOG']) console.log('paper', room, frames.map(({ share, width, z }) => `${share.toFixed(2)}/${String(width)}/${z.toFixed(0)}`).join(' '))
    const widths = frames.map(({ width }) => width)
    expect(frames.length).toBeGreaterThan(4)
    expect(Math.max(...widths), 'The paper goes from the reader to the wall.').toBeGreaterThan(Math.min(...widths) * 1.5)
    expect(frames.filter(({ share }) => share < 0.7)).toEqual([])
  })
}

test('a book and a letter touch nothing on their whole way', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, 'books')
  await carryItem(page, 'a book')
  await expectSolid(page, 'a letter comes out of the rack and goes back', async () => {
    await press(page, 'letters')
    await expect(page.locator('.letter-text:not([inert])')).toHaveCount(1)
    await rest(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('.letter-text:not([inert])')).toHaveCount(0)
  })
})

test("each thing for the hand passes the porter's trolley, and a book from its deck touches nothing", { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, 'books', 3, '&delivery=14')
  await callTrolley(page)
  const first = (await furnitureOf(page)).find(({ name }) => name.startsWith('label '))
  if (!first) throw new Error('No label is in the view.')
  await expectSolid(page, 'a label past the trolley', async () => {
    await take(page, first)
    await carryPastAll(page, first, () => hasLabel(page))
    await page.mouse.up()
  })
  const hook = await objectOf(page, 'duster')
  await expectSolid(page, 'the duster past the trolley', async () => {
    await press(page, 'duster')
    await carryPastAll(page, hook, () => hasDuster(page))
    await page.keyboard.press('Escape')
  })
  await expectSolid(page, 'a label goes to the ring behind the trolley', async () => {
    await page.locator(`[data-object="${await labelOf(page, REMOVED.books)}"]`).press('Enter')
    await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
    await page.locator('.targets').getByRole('button').first().press('Enter')
    await expect(page.locator('.label-editor')).toHaveCount(0)
  })
  const ring = await objectOf(page, 'old-labels')
  await expectSolid(page, 'an old label past the trolley', async () => {
    await take(page, ring)
    await carryPastAll(page, ring, () => hasOldLabel(page))
    await page.mouse.up()
  })
  expect(await isTrolleyHere(page)).toBe(true)
  const deck = await page.evaluate(() => {
    const [itemId] = window.room.engine.field.waiting
    const found = window.room.books.find((each) => each.itemId === itemId)
    return found && { itemId: found.itemId, x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
  })
  if (!deck) throw new Error('No book is on the trolley.')
  await expectSolid(page, 'a string opens', async () => { await page.locator('[data-object="trolley-bow left"]').press('Enter') })
  await expectSolid(page, 'a book from the deck', async () => {
    await lift(page, deck)
    await carryPastAll(page, deck, () => hasItem(page, deck.itemId))
    await page.mouse.up()
  })
  /** A place on the shelf behind the trolley, above the books of the deck. */
  const covered = await page.evaluate(() => {
    const { room, objects } = window.room.engine
    const { trolley } = objects
    if (!trolley) return null
    const { x, y } = window.room.engine.project(trolley.place.x + 100, room.opening.bottom + room.row * 0.5, 0)
    return { x, y }
  })
  if (!covered) throw new Error('No trolley is in the room.')
  const wished = await page.evaluate(() => {
    const found = window.room.books.find(({ itemId }) => window.room.engine.field.places.some(({ book, area }) => book.itemId === itemId && area === 'cart'))
    return found && { itemId: found.itemId, x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
  })
  if (!wished) throw new Error('No book is on the wheel.')
  await expectSolid(page, 'a book from the wheel to the shelf behind the trolley', async () => {
    await lift(page, wished)
    await page.mouse.move(covered.x, covered.y, { steps: 20 })
    await rest(page)
    await page.mouse.up()
  })
})

test('a can and a case touch nothing on their whole way', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, 'films')
  await carryItem(page, 'a can')
  await carryItem(page, 'a case', true)
})

/** Brings some cartridges to the hand and back. @param isLetters the cartridges of the letters, or all other ones with the leaflet */
async function carryCartridges(page: Page, isLetters: boolean) {
  await openRoom(page, 'films')
  const cartridges = page.locator('.friends-set [data-card]')
  const inHand = page.locator('.cartridge-side:not([inert])')
  const leaflet = page.locator('.friend-card:not([inert]):has(.leaflet-page)')
  const goBack = async () => {
    for (let step = 0; step < 2 && await page.evaluate(() => window.room.engine.objects.friendsSet?.isHome === false); step++) {
      await page.keyboard.press('Escape')
      await rest(page)
    }
    expect(await page.evaluate(() => window.room.engine.objects.friendsSet?.isHome)).toBe(true)
  }
  await expectSolid(page, 'the leaflet comes with its question and goes back', async () => {
    await press(page, 'friends')
    await expect(leaflet).toHaveCount(1)
    await rest(page)
    await goBack()
  })
  const all = await cartridges.evaluateAll((each) => each.map((one) => one.getAttribute('data-card') ?? ''))
  const names = all.filter((name) => name.startsWith('letter ') === isLetters)
  expect(names.length).toBeGreaterThan(isLetters ? 1 : 8)
  for (const name of names) {
    await expectSolid(page, `the cartridge ${name}`, async () => {
      await page.locator(`.friends-set [data-card="${name}"]`).press('Enter')
      await expect(inHand).toHaveCount(1)
      await rest(page)
      await goBack()
    })
  }
}

test('each cartridge and the leaflet touch nothing on their whole way', { tag: NIGHTLY }, async ({ page }) => {
  await carryCartridges(page, false)
})

test('each letter at the television touches nothing on its whole way', { tag: NIGHTLY }, async ({ page }) => {
  await carryCartridges(page, true)
})

test('the sign, the card of the library, the ledger, a strip, a slip of an invite, and an envelope touch nothing on their whole way', { tag: NIGHTLY }, async ({ page }) => {
  await page.goto('/?readers=24&invites=2&domain=1')
  await page.waitForFunction(() => 'desk' in window && window.desk.keeper !== null, null, { timeout: START_LIMIT })
  await rest(page)
  for (const name of ['desk-call', 'keeper-key']) {
    await press(page, name)
    await rest(page)
  }
  const [ledger, envelope] = [page.locator('.ledger'), page.locator('.ledger-envelope')]
  const card = page.getByRole('group', { name: /^(Paper strip of |Slip of an open invite$)/ })
  /** The spoken words can say more than the printed ones. */
  const word = (paper: Locator, name: string) => paper.getByRole('button', { name: new RegExp(`^${name}`) })
  /** Takes a paper out of its slits. It is in the hand when its first word has the focus. */
  const takeOut = async (name: string, first: string) => {
    await page.locator('.ledger-side:not([inert]) .ledger-strip', { hasText: name }).first().click()
    await expect(word(card, first)).toBeFocused()
    await rest(page)
  }
  await expectSolid(page, 'the sign turns to each of its sides', async () => {
    for (let side = 0; side < 3; side++) {
      await press(page, 'keeper-sign-right')
      const turn = page.getByRole('button', { name: 'Turn the sign', exact: true })
      await expect(turn).toBeFocused()
      await rest(page)
      await turn.click()
      await expect(turn).toHaveCount(0)
      await rest(page)
    }
  })
  await expectSolid(page, 'the card of the library comes over the ledger and goes back', async () => {
    await press(page, 'keeper-library-card')
    await expect(page.getByRole('button', { name: 'Put back', exact: true })).toHaveCount(1)
    await rest(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('.library-card')).toHaveCount(0)
    await rest(page)
  })
  await expectSolid(page, 'the ledger comes to the hand and opens', async () => {
    await press(page, 'keeper-ledger')
    await expect(ledger).toHaveAttribute('data-open', 'true')
  })
  await expectSolid(page, 'a strip comes out and goes back', async () => {
    await takeOut('reader2', 'New password')
    await word(card, 'Put back').click()
    await expect(card).toHaveCount(0)
  })
  await takeOut('reader3', 'New password')
  await expectSolid(page, 'an envelope comes, gets its seal, and goes behind the strip', async () => {
    await word(card, 'New password').click()
    await expect(word(envelope, 'Write the link')).toBeFocused()
    await rest(page)
    await word(envelope, 'Write the link').click()
    await expect(word(envelope, 'Copy')).toBeFocused()
    await rest(page)
    // Nobody copied the link, so the first press only says it.
    await word(envelope, 'Seal it').click()
    await rest(page)
    await word(envelope, 'Seal it').click()
    await expect(envelope).toHaveCount(0)
  })
  await expectSolid(page, 'the envelope comes out again and tears', async () => {
    await word(card, 'Cancel the link').click()
    await expect(word(card, 'Tear the envelope')).toBeFocused()
    await rest(page)
    await word(card, 'Tear the envelope').click()
    await expect(envelope).toHaveCount(0)
  })
  await word(card, 'Put back').click()
  await expect(card).toHaveCount(0)
  // The demo has an open link of this reader.
  await expectSolid(page, 'an envelope goes behind its strip, and it comes out again after the strip', async () => {
    await takeOut('reader4', 'New password')
    await word(card, 'Put back').click()
    await expect(card).toHaveCount(0)
  })
  await takeOut('reader3', 'New password')
  await expectSolid(page, 'the strip with an account that goes off turns over', async () => {
    await word(card, 'Turn off').click()
    await rest(page)
    await card.locator('[data-second]').click()
    await expect(card).toHaveCount(0)
  })
  await expectSolid(page, 'the leaf turns', async () => {
    await word(page.locator('.ledger-foot'), 'Next page').click()
  })
  await expectSolid(page, 'the slip of an invite comes out and tears', async () => {
    await takeOut('Open invite', 'Cancel this invite')
    await word(card, 'Cancel this invite').click()
    await expect(card).toHaveCount(0)
  })
  await expectSolid(page, 'the ledger closes and goes back', async () => {
    await page.keyboard.press('Escape')
    await expect(ledger).toHaveCount(0)
  })
})

test('the card of the library passes the signal box in each of its states, and the papers of the box touch nothing', { tag: NIGHTLY }, async ({ page }) => {
  const open = async (query: string) => {
    await page.goto(`/?readers=5&domain=1${query}`)
    await page.waitForFunction(() => 'desk' in window && window.desk.keeper !== null, null, { timeout: START_LIMIT })
    await rest(page)
    for (const name of ['desk-call', 'keeper-key']) {
      await press(page, name)
      await rest(page)
    }
  }
  const passBox = (state: string) => expectSolid(page, `the card with ${state}`, async () => {
    await press(page, 'keeper-library-card')
    await expect(page.getByRole('button', { name: 'Put back', exact: true })).toHaveCount(1)
    await rest(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('.library-card')).toHaveCount(0)
  })
  const face = page.getByRole('group', { name: 'Other libraries', exact: true })
  const lever = page.getByRole('slider', { name: 'Who reaches this library' })
  /** Goes near to the box, does something there, and goes back. */
  const atBox = (name: string, action: () => Promise<void>) => expectSolid(page, name, async () => {
    await press(page, 'keeper-signal-box')
    await expect(lever).toBeFocused()
    await rest(page)
    await action()
    await rest(page)
    await page.keyboard.press('Escape')
    await expect(face).toHaveCount(0)
  })
  await open('')
  await passBox('the lever at the top')
  for (const mode of ['Listed', 'None']) {
    await atBox(`the lever and its slip, to "${mode}"`, async () => {
      await page.keyboard.press('ArrowDown')
      await rest(page)
      await page.keyboard.press('Enter')
      await expect(lever).toHaveAttribute('aria-valuetext', mode)
    })
    await passBox(`the lever at "${mode}"`)
  }
  await atBox('the test, and its strip in the hand', async () => {
    await face.getByRole('button', { name: 'Test the connection' }).click()
    await expect(face.getByRole('status')).toContainText('good')
    await rest(page)
    await face.getByRole('button', { name: 'Read the strip' }).click()
    await rest(page)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('group', { name: 'Strip of the last test' })).toHaveCount(0)
  })
  await passBox('a printed strip')
  await open('&contactFails=1')
  await passBox('the cloth over the box')
})
