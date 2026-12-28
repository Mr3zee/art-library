import { expect, type Locator, type Page } from '@playwright/test'
import { labelOf, lift, NIGHTLY, objectOf, press, rest, restTexts, START_LIMIT, test } from './room.ts'
import { expectSolid, type KnownContact } from './watch.ts'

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

/** The contacts that this test found in its first runs. */
const KNOWN = {
  fromRingOfFilms: [{ debt: 'D-COLLISION-5', things: /^lamp \| oldLabels$/, mostMm: 3 }],
  atLamp: [{ debt: 'D-COLLISION-5', things: /^duster \| lamp$/, mostMm: 8 }],
} as const satisfies Record<string, readonly KnownContact[]>
/** The room of each known contact. */
const knownIn = (room: RoomName, only: RoomName, known: readonly KnownContact[]) => (room === only ? known : [])

const strip = (page: Page) => page.locator('.crate-strip')

/** The demo with friends has the most furniture. */
async function openRoom(page: Page, room: RoomName) {
  await page.goto(`/?room=${room}&friends=1&crate=3`)
  await page.waitForFunction(() => 'room' in window && window.room.books.some(({ mode }) => mode === 'crate'), null, { timeout: START_LIMIT })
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
    }, knownIn(room, 'films', KNOWN.fromRingOfFilms))
  })

  test(`the duster, an index card, and the strip of the crate touch nothing on their whole way: ${room}`, { tag: NIGHTLY }, async ({ page }) => {
    await openRoom(page, room)
    const hook = await objectOf(page, 'duster')
    await expectSolid(page, 'the duster', async () => {
      await press(page, 'duster')
      await carryPastAll(page, hook, () => hasDuster(page))
      await page.keyboard.press('Escape')
    }, knownIn(room, 'films', KNOWN.atLamp))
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

test('a can and a case touch nothing on their whole way', { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, 'films')
  await carryItem(page, 'a can')
  await carryItem(page, 'a case', true)
})

test('each cartridge and the leaflet touch nothing on their whole way', { tag: NIGHTLY }, async ({ page }) => {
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
  const names = await cartridges.evaluateAll((all) => all.map((each) => each.getAttribute('data-card') ?? ''))
  expect(names.length).toBeGreaterThan(8)
  for (const name of names) {
    await expectSolid(page, `the cartridge ${name}`, async () => {
      await page.locator(`.friends-set [data-card="${name}"]`).press('Enter')
      await expect(inHand).toHaveCount(1)
      await rest(page)
      await goBack()
    })
  }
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
