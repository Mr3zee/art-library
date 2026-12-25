import { expect, type Locator, type Page } from '@playwright/test'
import { comparePictures } from './comparePictures.ts'
import { findPaleWords, turnLampOff } from './contrast.ts'
import { announced, expectStill, findProblems, logDifference, MOST_DIFFERENT, MOST_VALUES, NIGHTLY, openWithoutScene, rest, restTexts, slip, START_LIMIT, test } from './room.ts'
import { goTo, heading } from './visits.ts'
import { expectSolid } from './watch.ts'
import { findCrowded, LEAST_SIZE, readSizes } from './words.ts'

/** The label for friends on the card of an open film (docs/media-rooms.md, "The mark for friends on the open can"). */

const SHOWN = 'Label: “Friends see this film”. Turn it over to hide the film from friends.'
const HIDDEN = 'Label: “Only for me”. Turn it over to show the film to friends again.'
const FILM = 'The Lamplighter\'s Ninth Ledger'
/** The reader wrote this record by hand. */
const OWN_FILM = 'Our Summer at Pebble Quay'
const ON_TROLLEY = 'Thunder Is a Slow Translator'
const LONG_FILM = 'A Short History of the Long Corridor'

async function openRoom(page: Page, options = '') {
  await page.goto(`/?room=films&${options}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
}

const can = (page: Page, title: string) => page.locator('.mirror [data-item]', { hasText: title }).first()
const card = (page: Page) => page.locator('.film-page')
const label = (page: Page) => page.locator('.bookplate')
const print = (page: Page) => page.locator('.plate-side[data-up="true"] .plate-print')
const button = (page: Page, name: string | RegExp) => card(page).getByRole('button', { name, exact: true })
const plate = (page: Page) => page.evaluate(() => window.room.plate)
const isTurning = (page: Page) => page.waitForFunction(() => window.room.plate.isMoving)

async function openCan(page: Page, title: string) {
  await can(page, title).focus()
  await page.keyboard.press('Enter')
  await expect(card(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
}

async function closeCan(page: Page) {
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
  await rest(page)
}

async function openInCrate(page: Page, title: string) {
  await can(page, title).focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  await page.locator('[data-object^="crate-book "]').press('Enter')
  await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
  await expect(card(page)).toBeVisible()
}

/** The label lies on its card with this side up, and the elements show its print. */
async function expectSide(page: Page, isHidden: boolean) {
  await rest(page)
  await expect(label(page)).toHaveAccessibleName(isHidden ? HIDDEN : SHOWN)
  await expect(print(page)).toHaveText(isHidden ? 'Only for me' : 'Friends see this film')
  expect(await plate(page)).toEqual({ side: isHidden ? 1 : 0, isMoving: false, picture: 0 })
}

/** What the server has: the room asks it again, as when the reader comes back to this page. */
async function isHiddenOnServer(page: Page, title: string) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await rest(page)
  return page.evaluate((title) => {
    const { books, engine } = window.room
    return books.map(({ itemId }) => engine.field.bookOf(itemId)).find((film) => film?.title === title)?.isHidden
  }, title)
}

for (const [place, title] of [['shelf', FILM], ['trolley', ON_TROLLEY]] as const) {
  test(`a press on the label hides a film of the ${place} from friends, and the next press shows it again`, async ({ page }) => {
    await openRoom(page)
    await openCan(page, title)
    await expectSide(page, false)
    await label(page).click()
    await expect(announced(page)).toHaveText('The label says “Only for me” now.')
    await expectSide(page, true)
    expect(await isHiddenOnServer(page, title)).toBe(true)
    expect(await findProblems(page)).toEqual([])
    await closeCan(page)

    await openCan(page, title)
    await expectSide(page, true)
    await label(page).click()
    await expect(announced(page)).toHaveText('The label says “Friends see this film” now.')
    await expectSide(page, false)
    expect(await isHiddenOnServer(page, title)).toBe(false)
  })
}

test('the keyboard turns the label of a film over and back', async ({ page }) => {
  await openRoom(page)
  await openCan(page, FILM)
  for (let count = 0; count < 16 && !(await label(page).evaluate((element) => element === document.activeElement)); count++) await page.keyboard.press('Tab')
  await expect(label(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expectSide(page, true)
  await expect(label(page)).toBeFocused()
  await page.keyboard.press('Space')
  await expectSide(page, false)
  await expect(label(page)).toBeFocused()
})

test('a second press turns the label of a film back on its way, and it never jumps', async ({ page }) => {
  await openRoom(page)
  await openCan(page, FILM)
  const sides = await recordSides(page)
  await label(page).click()
  // The press comes in the same frame, because the frames of a test are faster than its commands.
  await page.waitForFunction(() => {
    const isHalf = window.room.plate.side > 0.3
    if (isHalf) document.querySelector<HTMLElement>('button.bookplate')?.click()
    return isHalf
  })
  await expectSide(page, false)
  const { most, step } = await sides()
  expect(most).toBeGreaterThan(0.3)
  expect(most).toBeLessThan(1)
  expect(step).toBeLessThan(0.2)
})

test('a refused label of a film turns back, and "Try again" turns it over', async ({ page }) => {
  await openRoom(page)
  await openCan(page, FILM)
  const sides = await recordSides(page)
  await page.evaluate(() => { window.room.failNextChange() })
  await label(page).click()
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await expectSide(page, false)
  const { most, step } = await sides()
  expect(most).toBeGreaterThan(0)
  expect(step).toBeLessThan(0.2)
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(slip(page)).toHaveCount(0)
  await expectSide(page, true)
})

/** Records the turns of the label. @returns the farthest side, and the largest step between two frames */
async function recordSides(page: Page) {
  await page.evaluate(() => {
    const { plate } = window.room.engine.pulled
    if (!plate) throw new Error('The can has no label.')
    const sides: number[] = []
    Object.assign(window, { sides })
    const { onChange } = plate
    plate.onChange = () => {
      sides.push(plate.progress)
      onChange()
    }
  })
  return async () => {
    const sides = await page.evaluate(() => Reflect.get(window, 'sides') as number[])
    return { most: Math.max(...sides), step: Math.max(...sides.slice(1).map((value, index) => Math.abs(value - (sides[index] ?? 0)))) }
  }
}

test('the label of a film goes through nothing while it turns, and the other papers and the can wait for it', async ({ page }) => {
  await openRoom(page)
  await openCan(page, FILM)
  /** The first frame in which the thing moves. The label must lie on its card there. */
  const turnsWhen = (what: 'status' | 'note' | 'lid') => page.evaluate((what) => new Promise<boolean>((resolve) => {
    const look = () => {
      const { plate, engine, note } = window.room
      const hasStarted = { status: document.querySelector('.ribbon-card') !== null, note: note.way > 0, lid: engine.pulled.openAngle < 0.99 }[what]
      if (hasStarted) resolve(plate.isMoving)
      else requestAnimationFrame(look)
    }
    look()
  }), what)
  await expectSolid(page, 'the label turns over and back', async () => {
    await label(page).click()
    await page.waitForFunction(() => window.room.plate.side > 0.4)
    await label(page).click()
  })
  // The stamp for "Digital" is directly below the label.
  await expectSolid(page, 'the label turns while the stamp prints a copy', async () => {
    await button(page, 'Digital').click()
    await label(page).click()
  })
  await expectSolid(page, 'the stamp comes while the label turns', async () => {
    await label(page).click()
    await isTurning(page)
    await button(page, '4K').click()
    await button(page, '4K').click()
  })
  await expectSolid(page, 'the private note waits', async () => {
    await label(page).click()
    await isTurning(page)
    await card(page).locator('.note-corner').click()
    expect.soft(await turnsWhen('note'), 'The label lies on its card when the note moves.').toBe(false)
    await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
  })
  await page.keyboard.press('Escape')
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
  await rest(page)
  await expectSolid(page, 'the status card waits', async () => {
    await label(page).click()
    await isTurning(page)
    await card(page).locator('.film-leader').click()
    expect.soft(await turnsWhen('status'), 'The label lies on its card when the status card moves.').toBe(false)
    await expect(page.getByRole('dialog', { name: 'Statuses' })).toBeVisible()
  })
  await page.keyboard.press('Escape')
  await rest(page)
  await expectSolid(page, 'the can waits, and then it shuts', async () => {
    await label(page).click()
    await isTurning(page)
    await page.keyboard.press('Escape')
    expect.soft(await turnsWhen('lid'), 'The label lies on its card when the lid moves.').toBe(false)
    await expect(card(page)).toHaveCount(0)
  })
})

test('a press on the head of the card doesn\'t turn the label, and a press on the label doesn\'t open the record', async ({ page }) => {
  await openRoom(page)
  await openCan(page, OWN_FILM)
  await label(page).click()
  await expectSide(page, true)
  await expect(page.locator('.catalog-card')).toHaveCount(0)
  await expect(card(page)).toHaveAttribute('data-ready', 'true')
  await card(page).locator('.film-box').first().click()
  await expect(page.locator('.catalog-card').first()).toBeVisible()
  await rest(page)
  expect(await isHiddenOnServer(page, OWN_FILM)).toBe(true)
})

test('in the crate, the label of a film shows its side and can\'t turn', async ({ page }) => {
  await openRoom(page)
  await openCan(page, FILM)
  await label(page).click()
  await expectSide(page, true)
  await closeCan(page)
  await openInCrate(page, FILM)
  await expect(card(page)).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await expect(page.getByRole('img', { name: 'Label: “Only for me”. It can’t turn while the film is in the crate.' })).toBeVisible()
  await expect(print(page)).toHaveText('Only for me')
  await expect(page.locator('button.bookplate')).toHaveCount(0)
  await label(page).click({ force: true })
  await rest(page)
  expect((await plate(page)).side).toBe(1)
})

test('the film room of a friend has no label and no word of it', async ({ page }) => {
  await openRoom(page, 'friends=1')
  await openCan(page, FILM)
  await label(page).click()
  await expectSide(page, true)
  await closeCan(page)
  await expect(can(page, FILM)).not.toContainText(/hidden|only for/i)
  await goTo(page, 'kim')
  await expect(heading(page, 'Kim')).toBeVisible()
  await rest(page)
  await expect(label(page)).toHaveCount(0)
  await expect(page.locator('.mirror')).not.toContainText(/Friends see this film|Only for me|\bLabel\b/)
  expect(await page.evaluate(() => window.room.engine.pulled.plate?.card.children.length)).toBe(0)
})

test('a hidden film has no sign on its tape', async ({ page }) => {
  await openRoom(page)
  const look = async () => {
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur() })
    await page.mouse.move(3, 3)
    await rest(page)
    return page.screenshot()
  }
  // The first change of a film draws the text of its tape again, for each change. So the film changes one time before the first picture.
  for (const isHidden of [true, false]) {
    await openCan(page, FILM)
    await label(page).click()
    await expectSide(page, isHidden)
    await closeCan(page)
  }
  const before = await look()
  await openCan(page, FILM)
  await label(page).click()
  await expectSide(page, true)
  await closeCan(page)
  const { count, most } = await comparePictures(page, before, await look())
  expect(count).toBeLessThanOrEqual(MOST_VALUES)
  expect(most).toBeLessThanOrEqual(MOST_DIFFERENT)
})

for (const light of ['day', 'night'] as const) {
  test(`the print of the label of a film is readable by ${light}`, async ({ page }) => {
    await openRoom(page)
    if (light === 'night') await turnLampOff(page)
    for (const [width, height] of [[1150, 650], [820, 600]] as const) {
      await page.setViewportSize({ width, height })
      await rest(page)
      await openCan(page, FILM)
      for (const isHidden of [true, false]) {
        await label(page).click()
        await expectSide(page, isHidden)
        const own = (await readSizes(page)).filter(({ text }) => /^(Friends see this film|Only for me)$/.test(text))
        expect(own).toHaveLength(1)
        expect(own[0]?.size).toBeGreaterThan(LEAST_SIZE - 0.05)
        expect(await findPaleWords(page, `the label, ${light}`)).toEqual([])
        expect(await findCrowded(page, '.plate-side[data-up="true"]')).toEqual([])
      }
      await closeCan(page)
    }
  })
}

/** The boxes of the words in the head of the card, and the box of the label. */
const readHead = (root: Locator) => root.evaluate((root) => {
  const boxOf = ({ left, top, right, bottom }: DOMRect) => ({ left, top, right, bottom })
  const words = [...root.querySelectorAll<HTMLElement>('.film-head :is(h2, small, span, button)')].map((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const [text, box] = [range.getBoundingClientRect(), element.getBoundingClientRect()]
    // A name that is too long ends with dots at the edge of its box.
    const [right, bottom] = element.matches('[data-clip]') ? [Math.min(text.right, box.right), Math.min(text.bottom, box.bottom)] : [text.right, text.bottom]
    return { text: element.textContent, left: text.left, top: text.top, right, bottom }
  })
  const side = (selector: string) => boxOf(root.querySelector(`.plate-side[data-up="true"] ${selector}`)?.getBoundingClientRect() ?? new DOMRect())
  return {
    words,
    label: boxOf(root.querySelector('.bookplate')?.getBoundingClientRect() ?? new DOMRect()),
    boxes: boxOf(root.querySelector('.film-print')?.getBoundingClientRect() ?? new DOMRect()),
    card: boxOf(root.querySelector('.film-card')?.getBoundingClientRect() ?? new DOMRect()),
    inner: side('.plate-frame .plate-fine'), print: side('.plate-print'), picture: side('.plate-picture'),
  }
})

for (const [width, height] of [[1150, 650], [820, 600], [390, 844]] as const) {
  test.describe(`at ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height } })

    for (const language of ['en', 'test']) {
      test(`no word of the card runs under the label of a film, language ${language}, ${String(width)}x${String(height)}`, async ({ page }) => {
        await openRoom(page, language === 'test' ? 'language=test' : '')
        for (const title of [FILM, OWN_FILM, LONG_FILM]) {
          await openCan(page, title)
          for (let turn = 0; turn < 2; turn++) {
            const { words, label: { left, top, right, bottom }, card: paper, inner, print, picture } = await readHead(card(page))
            const under = words.filter((word) => Math.min(word.right, right) - Math.max(word.left, left) > 0 && Math.min(word.bottom, bottom) - Math.max(word.top, top) > 0)
            expect.soft(under.map(({ text }) => text), title).toEqual([])
            for (const [index, word] of words.entries()) {
              const crossed = words.slice(index + 1).filter((each) => Math.min(word.right, each.right) - Math.max(word.left, each.left) > 1 && Math.min(word.bottom, each.bottom) - Math.max(word.top, each.top) > 3)
              expect.soft(crossed.map(({ text }) => text), `${title}: ${word.text}`).toEqual([])
            }
            expect.soft((right - left) / (paper.right - paper.left)).toBeCloseTo(0.24, 2)
            expect.soft(right).toBeLessThan(paper.right)
            expect.soft(top).toBeGreaterThan(paper.top)
            for (const box of [print, picture]) {
              expect.soft(box.left, title).toBeGreaterThan(inner.left)
              expect.soft(box.right, title).toBeLessThan(inner.right)
              expect.soft(box.top, title).toBeGreaterThan(inner.top)
              expect.soft(box.bottom, title).toBeLessThan(inner.bottom)
            }
            expect.soft(picture.bottom - picture.top, title).toBeGreaterThan(11)
            await label(page).click()
            await rest(page)
          }
          await closeCan(page)
        }
      })
    }

    test(`without WebGL, the label of a film turns over in its own place of the sheet, ${String(width)}x${String(height)}`, async ({ page }) => {
      await openWithoutScene(page, '/?room=films')
      await can(page, FILM).click()
      await expect(label(page)).toHaveAccessibleName(SHOWN)
      const { label: { top }, card: paper, boxes } = await readHead(card(page))
      expect(top).toBeGreaterThanOrEqual(paper.bottom)
      // The printed boxes have the complete width of the card.
      expect((boxes.right - boxes.left) / (paper.right - paper.left)).toBeGreaterThan(0.85)
      await label(page).click()
      await expect(label(page)).toHaveAccessibleName(HIDDEN)
      await expect(print(page)).toHaveText('Only for me')
      await expect(announced(page)).toHaveText('The label says “Only for me” now.')
      await button(page, 'Put back').click()
      await expect(card(page)).toHaveCount(0)
      await openInCrate(page, FILM)
      await expect(page.getByRole('img', { name: /^Label: “Only for me”/ })).toBeVisible()
      await button(page, 'Put back').click()
      await expect(card(page)).toHaveCount(0)
    })
  })
}

test('the open can with its label draws no frame at rest, and the kept picture stays right', async ({ page }) => {
  await openRoom(page)
  await openCan(page, FILM)
  await page.mouse.move(3, 3)
  for (const isHidden of [true, false]) {
    await label(page).press('Enter')
    await expectSide(page, isHidden)
    await expectStill(page)
    const difference = logDifference(await page.evaluate(() => {
      const { engine } = window.room
      engine.draw()
      return engine.comparePicture()
    }))
    expect(difference.most).toBeLessThanOrEqual(MOST_DIFFERENT)
  }
})

test.describe('in a high window', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('the open private note covers the label of a film and its print', { tag: NIGHTLY }, async ({ page }) => {
    await openRoom(page)
    await openCan(page, FILM)
    await card(page).locator('.note-corner').click()
    await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
    await rest(page)
    await page.addStyleTag({ content: '* { caret-color: transparent !important }' })
    const [note, own] = [await page.locator('.note-sheet').first().boundingBox(), await label(page).boundingBox()]
    if (!note || !own) throw new Error('The note or the label is missing.')
    /** The print changes the picture of this part of the window. */
    const isPrinted = async (clip: { x: number; y: number; width: number; height: number }) => {
      const layer = page.locator('.plate-layer')
      const shown = await page.screenshot({ clip })
      await layer.evaluate((element: HTMLElement) => { element.style.display = 'none' })
      const empty = await page.screenshot({ clip })
      await layer.evaluate((element: HTMLElement) => { element.style.display = '' })
      return !shown.equals(empty)
    }
    const right = Math.min(note.x + note.width, own.x + own.width)
    expect(right - own.x, 'The note lies on a part of the label.').toBeGreaterThan(10)
    expect(await isPrinted({ x: own.x, y: note.y + 1, width: right - own.x - 1, height: own.y + own.height - note.y - 1 })).toBe(false)
    expect(await isPrinted({ x: own.x, y: own.y, width: own.width, height: note.y - own.y })).toBe(true)
    await expect(label(page).locator('xpath=ancestor::*[@inert]')).toHaveCount(1)
  })
})

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })
  test('the label of a film has its other side at once', async ({ page }) => {
    await openRoom(page)
    await openCan(page, FILM)
    await expectSide(page, false)
    await label(page).click()
    await expect.poll(async () => (await plate(page)).side).toBe(1)
    await expectSide(page, true)
  })
})
