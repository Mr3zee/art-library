import { expect, type Locator, type Page } from '@playwright/test'
import { announced, expectStill, item, labelOf, NIGHTLY, objectOf, open, openBook, pass, places, press, rest, rowOf, slip, START_LIMIT, test } from './room.ts'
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
  await expect(page.locator(papers).locator('button.old-label').first()).toBeFocused()
  await rest(page)
}

const shelvesOf = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.mirror section')].map((each) => each.getAttribute('aria-label')?.split(',')[0]))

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
  await expect(all.first()).toHaveAccessibleName('Classics, 14 books')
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
  await expect(page.locator('[data-half]')).toHaveCount(0)
  await expect(shelf(page, 'Other worlds', 34)).toHaveCount(1)

  await word(page, 'Throw it away').click()
  await word(page, 'Tear it up').click()
  await expect(page.locator('.old-labels')).toHaveCount(0)
  await expect(page.locator(RING)).toHaveCount(0)
  await expectStill(page)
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
  expect(await shelvesOf(page)).toEqual(['Ideas', 'Other worlds', 'Classics', 'Wishlist cart'])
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
  await expectSolid(page, 'the ring comes to the reader and goes back', async () => {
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
  await expectSolid(page, 'the duster comes while the ring goes back', async () => {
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

test('the keyboard does all steps with the old labels', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Ideas', 'Other worlds')
  await removeShelf(page, 'Classics', 'Other worlds')
  await openRing(page)
  await expect(fan(page).getByRole('button', { name: 'Classics, 14 books' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(fan(page).getByRole('button', { name: 'Ideas, 8 books' })).toBeFocused()
  await expect(fan(page).getByRole('button', { name: 'Ideas, 8 books' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page.locator('.old-labels')).toHaveCount(0)
  await expect(page.locator(RING)).toBeFocused()
  await page.keyboard.press('Enter')
  await rest(page)
  await page.keyboard.press('ArrowDown')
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
  // The brass, the twine, and all labels together.
  expect(await page.evaluate(() => {
    let drawings = 0
    window.room.engine.objects.oldLabels.group.traverseVisible((object) => {
      if ('isMesh' in object) drawings++
    })
    return drawings
  })).toBe(3)
})

test('the ring isn’t in front of the spare label holder, and nothing is in front of the ring', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await removeShelf(page, 'Ideas', 'Other worlds')
  await rest(page)
  expect(await page.evaluate(() => [window.room.coversOf('spareLabel'), window.room.coversOf('oldLabels')])).toEqual([[], []])
})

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
  await page.addInitScript(() => {
    const getContext = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (this: HTMLCanvasElement, ...values: unknown[]) => unknown
    Reflect.set(HTMLCanvasElement.prototype, 'getContext', function (this: HTMLCanvasElement, type: string, ...values: unknown[]) {
      return type.startsWith('webgl') ? null : getContext.call(this, type, ...values)
    })
  })
  await page.goto('/')
  // Behind the start screen, the room takes no focus, so a key would go to the page.
  await expect(page.locator('main.world')).not.toHaveAttribute('inert')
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
    await card.getByRole('button', { name: 'Cut it off' }).click()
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
