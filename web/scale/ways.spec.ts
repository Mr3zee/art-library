import { expect, type Locator, type Page } from '@playwright/test'
import { callTrolley, deliveryCard, openSlip, orderList, placeAll, slipWord } from './deliveries.ts'
import { removeShelves } from '../catalog/drives.ts'
import { crossedLine, crossOut, editOf, writeAgain } from './card.ts'
import { announced, expectStill, item, labelOf, moveShelf, NIGHTLY, objectOf, open, openBook, openWithoutScene, pass, places, press, rest, rowOf, slip, START_LIMIT, test } from './room.ts'
import { expectSolid } from './watch.ts'
import { findCrowded, LEAST_SIZE, readSizes } from './words.ts'

/** The three ways back without a time limit: the ring of old labels, the cut ribbons, and the tag "As it was" (docs/ways-back.md). */

const RING = '[data-object="old-labels"]'
const fan = (page: Page) => page.getByRole('dialog', { name: 'Old labels' })
const word = (page: Page, name: string) => fan(page).getByRole('button', { name, exact: true })
const shelf = (page: Page, name: string, books: number) => page.getByRole('region', { name: `${name}, ${String(books)} book${books === 1 ? '' : 's'}`, exact: true })

/** Takes a shelf away with the keyboard, so the shelf can be out of the view. @param label the name of its item @param target the first shelf without a name */
async function removeLabel(page: Page, label: string, target?: string) {
  await page.locator(`[data-object="${label}"]`).press('Enter')
  await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
  const targets = page.locator('.targets').getByRole('button')
  await (target === undefined ? targets.first() : targets.filter({ hasText: target })).press('Enter')
  await expect(page.locator('.label-editor')).toHaveCount(0)
}

const removeShelf = async (page: Page, name: string, target: string) => removeLabel(page, await labelOf(page, name), target)

/** Carries a book to another shelf with the keyboard. */
async function carry(page: Page, title: string, steps: readonly string[], place: string | RegExp) {
  await item(page, title).focus()
  await page.keyboard.press('Space')
  await expect(announced(page)).toContainText(`${title} over`)
  for (const step of steps) await page.keyboard.press(step)
  await expect(announced(page)).toContainText(place)
  await page.keyboard.press('Space')
  await rest(page)
}

async function openRing(page: Page, papers = '[role="dialog"]') {
  await rest(page)
  await page.locator(RING).press('Enter')
  // The newest label hangs lowest.
  await expect(page.locator(papers).locator('button.old-label').last()).toBeFocused()
  await rest(page)
}

const shelvesOf = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.mirror section:not([data-group])')].map((each) => each.getAttribute('aria-label')?.split(',')[0]))

test('a removed shelf leaves its label on the ring, and it comes back with its books at their places', async ({ page }) => {
  await open(page, 0)
  await expect(page.locator(RING)).toHaveCount(0)
  const before = await places(page)
  await press(page, await labelOf(page, 'Ideas'))
  await page.getByRole('button', { name: 'Take the shelf away' }).click()
  await page.locator('.targets').getByRole('button', { name: 'Other worlds' }).click()
  await expect(announced(page)).toHaveText('Ideas hangs on the ring of old labels.')
  await expect(shelf(page, 'Other worlds', 20)).toHaveCount(1)
  await rest(page)
  await expect(page.locator(RING)).toHaveAccessibleName('Ring with 1 old label')
  await expect(slip(page)).toHaveCount(0)
  await expectStill(page)

  await press(page, 'old-labels')
  await expect(fan(page).getByRole('button', { name: 'Ideas, 8 books' })).toBeFocused()
  await rest(page)
  await expectStill(page)
  await word(page, 'Hang it up again').click()
  await expect(shelf(page, 'Ideas', 8)).toHaveCount(1)
  await expect(announced(page)).toHaveText('Ideas is back in the bookcase.')
  await rest(page)
  expect(await places(page)).toEqual(before)
  await expect(page.locator(RING)).toHaveCount(0)
  await expect(page.locator('[data-object^="label "]:focus')).toContainText('Ideas')
})

test('a book that the user moved since the removal stays at its new place', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Ideas', 'Other worlds')
  await rest(page)
  const from = await rowOf(page, 'Cosmos')
  expect(from).toContain('Other worlds')
  await carry(page, 'Cosmos', ['ArrowDown', 'ArrowDown'], 'Cosmos over Classics')
  expect(await rowOf(page, 'Cosmos')).toContain('Classics')
  await openRing(page)
  await expect(fan(page).getByRole('button', { name: 'Ideas, 7 books' })).toHaveCount(1)
  await word(page, 'Hang it up again').click()
  await expect(shelf(page, 'Ideas', 7)).toHaveCount(1)
  expect(await rowOf(page, 'Cosmos')).toContain('Classics')
})

test('an old label goes away for good in two steps, and the first one can be taken back', async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Ideas', 'Other worlds')
  await removeShelf(page, 'Classics', 'Other worlds')
  await openRing(page)
  const all = fan(page).locator('button.old-label')
  await expect(all).toHaveCount(2)
  await expect(all.last()).toHaveAccessibleName('Classics, 14 books')
  await word(page, 'Throw it away').click()
  await expect(fan(page).locator('.label-tag p')).toHaveText('Classics can’t come back after this. Its books stay where they are.')
  await page.keyboard.press('Escape')
  await expect(word(page, 'Hang it up again')).toBeVisible()
  await expect(all).toHaveCount(2)
  await word(page, 'Throw it away').click()
  await word(page, 'Tear it up').click()
  await expect(all).toHaveCount(1)
  await expect(announced(page)).toHaveText('The label Classics is gone.')
  await rest(page)
  expect(await page.evaluate(() => window.room.engine.objects.oldLabels.fallen.length)).toBe(0)
  await expect(shelf(page, 'Other worlds', 34)).toHaveCount(1)

  await word(page, 'Throw it away').click()
  await word(page, 'Tear it up').click()
  await expect(page.locator('.old-labels')).toHaveCount(0)
  await expect(page.locator(RING)).toHaveCount(0)
  await expectStill(page)
})

/** A label moves up to 7 mm in a frame of a screen, and a frame of the test can have three of them. Into its case it is 80 mm. */
const LONGEST_MM = 25

test('each label slides into its case, and for the second one the ring stays on its hook and a new case comes down to it', async ({ page }) => {
  await open(page, 0)
  await page.evaluate(() => {
    const body = window.room.engine.objects.oldLabels
    const { onMove } = body
    interface Case { strip: typeof body.group; isHung: boolean; out: { value: number }; comes: { value: number } }
    const moments: { ring: number; coming: number; sliding: number; places: number[][] }[] = []
    Object.assign(window, { moments })
    body.onMove = () => {
      const cases = Reflect.get(body, 'cases') as Case[]
      const place = (thing: typeof body.group) => {
        thing.updateWorldMatrix(true, false)
        return thing.matrixWorld.elements.slice(12, 15)
      }
      const moving = cases.filter(({ strip, out }) => strip.visible && out.value > 0 && out.value < 1)
      moments.push({
        ring: place(Reflect.get(body, 'ringMesh') as typeof body.group)[1] ?? 0,
        coming: cases.filter(({ isHung, comes }) => isHung && comes.value < 1).length,
        sliding: moving.length,
        places: moving.map(({ strip }) => place(strip)),
      })
      onMove()
    }
  })
  const take = () => page.evaluate(() => (window as unknown as { moments: { ring: number; coming: number; sliding: number; places: number[][] }[] }).moments.splice(0))
  /** The longest step of a label on its way into its case, in millimeters. */
  const longest = (moments: Awaited<ReturnType<typeof take>>) => Math.max(...moments.slice(1).map(({ places: [now] }, index) => {
    const last = moments[index]?.places[0]
    return now && last ? Math.hypot(...now.map((value, axis) => value - (last[axis] ?? 0))) : 0
  }))
  await removeShelf(page, 'Ideas', 'Other worlds')
  await rest(page)
  const first = await take()
  // A label that is suddenly in its case has no such moment.
  expect(first.filter(({ sliding }) => sliding === 1).length).toBeGreaterThan(20)
  expect(longest(first)).toBeLessThan(LONGEST_MM)
  await removeShelf(page, 'Classics', 'Other worlds')
  await rest(page)
  const second = await take()
  expect(second.filter(({ sliding }) => sliding === 1).length).toBeGreaterThan(20)
  expect(longest(second)).toBeLessThan(LONGEST_MM)
  expect(second.filter(({ coming }) => coming === 1).length).toBeGreaterThan(20)
  // The case hangs on the ring before its label goes in.
  expect(second.filter(({ coming, sliding }) => coming > 0 && sliding > 0)).toEqual([])
  const heights = second.map(({ ring }) => ring)
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(3)
  expect(await page.evaluate(() => window.room.engine.objects.oldLabels.order.length)).toBe(2)
})

test('a torn part never goes up again', async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Ideas', 'Other worlds')
  await removeShelf(page, 'Classics', 'Other worlds')
  await openRing(page)
  await word(page, 'Throw it away').click()
  await rest(page)
  await page.evaluate(() => {
    const body = window.room.engine.objects.oldLabels
    const { onMove } = body
    const heights: number[] = []
    Object.assign(window, { heights })
    body.onMove = () => {
      const [part] = body.fallen
      if (part) heights.push(part.reduce((sum, { y }) => sum + y, 0) / part.length)
      onMove()
    }
  })
  await word(page, 'Tear it up').click()
  await rest(page)
  const heights = await page.evaluate(() => (window as unknown as { heights: number[] }).heights)
  expect(heights.length).toBeGreaterThan(5)
  const rises = heights.map((height, index) => height - Math.min(...heights.slice(0, index + 1)))
  // The part turns a little while it falls, so its middle isn't exactly the middle of its outline.
  expect(Math.max(...rises)).toBeLessThan(1)
})

test('the ring of the film room speaks of titles and of the cabinet', async ({ page }) => {
  await page.goto('/?room=films')
  await page.waitForFunction(() => 'room' in window, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await removeLabel(page, await labelOf(page, 'Long evenings'))
  await openRing(page)
  await expect(fan(page).locator('button.old-label')).toHaveAccessibleName(/^Long evenings, \d+ titles$/)
  const title = fan(page).locator('.label-tag strong')
  await expect(title).toHaveText(/^Long evenings, \d+ titles$/)
  await expect(fan(page).locator('.label-tag p')).toHaveText('Long evenings comes back with its titles, but not with the ones that you moved since.')
  await word(page, 'Throw it away').click()
  await expect(fan(page).locator('.label-tag p')).toHaveText('Long evenings can’t come back after this. Its titles stay where they are.')
  await word(page, 'Keep it').click()
  await word(page, 'Hang it up again').click()
  await expect(announced(page)).toHaveText('Long evenings is back in the cabinet.')
  await expect(page.locator(RING)).toHaveCount(0)
})

test('the count comes after the name, also for a name from right to left', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await press(page, await labelOf(page, 'Ideas'))
  await page.getByRole('textbox').fill('ספרים')
  await page.keyboard.press('Enter')
  await expect(page.locator('.label-editor')).toHaveCount(0)
  await rest(page)
  await removeShelf(page, 'ספרים', 'Other worlds')
  await openRing(page)
  const [name, count] = await fan(page).locator('.label-tag strong').evaluate((title) => {
    const text = title.firstChild as Text
    return [/[\u0590-\u05ff]+/, /\d+/].map((part) => {
      const range = document.createRange()
      const { index = 0, 0: found = '' } = part.exec(text.data) ?? {}
      range.setStart(text, index)
      range.setEnd(text, index + found.length)
      return range.getBoundingClientRect().left
    })
  })
  expect(count).toBeGreaterThan(name ?? Infinity)
})

test('the ring has space for 10 labels, and the label of the next shelf says what to do', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  // The first shelf gets all books. The items of the labels have the order of the shelves.
  const books = await page.locator('.mirror section').evaluateAll((all) => all.map((each) => each.querySelectorAll('[data-item]').length))
  const labels = (await page.locator('[data-object^="label "]').evaluateAll((all) => all.map((each) => each.getAttribute('data-object') ?? ''))).filter((_, index) => index > 0 && books[index])
  expect(labels.length).toBeGreaterThan(10)
  for (const label of labels.slice(0, 10)) await removeLabel(page, label)
  await rest(page)
  await expect(page.locator(RING)).toHaveAccessibleName('Ring with 10 old labels')
  await page.locator(`[data-object="${labels[10] ?? ''}"]`).press('Enter')
  await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
  await expect(page.locator('#label-note')).toHaveText('The ring is full. Throw an old label away first.')
  await expect(page.locator('.targets')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await openRing(page)
  await expect(fan(page).locator('button.old-label')).toHaveCount(10)
  await word(page, 'Throw it away').click()
  await word(page, 'Tear it up').click()
  await expect(fan(page).locator('button.old-label')).toHaveCount(9)
})

test('the hand pulls the newest label from the ring to a place in the bookcase', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Ideas', 'Classics')
  await rest(page)
  const from = await objectOf(page, 'old-labels')
  const to = await objectOf(page, await labelOf(page, 'Other worlds'))
  await expectSolid(page, 'a label from the ring to the first place', async () => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x - 40, from.y - 20, { steps: 4 })
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
    await expect(shelf(page, 'Ideas', 8)).toHaveCount(1)
  })
  expect(await shelvesOf(page)).toEqual(['Ideas', 'Other worlds', 'Classics', 'Wishlist wheel'])
  await expect(page.locator(RING)).toHaveCount(0)
})

test('a label from the hand waits in front of the doors until they are open', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Classics', 'Other worlds')
  await removeShelf(page, 'Ideas', 'Other worlds')
  await rest(page)
  for (const [name, books] of [['Ideas', 8], ['Classics', 14]] as const) {
    const from = await objectOf(page, 'old-labels')
    const to = await page.evaluate(() => {
      const { engine } = window.room
      const { bays, opening } = engine.room
      const last = bays[bays.length - 1]
      const { x, y } = engine.project(((last?.left ?? 0) + (last?.right ?? 0)) / 2, (opening.top + opening.bottom) / 2, 0)
      return { x, y }
    })
    await expectSolid(page, `${name} from the ring to the doors`, async () => {
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(from.x - 40, from.y - 20, { steps: 4 })
      await page.mouse.move(to.x, to.y, { steps: 8 })
      // A label that the hand lets go at once is still at the wall.
      await pass(page, 900)
      await page.mouse.up()
      await expect(shelf(page, name, books)).toHaveCount(1)
    })
  }
})

test('a label that the hand lets go beside the bookcase goes back to the ring', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Ideas', 'Classics')
  await rest(page)
  const from = await objectOf(page, 'old-labels')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 20, from.y - 60, { steps: 6 })
  await page.mouse.up()
  await expectStill(page)
  await expect(page.locator(RING)).toHaveCount(1)
  await expect(fan(page)).toHaveCount(0)
  expect(await objectOf(page, 'old-labels')).toEqual(from)
})

test('the label touches nothing on its way to the ring and back, with books in the cart and with the duster out', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await expectSolid(page, 'the first label goes to the ring', () => removeShelf(page, 'Ideas', 'Other worlds'))
  await expectSolid(page, 'the second label goes to the ring', () => removeShelf(page, 'Classics', 'Other worlds'))
  await expectSolid(page, 'the reader goes near to the ring and back', async () => {
    await openRing(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('.old-labels')).toHaveCount(0)
  })
  await expectSolid(page, 'a label is torn', async () => {
    await openRing(page)
    await word(page, 'Throw it away').click()
    await word(page, 'Tear it up').click()
    await rest(page)
  })
  await expectSolid(page, 'the duster comes while the reader leaves the ring', async () => {
    await page.locator('[data-object="duster"]').press('Enter')
    await expect(page.locator('.old-labels')).toHaveCount(0)
    await rest(page)
    await page.keyboard.press('Escape')
  })
  await expectSolid(page, 'a shelf comes back', async () => {
    await openRing(page)
    await word(page, 'Hang it up again').click()
    await expect(shelf(page, 'Ideas', 8)).toHaveCount(1)
  })
})

test.describe('with a clock that the test holds', () => {
  test.use({ clock: 'counted' })
  test('a label whose shelf is taken away at once comes to the reader first, and goes to the ring without a jump', { tag: NIGHTLY }, async ({ page }) => {
    for (const frames of [2, 4, 5, 6, 7, 10, 16]) {
      await open(page, 0)
      const label = await labelOf(page, 'Ideas')
      await page.evaluate(() => {
        window.holdClock(true)
        window.room.watchCollisions()
      })
      await page.locator(`[data-object="${label}"]`).press('Enter')
      for (let frame = 0; frame < frames; frame++) await page.evaluate(() => window.stepClock())
      await page.getByRole('button', { name: 'Take the shelf away' }).press('Enter')
      await page.locator('.targets').getByRole('button', { name: 'Other worlds' }).press('Enter')
      /** The way of the label to the side in each frame in which it is behind the fronts of the furniture, in millimeters. In front of them, it flies. */
      const { count, longest } = await page.evaluate(async () => {
        const place = () => window.room.engine.papers.all.find(({ element }) => element.matches('.label-editor'))?.group.position.clone()
        const steps: number[] = []
        let count = 0
        let last = place()
        for (let frame = 0; frame < 200 && last; frame++) {
          await window.stepClock()
          const now = place()
          if (now) count++
          if (now && Math.min(now.z, last.z) < 0) steps.push(Math.abs(now.x - last.x))
          last = now
        }
        window.holdClock(false)
        return { count, longest: Math.max(0, ...steps) }
      })
      await rest(page)
      // From the shelf to the ring, it is 800 mm.
      expect.soft(count, `the frames of the way after ${String(frames)} frames`).toBeGreaterThan(20)
      expect.soft(longest, `the longest step after ${String(frames)} frames`).toBeLessThan(100)
      expect.soft(await page.evaluate(() => window.room.stopCollisions()?.collisions.map(({ first, second, depth }) => `${first} | ${second}: ${depth.toFixed(1)} mm`)), `after ${String(frames)} frames`).toEqual([])
      await expect(page.locator(RING)).toHaveCount(1)
    }
  })
})

test('the keyboard does all steps with the old labels', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Ideas', 'Other worlds')
  await removeShelf(page, 'Classics', 'Other worlds')
  await openRing(page)
  await expect(fan(page).getByRole('button', { name: 'Classics, 14 books' })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(fan(page).getByRole('button', { name: 'Ideas, 8 books' })).toBeFocused()
  await expect(fan(page).getByRole('button', { name: 'Ideas, 8 books' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page.locator('.old-labels')).toHaveCount(0)
  await expect(page.locator(RING)).toBeFocused()
  await page.keyboard.press('Enter')
  await rest(page)
  await page.keyboard.press('ArrowUp')
  // The words come back when the card is about the other label.
  await rest(page)
  await word(page, 'Hang it up again').press('Enter')
  await expect(shelf(page, 'Ideas', 8)).toHaveCount(1)
  await expect(page.locator(RING)).toHaveAccessibleName('Ring with 1 old label')
})

test('the ring with its labels needs no texture, no light, and no frame at rest', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const read = () => page.evaluate(() => {
    const { renderer } = window.room.engine
    return { textures: renderer.info.memory.textures, programs: renderer.info.programs?.length }
  })
  const before = await read()
  await removeShelf(page, 'Ideas', 'Other worlds')
  await removeShelf(page, 'Classics', 'Other worlds')
  await expectStill(page)
  expect(await read()).toEqual(before)
  // The brass, and all papers with their strings.
  expect(await page.evaluate(() => {
    let drawings = 0
    window.room.engine.objects.oldLabels.group.traverseVisible((object) => {
      if ('isMesh' in object) drawings++
    })
    return drawings
  })).toBe(2)
})

test('the ring isn’t in front of the spare label holder, and nothing is in front of the ring', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Ideas', 'Other worlds')
  await rest(page)
  expect(await page.evaluate(() => [window.room.coversOf('spareLabel'), window.room.coversOf('oldLabels')])).toEqual([[], []])
})

/** The windows of the check below: usual ones, a low one, a small one, a phone, and a tall one with three boards. */
const WINDOWS = [[1440, 900], [1920, 1080], [1150, 650], [1000, 760], [390, 844], [1150, 1200]] as const

// In the room of the films, the wall below the hook is only high enough for the upper five. On a phone, the post of the wheel there hides 3 px of the metal end
// of the spare label, because the wall has no more space (`films-old-labels` in docs/visual-audit.md).
for (const [room, count, windows] of [['books', 10, WINDOWS], ['films', 5, WINDOWS.filter(([width]) => width > 390)]] as const) {
  test(`in the room of the ${room}, nothing is in front of ${String(count)} old labels or of the spare label, in each window`, { tag: NIGHTLY }, async ({ page }) => {
    await page.goto(`/?books=300${room === 'films' ? '&room=films' : ''}`)
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await rest(page)
    for (let index = 0; index < count; index++) {
      await removeShelves(1)(page)
      await rest(page)
    }
    await expect(page.locator(RING)).toHaveAccessibleName(`Ring with ${String(count)} old labels`)
    for (const [width, height] of windows) {
      await page.setViewportSize({ width, height })
      await rest(page)
      // A narrow window goes to the wall between the bookcase and the wheel.
      await page.evaluate(() => {
        const { rig, room } = window.room.engine
        rig.reveal(room.opening.right, room.cart.left)
      })
      await rest(page)
      const { covers, air } = await page.evaluate(() => {
        const { engine } = window.room
        const { oldLabels, crate } = engine.objects
        /** The upper and the lower end of an object in the window, in pixels. */
        const endsOf = (group: typeof crate.group) => {
          const ends = { top: Infinity, bottom: -Infinity }
          group.updateWorldMatrix(true, true)
          group.traverseVisible((object) => {
            if (!('isMesh' in object)) return
            const { position } = (object as unknown as { geometry: { attributes: { position?: { count: number; getX: (at: number) => number; getY: (at: number) => number; getZ: (at: number) => number } } } }).geometry.attributes
            const point = object.position.clone()
            for (let at = 0; at < (position?.count ?? 0); at++) {
              point.set(position?.getX(at) ?? 0, position?.getY(at) ?? 0, position?.getZ(at) ?? 0).applyMatrix4(object.matrixWorld)
              const { y } = engine.project(point.x, point.y, point.z)
              ends.top = Math.min(ends.top, y)
              ends.bottom = Math.max(ends.bottom, y)
            }
          })
          return ends
        }
        // The string of the spare label hangs on its nail, and the nail is a part of the brass of the ring.
        const spare = window.room.coversOf('spareLabel').filter((cover) => cover !== 'the ring, the hook, and the nail at 0.5, 0.94')
        return { covers: [spare, window.room.coversOf('oldLabels')], air: endsOf(crate.group).top - endsOf(oldLabels.group).bottom }
      })
      const size = `${String(width)} × ${String(height)}`
      if (process.env['BUDGET_LOG']) console.log(room, size, air.toFixed(1), JSON.stringify(covers))
      expect.soft(covers, size).toEqual([[], []])
      expect.soft(air, `${size}: the air between the lowest label and the crate`).toBeGreaterThan(0)
    }
  })
}

test('with reduced motion, each step works, and all books are at their places after it', { tag: NIGHTLY }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, 0)
  const findStopped = () => page.evaluate(() => {
    const { boards, actors } = window.room.engine.field as unknown as { boards: { of: (id: string) => { x: number } | undefined }; actors: Map<string, { x: { value: number }; place: { x: number; book: { title: string } } }> }
    return [...actors.entries()].filter(([id, { x }]) => Math.abs(x.value - (boards.of(id)?.x ?? NaN)) > 0.5).map(([, { place }]) => place.book.title)
  })
  await removeShelf(page, 'Ideas', 'Other worlds')
  await removeShelf(page, 'Classics', 'Other worlds')
  await rest(page)
  expect(await findStopped()).toEqual([])
  await openRing(page)
  await word(page, 'Throw it away').click()
  await word(page, 'Tear it up').click()
  await expect(fan(page).locator('button.old-label')).toHaveCount(1)
  await word(page, 'Hang it up again').click()
  await expect(shelf(page, 'Ideas', 8)).toHaveCount(1)
  await rest(page)
  expect(await findStopped()).toEqual([])
  const { card } = await openRibbons(page, 'Dune')
  await card.getByRole('button', { name: 'Change the ribbon Lent out' }).click()
  await card.getByRole('button', { name: 'Cut it off' }).click()
  await card.getByRole('button', { name: 'Read', exact: true }).click()
  await card.getByRole('button', { name: 'Sew the ribbon Lent out on again' }).click()
  await expect(card.getByRole('button', { name: /^Cut ribbon/ })).toHaveCount(0)
  await expectStill(page)
})

test('without WebGL, the ring and the cut ribbons are lists with the same words', { tag: NIGHTLY }, async ({ page }) => {
  await openWithoutScene(page)
  await removeShelf(page, 'Ideas', 'Other worlds')
  await removeShelf(page, 'Classics', 'Other worlds')
  await page.getByRole('button', { name: 'Ring with 2 old labels' }).click()
  await word(page, 'Throw it away').click()
  await word(page, 'Tear it up').click()
  await word(page, 'Hang it up again').click()
  await expect(shelf(page, 'Ideas', 8)).toHaveCount(1)
  await item(page, 'Dune').click()
  await page.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('button', { name: 'Change the ribbon Lent out' }).click()
  await page.getByRole('button', { name: 'Cut it off' }).click()
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await page.getByRole('button', { name: 'Sew the ribbon Lent out on again' }).click()
  await expect(page.getByRole('button', { name: 'Change the ribbon Lent out' })).toBeVisible()
})

/** Opens the card with the ribbons. */
async function openRibbons(page: Page, title: string): Promise<{ book: Locator; card: Locator }> {
  const book = await openBook(page, title)
  await book.getByRole('button', { name: /^Status/ }).click()
  await rest(page)
  return { book, card: page.locator('.ribbon-card') }
}

test('a cut ribbon stays on the card, and the books get it back when the user sews it on', async ({ page }) => {
  await open(page, 0)
  const { book, card } = await openRibbons(page, 'Dune')
  await card.getByRole('button', { name: 'Change the ribbon Lent out' }).click()
  await card.getByRole('button', { name: 'Cut it off' }).click()
  await card.getByRole('button', { name: 'Postponed', exact: true }).click()
  const cut = card.getByRole('button', { name: 'Cut ribbon Lent out, 2 books' })
  await expect(cut).toBeVisible()
  await expect(slip(page)).toHaveCount(0)
  await expectStill(page)
  await card.getByRole('button', { name: 'Sew the ribbon Lent out on again' }).click()
  await expect(cut).toHaveCount(0)
  await expect(card.locator('[aria-live]').first()).toHaveText('The ribbon Lent out is sewn on again.')
  await card.getByRole('button', { name: 'Change the ribbon Lent out' }).click()
  await card.getByRole('button', { name: 'Cut it off' }).click()
  await expect(page.locator('#ribbon-note')).toContainText('2 books have this ribbon.')
  await expect(book.getByRole('button', { name: /^Status/ })).toHaveCount(1)
})

test('a cut ribbon goes away for good in two steps', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const { card } = await openRibbons(page, 'Dune')
  await card.getByRole('button', { name: 'Change the ribbon Lent out' }).click()
  await card.getByRole('button', { name: 'Cut it off' }).click()
  await card.getByRole('button', { name: 'Read', exact: true }).click()
  const cut = card.getByRole('button', { name: /^Cut ribbon Lent out/ })
  await cut.click()
  await card.getByRole('button', { name: 'Throw it away', exact: true }).click()
  await expect(card.locator('footer p')).toHaveText('Lent out can’t come back after this. Its books keep the ribbons that they have now.')
  await page.keyboard.press('Escape')
  await expect(card.locator('footer p')).toHaveCount(0)
  await expect(cut).toHaveCount(1)
  await card.getByRole('button', { name: 'Throw it away', exact: true }).click()
  await card.getByRole('button', { name: 'Throw it away for good' }).click()
  await expect(cut).toHaveCount(0)
  await expect(card.getByRole('button', { name: 'New ribbon' })).toBeVisible()
  await expectStill(page)
})

const tags = (page: Page) => page.getByRole('menuitem')
const orderOf = (page: Page, name: string) =>
  page.evaluate((name) => [...document.querySelectorAll('.mirror section')].find((each) => each.getAttribute('aria-label')?.startsWith(name))?.textContent, name)

/** Lays the duster on the first shelf and uses the tag with this name. */
async function dust(page: Page, tag: string | RegExp) {
  await rest(page)
  await page.locator('[data-object="duster"]').press('Enter')
  await rest(page)
  await tags(page).filter({ hasText: tag }).press('Enter')
  await rest(page)
}

test('the tag "As it was" brings back the order by hand after two tidy-ups, and only then it is there', async ({ page }) => {
  await open(page, 0)
  await item(page, 'Dune').focus()
  const byHand = await orderOf(page, 'Other worlds')
  await page.locator('[data-object="duster"]').press('Enter')
  await rest(page)
  await expect(tags(page)).toHaveCount(5)
  await page.keyboard.press('Escape')
  await dust(page, 'Title')
  await dust(page, 'Author')
  expect(await orderOf(page, 'Other worlds')).not.toBe(byHand)
  await page.locator('[data-object="duster"]').press('Enter')
  await rest(page)
  await expect(tags(page)).toHaveCount(6)
  // The other shelf has the order of the user.
  await page.keyboard.press('ArrowDown')
  await expect(tags(page)).toHaveCount(5)
  await page.keyboard.press('ArrowUp')
  await expect(tags(page)).toHaveCount(6)
  await rest(page)
  await press(page, 'tag-5')
  await expect(announced(page)).toHaveText('Other worlds is as it was.')
  await rest(page)
  expect(await orderOf(page, 'Other worlds')).toBe(byHand)
  await page.locator('[data-object="duster"]').press('Enter')
  await expect(tags(page)).toHaveCount(5)
})

test('a book that the user moves on the shelf ends the way back to the old order', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await item(page, 'Dune').focus()
  await dust(page, 'Title')
  await carry(page, 'Hyperion', ['ArrowRight'], 'Hyperion over Other worlds')
  await page.locator('[data-object="duster"]').press('Enter')
  await expect(tags(page)).toHaveCount(5)
})

test('the duster comes back to the same depth after a tidy-up', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await item(page, 'Dune').focus()
  const depth = async () => {
    await page.locator('[data-object="duster"]').press('Enter')
    await rest(page)
    return page.evaluate(() => (window.room.engine.objects.duster as unknown as { z: { value: number } }).z.value)
  }
  const first = await depth()
  // The books of these orders pass in many lanes, so the duster goes far to the front during the sweep.
  for (const tag of [1, 2, 3]) {
    await tags(page).nth(tag).press('Enter')
    await rest(page)
    expect(await depth(), `after the tag ${String(tag)}`).toBeCloseTo(first, 0)
  }
})

/** The test language makes each text longer. The items and the parts of the papers have the same names in each language. */
for (const [width, height] of [[1150, 650], [820, 600]] as const) {
  test(`all words about old labels and cut ribbons have a place, ${String(width)}x${String(height)}`, { tag: NIGHTLY }, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/?language=test')
    await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
    await page.evaluate(() => document.fonts.ready)
    await rest(page)
    const look = async (name: string, papers: string) => {
      await rest(page)
      expect.soft(await findCrowded(page, papers), name).toEqual([])
      const sizes = await readSizes(page)
      expect(sizes.length, name).toBeGreaterThan(0)
      expect.soft(sizes.filter(({ size }) => size < LEAST_SIZE - 0.05), name).toEqual([])
    }
    const tag = page.locator('.label-tag')
    await page.locator('[data-object^="label "]').nth(1).press('Enter')
    await page.locator('.label-editor input').fill('Books for long evenings')
    await page.keyboard.press('Enter')
    await expect(page.locator('.label-editor')).toHaveCount(0)
    for (let count = 0; count < 2; count++) {
      await rest(page)
      await page.locator('[data-object^="label "]').nth(1).press('Enter')
      await tag.locator('button').last().press('Enter')
      await page.locator('.targets button').first().press('Enter')
      await expect(page.locator('.label-editor')).toHaveCount(0)
    }
    await openRing(page, '.old-labels')
    await look('the old labels', '.old-labels .old-label, .old-labels .label-tag')
    await page.locator('.old-labels .label-tag button').last().click()
    await look('a loose label', '.old-labels .label-tag')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(page.locator('.old-labels')).toHaveCount(0)
    await rest(page)

    await item(page, 'Dune').press('Enter')
    await expect(page.locator('.page')).toHaveCount(1)
    await rest(page)
    await page.locator('.page-ribbon').click()
    const card = page.locator('.ribbon-card')
    await look('the ribbons', '.ribbon-card')
    await card.locator('.ribbon-row .paper-word').first().click()
    await rest(page)
    await card.locator('footer .paper-word').last().click()
    await rest(page)
    await card.locator('.ribbon-pick').first().click()
    await expect(card.locator('[data-cut]')).toHaveCount(1)
    await look('a cut ribbon', '.ribbon-card')
    const parts = await card.locator('[data-cut]').evaluate((row) => [row, ...row.querySelectorAll('small, .paper-word')].map((part) => part.getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })))
    for (const { top, bottom } of parts.slice(1)) {
      expect(top).toBeGreaterThanOrEqual((parts[0]?.top ?? 0) - 1)
      expect(bottom).toBeLessThanOrEqual((parts[0]?.bottom ?? 0) + 1)
    }
    await card.locator('[data-cut] .ribbon-pick').click()
    await card.locator('footer .paper-word').first().click()
    await look('a ribbon that goes away', '.ribbon-card')
  })
}

const MATILDA = '9780142410370'
const DRACULA = '9780141439846'
const card = (page: Page) => page.locator('.catalog-card:not([inert])')
const order = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.mirror section:not([data-group])')].map((each) => [each.getAttribute('aria-label'), ...[...each.querySelectorAll('[data-item]')].map((book) => book.getAttribute('data-item'))]))

/** Removes a new book from the cart: there is no other way back for it. */
async function giveAway(page: Page, title: string) {
  await item(page, title).focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  await expect(announced(page)).toHaveText(`${title} is in the crate.`)
  await rest(page)
}

/** Each action that can be wrong, and its way back (docs/ways-back.md, section 2). After `back`, the shelves and the cart are as before. */
const actions: { name: string; prepare?: (page: Page) => Promise<void>; act: (page: Page) => Promise<void>; back: (page: Page) => Promise<void> }[] = [
  {
    name: 'a new book',
    act: async (page) => {
      await press(page, 'drawer-2')
      await page.getByLabel('ISBN, title, or author').fill(MATILDA)
      await card(page).getByRole('button', { name: 'On the wishlist wheel' }).click()
      await expect(announced(page)).toHaveText('On the wishlist wheel: Matilda')
    },
    back: (page) => giveAway(page, 'Matilda'),
  },
  {
    name: 'a list of new books',
    act: async (page) => {
      await orderList(page, [MATILDA, DRACULA])
      await callTrolley(page)
      await placeAll(page, 2)
      await expect(announced(page)).toHaveText('2 books are on the wishlist wheel.')
    },
    back: async (page) => {
      await openSlip(page)
      await slipWord(page, 'Bring them back').click()
      await page.waitForFunction(() => window.room.engine.field.waiting.length === 2)
      await rest(page)
      await openSlip(page)
      await slipWord(page, 'Send it back').click()
      await slipWord(page, 'Really send it back?').click()
      await expect(deliveryCard(page)).toHaveCount(0)
      await rest(page)
    },
  },
  {
    name: 'a moved book',
    act: async (page) => {
      await carry(page, 'Dune', ['ArrowRight'], 'Dune over')
      await expect(announced(page)).toHaveText(/^Dune is on Other worlds, position 2 of 12\. It was on Other worlds, position 1 of 12\.$/)
    },
    back: (page) => carry(page, 'Dune', ['ArrowLeft'], 'Dune over'),
  },
  {
    name: 'a shelf that the hand moved',
    act: async (page) => {
      await moveShelf(page, 'Classics', 'Other worlds')
      await expect(announced(page)).toHaveText('Classics is now the first shelf. It was after Other worlds.')
    },
    back: async (page) => {
      await moveShelf(page, 'Classics', 'Other worlds')
      await expect(announced(page)).toHaveText('Classics is now after Other worlds. It was the first shelf.')
    },
  },
  {
    name: 'a shelf that the keyboard moved',
    act: async (page) => {
      await page.locator(`[data-object="${await labelOf(page, 'Ideas')}"]`).press('Enter')
      await page.getByRole('button', { name: 'Move the shelf one place earlier' }).press('Enter')
      await expect(announced(page)).toHaveText('Ideas is now after Other worlds. It was after Classics.')
      await page.keyboard.press('Escape')
    },
    back: async (page) => {
      await page.locator(`[data-object="${await labelOf(page, 'Ideas')}"]`).press('Enter')
      await page.getByRole('button', { name: 'Move the shelf one place later' }).press('Enter')
      await expect(announced(page)).toHaveText('Ideas is now after Classics. It was after Other worlds.')
      await page.keyboard.press('Escape')
    },
  },
  {
    name: 'a tidy-up',
    prepare: (page) => item(page, 'Dune').focus(),
    act: (page) => dust(page, 'Title'),
    back: (page) => dust(page, 'As it was'),
  },
  {
    name: 'a removed shelf',
    act: (page) => removeShelf(page, 'Ideas', 'Other worlds'),
    back: async (page) => {
      await openRing(page)
      await word(page, 'Hang it up again').press('Enter')
    },
  },
  {
    name: 'a cut ribbon',
    act: async (page) => {
      const { card } = await openRibbons(page, 'Dune')
      await card.getByRole('button', { name: 'Change the ribbon Lent out' }).click()
      await card.getByRole('button', { name: 'Cut it off' }).click()
      await card.getByRole('button', { name: 'Read', exact: true }).click()
      await expect(card.getByRole('button', { name: /^Cut ribbon Lent out/ })).toHaveCount(1)
    },
    back: async (page) => {
      await page.getByRole('button', { name: 'Sew the ribbon Lent out on again' }).click()
      await expect(page.getByRole('button', { name: 'Change the ribbon Lent out' })).toHaveCount(1)
    },
  },
  {
    name: 'a crossed-out line',
    act: async (page) => {
      const book = await openBook(page, 'Foundation')
      await crossOut(book, '2016')
    },
    back: async (page) => {
      const book = page.getByRole('dialog', { name: 'Foundation' })
      await crossedLine(book).click()
      await writeAgain(book).click()
      await expect(editOf(book, '2016')).toHaveCount(1)
    },
  },
  {
    name: 'a book in the crate',
    act: (page) => giveAway(page, 'Dune'),
    back: async (page) => {
      await page.locator('[data-object^="crate-book "]').press('Enter')
      await page.locator('.crate-strip').getByRole('button', { name: /^Put it back/ }).press('Enter')
      await expect(page.locator('[data-object^="crate-book "]')).toHaveCount(0)
    },
  },
]

test.describe('with a clock that skips the wait', () => {
  test.use({ clock: 'counted' })
  for (const { name, prepare, act, back } of actions) {
    test(`nothing in the room has a time limit, and the way back works after a long time: ${name}`, { tag: NIGHTLY }, async ({ page }) => {
      await open(page, 0)
      await prepare?.(page)
      const before = await order(page)
      await act(page)
      await rest(page)
      /** The words on all papers, the objects, and the motions that the browser runs. */
      const read = () =>
        page.evaluate(() => ({
          papers: [...document.querySelectorAll<HTMLElement>('.paper:not([inert]), .page:not([inert])')].map((each) => each.textContent),
          objects: [...document.querySelectorAll('[data-object]')].map((each) => each.getAttribute('data-object')),
          motions: document.getAnimations().filter(({ playState }) => playState === 'running').length,
        }))
      // The last stroke of a pen can still dry. A countdown takes longer.
      await expect.poll(async () => (await read()).motions, { timeout: 3000 }).toBe(0)
      const seen = await read()
      await expect(slip(page)).toHaveCount(0)
      // An undo with a time limit would end in this time.
      await pass(page, 600_000)
      expect(await read()).toEqual(seen)
      await back(page)
      await rest(page)
      await expect.poll(() => order(page)).toEqual(before)
      await expect(slip(page)).toHaveCount(0)
    })
  }
})
