import { expect, type Page } from '@playwright/test'
import { crossedLine, crossOut, rubAll, rubOut, writeLine } from './card.ts'
import { MOTIONS } from './motions.ts'
import { BOOKS, labelOf, logDifference, MOST_DIFFERENT, MOST_VALUES, NIGHTLY, open, openBook, paintHidden, press, rest, restTexts, test } from './room.ts'

/**
 * The room keeps its picture between the frames and draws only the parts that changed, see `Picture.ts`. These tests compare it with a complete
 * new picture of the same moment. A larger difference than `MOST_DIFFERENT` is a part of the room that shows something old.
 */

interface Difference {
  frame: number
  count: number
  most: number
  place: { left: number; bottom: number; right: number; top: number }
}

/**
 * Compares each frame that the room draws, or only some of them.
 *
 * @param hasLateShadows the shadows come only in each third frame, as on a computer without a graphics card. It compares only these frames
 */
const compareFrames = (page: Page, every = 1, hasLateShadows = false) =>
  page.evaluate(({ every, hasLateShadows }) => {
    const { engine } = window.room
    const log = { frames: 0, checked: 0, differences: [] as Difference[] }
    Object.assign(window, { comparison: log })
    if (hasLateShadows) Object.assign(engine, { shadowEvery: 3 })
    const draw = engine.draw.bind(engine)
    engine.draw = () => {
      draw()
      if (++log.frames % every !== 0 || (hasLateShadows && engine.picture.keepsShadows)) return
      log.checked++
      const { count, most, place } = engine.comparePicture()
      if (count > 0) log.differences.push({ frame: log.frames, count, most, place })
    }
  }, { every, hasLateShadows })

const result = async (page: Page) => {
  const found = await page.evaluate(() => {
    const log = Reflect.get(window, 'comparison') as { frames: number; checked: number; differences: Difference[] }
    const { checked, differences } = log
    Object.assign(log, { frames: 0, checked: 0, differences: [] })
    return { checked, differences }
  })
  logDifference({ count: Math.max(0, ...found.differences.map(({ count }) => count)), most: Math.max(0, ...found.differences.map(({ most }) => most)) })
  return found
}

const tooLarge = ({ count, most }: Difference) => most > MOST_DIFFERENT || count > MOST_VALUES

/** The difference of the picture on the screen now from a new one. */
const differenceNow = (page: Page) =>
  page.evaluate(() => {
    const { count, most, place } = window.room.engine.comparePicture()
    return count === 0 ? 'none' : `${String(count)} values, ${String(most)} at most, at ${JSON.stringify(place)}`
  })

test('each frame of a scroll is the same as a complete new picture', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  await compareFrames(page)
  const scroll = MOTIONS.find(({ name }) => name === 'scroll')
  if (!scroll) throw new Error('There is no scroll.')
  for (let round = 0; round < 20; round++) {
    // Each round starts at another shelf.
    await page.evaluate((round) => { window.room.engine.travels.bookcase.goTo(round * 2) }, round)
    await rest(page)
    await scroll.prepare?.(page)
    await scroll.start(page)
    await rest(page)
    const { checked, differences } = await result(page)
    expect(checked).toBeGreaterThan(10)
    expect(differences.filter(tooLarge), `round ${String(round)}`).toEqual([])
  }
})

test('the frames of all motions are the same as complete new pictures', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, BOOKS, 'full')
  await compareFrames(page, 4)
  for (const motion of MOTIONS) {
    await motion.prepare?.(page)
    await rest(page)
    await result(page)
    await motion.start(page)
    await rest(page)
    expect((await result(page)).differences.filter(tooLarge), motion.name).toEqual([])
  }
})

test('each frame of the fall through the floor is the same as a complete new picture', async ({ page }) => {
  await open(page, 0, 6)
  await compareFrames(page)
  for (const pull of ['the first pull', 'the fall']) {
    await press(page, 'crate-ring')
    await rest(page)
    const { checked, differences } = await result(page)
    expect(checked, pull).toBeGreaterThan(10)
    expect(differences.filter(tooLarge), pull).toEqual([])
  }
  expect(await page.evaluate(() => window.room.books.filter(({ mode }) => mode === 'crate'))).toEqual([])
})

test('late shadows are complete when they come', async ({ page }) => {
  await open(page, 0, 6)
  await compareFrames(page, 1, true)
  for (const pull of ['the first pull', 'the fall']) {
    await press(page, 'crate-ring')
    await rest(page)
    const { checked, differences } = await result(page)
    expect(checked, pull).toBeGreaterThan(3)
    expect(differences.filter(tooLarge), pull).toEqual([])
  }
})

test('the rubber and its crumbs are complete in each frame', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await writeLine(book, 'May 2024', 9, 'Better the second time.')
  await crossOut(book, 'May 2024')
  await compareFrames(page)
  await crossedLine(book, 'read of May 2024').click()
  await rubOut(book).click()
  await expect(rubAll(book)).toBeVisible()
  await rest(page)
  await page.waitForTimeout(500)
  await rubAll(book).click()
  await expect(crossedLine(book)).toHaveCount(0)
  await rest(page)
  const { checked, differences } = await result(page)
  expect(checked).toBeGreaterThan(20)
  expect(differences.filter(tooLarge)).toEqual([])
})

test('a small motion draws only a small part of the picture', async ({ page }) => {
  await open(page)
  const most = await page.evaluate(async () => {
    const { engine } = window.room
    const shares: number[] = []
    const draw = engine.draw.bind(engine)
    engine.draw = () => {
      draw()
      shares.push(engine.picture.cost.share)
    }
    engine.objects.duster.hotspot.onHover?.(true)
    while (window.room.isMoving) await new Promise(requestAnimationFrame)
    engine.draw = draw
    return { frames: shares.length, share: Math.max(...shares) }
  })
  expect(most.frames).toBeGreaterThan(3)
  expect(most.share).toBeGreaterThan(0)
  expect(most.share).toBeLessThan(0.2)
})

test('the kept picture notices the pictures that go directly to the graphics card', async ({ page }) => {
  await open(page)
  await restTexts(page)
  // The fonts changed: the texts have the same places in the texture and look different.
  await page.evaluate(() => {
    const { engine } = window.room
    const { atlas } = engine
    const context = Reflect.get(atlas, 'context') as CanvasRenderingContext2D
    const fill = context.fillText.bind(context)
    context.fillText = (text, x, y) => { fill(text.replaceAll(/\p{L}/gu, 'X'), x, y) }
    atlas.repaint()
    atlas.paint(Infinity)
    engine.motor.redraw()
  })
  await rest(page)
  expect(await differenceNow(page), 'another text').toBe('none')
  await page.evaluate(() => {
    const { engine } = window.room
    engine.atlas.forget()
    engine.motor.redraw()
  })
  await rest(page)
  expect(await differenceNow(page), 'an empty texture').toBe('none')
})

/** The light of the feathers comes from the corners of the plumes. At most 12 of 255 were off, with about 1,000 of 8 million values off by more than 2. */
const MOST_FEATHER = 16
const MOST_FEATHER_VALUES = 2000

test('the feathers look as if each pixel had its own light', async ({ page }) => {
  await open(page)
  for (const lamp of ['on', 'off']) {
    if (lamp === 'off') {
      await press(page, 'lamp')
      await rest(page)
    }
    const { drawn, count, most } = await page.evaluate(() => window.room.compareFeathers())
    expect(drawn, `The lamp is ${lamp}, and the room has no feathers.`).toBeGreaterThan(1000)
    expect(most, `the largest difference with the lamp ${lamp}`).toBeLessThanOrEqual(MOST_FEATHER)
    expect(count, `the values that are off with the lamp ${lamp}`).toBeLessThanOrEqual(MOST_FEATHER_VALUES)
  }
})

test('a new text or a new cover of a hidden book changes nothing in the room', async ({ page }) => {
  await open(page)
  await restTexts(page)
  const { texts, covers } = await paintHidden(page)
  expect(texts).toBeGreaterThan(10)
  expect(covers).toBeGreaterThan(10)
  expect(await differenceNow(page)).toBe('none')
})

test('the light of the lamp and the size of the window draw a new picture', async ({ page }) => {
  await open(page)
  await restTexts(page)
  await press(page, 'lamp')
  await rest(page)
  expect(await differenceNow(page), 'the lamp').toBe('none')
  await page.setViewportSize({ width: 1240, height: 710 })
  await rest(page)
  expect(await differenceNow(page), 'the size').toBe('none')
})

test('no book shows above the bookcase while the shelves move', async ({ page }) => {
  await open(page)
  const lines = await page.evaluate(() => {
    const { engine, openings } = window.room
    const { travels, renderer, room } = engine
    const spring = Reflect.get(travels.bookcase, 'spring') as { jump: (position: number) => void }
    const onMove = Reflect.get(travels.bookcase, 'onMove') as () => void
    const ratio = renderer.getPixelRatio()
    const { left, right, top } = openings.bookcase
    const height = renderer.getContext().drawingBufferHeight
    const [x, y, width, tall] = [left * ratio, height - (top - 6) * ratio, (Math.min(right, 860) - left) * ratio, 50 * ratio].map(Math.floor) as [number, number, number, number]
    const wallAt = (position: number) => {
      spring.jump(position)
      onMove()
      return engine.takePicture().read(x, y, width, tall)
    }
    // The shadow of a shelf board can change a few pixels of the cornice. This test is about the books.
    engine.field.group.parent?.parent?.traverse((each) => { each.castShadow = false })
    const wall = wallAt(0)
    const seen: number[] = []
    // An edge of a book shows only in a few positions, about 20 mm in a row.
    for (let position = 7; position < room.row * 14; position += 14) if (wallAt(position).some((value, at) => Math.abs(value - (wall[at] ?? 0)) > 12)) seen.push(position)
    return seen
  })
  expect(lines).toEqual([])
})

test('the frames of the address book are the same as complete new pictures', { tag: NIGHTLY }, async ({ page }) => {
  await page.goto('/?friends=40&each=0&books=2000')
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await rest(page)
  await compareFrames(page)
  const word = (name: string) => page.locator('.friend-card:not([inert])').getByRole('button', { name, exact: true }).click()
  const steps = [
    ['the book comes', async () => { await press(page, 'address-book'); await page.waitForFunction(() => window.room.addressBook.isStill) }],
    ['a page turns', () => page.keyboard.press('ArrowRight')],
    ['a card comes', () => page.keyboard.press('Enter')],
    ['the card goes', () => page.keyboard.press('Escape')],
    ['the empty card comes', () => page.locator('.book-side:not([inert]) [data-card="empty"]').click()],
    ['the card turns over', async () => { await page.locator('.friend-card input').fill('zoe@b.example'); await word('Turn the card over') }],
    ['the card is sent', async () => { await word('Send the card'); await page.locator('.book-side:not([inert]) .book-card:not([data-empty])', { hasText: 'zoe@b.example' }).waitFor() }],
    ['the pencil card comes', () => page.keyboard.press('Enter')],
    ['the rubber comes', () => word('Rub it out')],
    ['the rubber takes the request away', () => word('Rub it all out')],
    ['the pages turn to the pocket', () => page.keyboard.press('Home')],
    ['a calling card comes', () => page.locator('.book-side:not([inert]) [data-card="calling"]').click()],
    ['the calling card goes', async () => { await word('Write a link'); await word('Put away') }],
    ['a card of the list comes', () => page.locator('.book-side:not([inert]) .stub').first().click()],
    ['the first pull', () => word('Tear it up')],
    ['the second pull', () => word('Tear the card')],
    ['the book goes', () => page.keyboard.press('Escape')],
  ] as const
  for (const [name, start] of steps) {
    await start()
    await rest(page)
    const { checked, differences } = await result(page)
    expect(checked, name).toBeGreaterThan(5)
    expect(differences.filter(tooLarge), name).toEqual([])
  }
})

test('the frames of the letters are the same as complete new pictures', { tag: NIGHTLY }, async ({ page }) => {
  await page.goto('/?friends=40&each=0&letters=3&books=2000')
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await rest(page)
  await compareFrames(page)
  const word = (name: string) => page.locator('.letter-text:not([inert])').getByRole('button', { name, exact: true }).click()
  const isGone = () => page.locator('.letter').waitFor({ state: 'detached' })
  const steps = [
    // The request for the friends draws a frame of its own before the fifth letter comes.
    ['a letter arrives', async () => { await page.evaluate(() => { window.room.requestFromMany(4); window.room.askForLetters() }); await page.waitForFunction(() => window.room.letters.standing.length === 5) }],
    ['a letter comes', () => press(page, 'letters')],
    ['the letter goes back', async () => { await page.keyboard.press('Escape'); await isGone() }],
    ['the next letter comes', () => press(page, 'letters')],
    ['the letter tears', async () => { await word('Decline'); await word('Tear the letter'); await isGone() }],
    ['one more letter comes', () => press(page, 'letters')],
    ['the letter becomes a card', async () => { await word('Accept'); await isGone() }],
    ['the address book goes', () => page.keyboard.press('Escape')],
  ] as const
  for (const [name, start] of steps) {
    await start()
    await rest(page)
    const { checked, differences } = await result(page)
    expect(checked, name).toBeGreaterThan(5)
    expect(differences.filter(tooLarge), name).toEqual([])
  }
})

test('the frames of the old labels and of a cut ribbon are the same as complete new pictures', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await compareFrames(page)
  const label = await labelOf(page, 'Ideas')
  const fan = page.getByRole('dialog', { name: 'Old labels' })
  const book = page.getByRole('dialog', { name: 'Dune' })
  const card = page.locator('.ribbon-card')
  const steps = [
    ['the label goes to the ring', async () => {
      await press(page, label)
      await page.getByRole('button', { name: 'Take the shelf away' }).click()
      await page.locator('.targets').getByRole('button', { name: 'Other worlds' }).click()
      await expect(page.locator('[data-object="old-labels"]')).toHaveCount(1)
    }],
    ['the ring opens', () => press(page, 'old-labels')],
    ['the label goes back', () => fan.getByRole('button', { name: 'Hang it up again' }).click()],
    ['the ribbons come', async () => {
      await openBook(page, 'Dune')
      await book.getByRole('button', { name: /^Status/ }).click()
    }],
    ['the ribbon is cut', async () => {
      await card.getByRole('button', { name: 'Change the ribbon Lent out' }).click()
      await card.getByRole('button', { name: 'Cut it off' }).click()
      await card.getByRole('button', { name: 'Postponed', exact: true }).click()
      await expect(card.getByRole('button', { name: 'Cut ribbon Lent out, 2 books' })).toBeVisible()
    }],
    ['the ribbon is sewn on', () => card.getByRole('button', { name: 'Sew the ribbon Lent out on again' }).click()],
  ] as const
  for (const [name, start] of steps) {
    await start()
    await rest(page)
    const { checked, differences } = await result(page)
    expect.soft(checked, name).toBeGreaterThan(5)
    expect.soft(differences.filter(tooLarge), name).toEqual([])
  }
})
