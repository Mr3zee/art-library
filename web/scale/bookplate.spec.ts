import { expect, type Locator, type Page } from '@playwright/test'
import { findPaleWords, turnLampOff } from './contrast.ts'
import { expectFreeControls } from './controls.ts'
import { announced, expectReady, expectStill, findProblems, item, logDifference, MOST_DIFFERENT, MOST_VALUES, NIGHTLY, open, openBook, openWithoutScene, press, rest, slip, test } from './room.ts'
import { goTo, heading, openHome } from './visits.ts'
import { expectSolid } from './watch.ts'
import { findCrowded, LEAST_SIZE, readSizes } from './words.ts'

/** The bookplate on the title page: a press hides the book from friends or shows it again (docs/friends-room.md, "Hidden book"). */

const SHOWN = 'Bookplate: “Friends see this book”. Turn it over to hide the book from friends.'
const HIDDEN = 'Bookplate: “Only for me”. Turn it over to show the book to friends again.'

const plate = (page: Page) => page.locator('.bookplate')
const print = (page: Page) => page.locator('.plate-side[data-up="true"] .plate-print')
const side = (page: Page) => page.evaluate(() => window.room.plate.side)
const seen = async (page: Page) => (await page.evaluate(() => window.room.seenByFriends))?.titles ?? []

/** The plate lies on its page with this side up, and the elements show its print. */
async function expectSide(page: Page, isHidden: boolean) {
  await rest(page)
  await expect(plate(page)).toHaveAccessibleName(isHidden ? HIDDEN : SHOWN)
  await expect(print(page)).toHaveText(isHidden ? 'Only for me' : 'Friends see this book')
  expect(await page.evaluate(() => window.room.plate)).toEqual({ side: isHidden ? 1 : 0, isMoving: false, picture: 0 })
}

/** Opens a book that can be outside of the view. */
async function openWithKeys(page: Page, title: string) {
  await item(page, title).focus()
  await page.keyboard.press('Enter')
  const book = page.getByRole('dialog', { name: title })
  await expectReady(page, book)
  await rest(page)
  return book
}

async function closeBook(page: Page, book: Locator) {
  await page.keyboard.press('Escape')
  await expect(book).toHaveCount(0)
  await rest(page)
}

async function openAddressBook(page: Page) {
  await press(page, 'address-book')
  await page.waitForFunction(() => window.room.addressBook.isStill)
  await rest(page)
}

for (const [place, title] of [['shelf', 'Neuromancer'], ['cart', 'The Road']] as const) {
  test(`a press on the bookplate hides a book of the ${place} from friends, and the next press shows it again`, async ({ page }) => {
    await openHome(page)
    await openAddressBook(page)
    await page.getByRole('button', { name: 'It is right', exact: true }).click()
    await expect.poll(() => seen(page)).toContain(title)
    await rest(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('.address-book')).toHaveCount(0)
    await rest(page)

    const book = await openBook(page, title)
    await expectSide(page, false)
    await plate(page).click()
    await expect.poll(() => seen(page)).not.toContain(title)
    await expect(announced(page)).toHaveText('The bookplate says “Only for me” now.')
    await expectSide(page, true)
    expect(await findProblems(page)).toEqual([])
    await closeBook(page, book)

    // The list on the card of the address book follows without a reload.
    await openAddressBook(page)
    await page.keyboard.press('Home')
    await rest(page)
    await page.keyboard.press('ArrowRight')
    await rest(page)
    await expect(page.locator('.address-book .book-list li')).toHaveCount(1)
    await expect(page.locator('.address-book .book-list li b')).toHaveText(title)
    await page.keyboard.press('Escape')
    await expect(page.locator('.address-book')).toHaveCount(0)
    await rest(page)

    await openBook(page, title)
    await expectSide(page, true)
    await plate(page).click()
    await expect.poll(() => seen(page)).toContain(title)
    await expect(announced(page)).toHaveText('The bookplate says “Friends see this book” now.')
    await expectSide(page, false)
  })
}

test('the keyboard turns the bookplate over and back, also before the first friend', async ({ page }) => {
  await open(page, 0)
  await openWithKeys(page, 'Foundation')
  for (let count = 0; count < 12 && !(await plate(page).evaluate((element) => element === document.activeElement)); count++) await page.keyboard.press('Tab')
  await expect(plate(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expectSide(page, true)
  await expect(plate(page)).toBeFocused()
  await page.keyboard.press('Space')
  await expectSide(page, false)
  await expect(plate(page)).toBeFocused()
})

test('a refused bookplate turns back, and "Try again" turns it over', async ({ page }) => {
  await open(page, 0)
  await openBook(page, 'Foundation')
  await page.evaluate(() => {
    const { plate } = window.room.engine.pulled
    if (!plate) throw new Error('The book has no plate.')
    const sides: number[] = []
    Object.assign(window, { sides })
    const { onChange } = plate
    plate.onChange = () => {
      sides.push(plate.progress)
      onChange()
    }
    window.room.failNextChange()
  })
  await plate(page).click()
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await expectSide(page, false)
  // It turned on its way, and it didn't jump back.
  const sides = await page.evaluate(() => Reflect.get(window, 'sides') as number[])
  expect(Math.max(...sides)).toBeGreaterThan(0)
  expect(Math.max(...sides.slice(1).map((value, index) => Math.abs(value - (sides[index] ?? 0))))).toBeLessThan(0.2)
  await slip(page).getByRole('button', { name: 'Try again' }).click()
  await expect(slip(page)).toHaveCount(0)
  await expectSide(page, true)
})

test('the book of a friend has no bookplate', async ({ page }) => {
  await openHome(page)
  await goTo(page, 'kim')
  await expect(heading(page, 'Kim')).toBeVisible()
  await rest(page)
  await page.locator('.mirror [data-item]').first().focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.page')).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await expect(plate(page)).toHaveCount(0)
  await expect(page.locator('.page')).not.toContainText(/Friends see this book|Only for me/)
  expect(await page.evaluate(() => window.room.engine.pulled.plate?.card.children.length)).toBe(0)
})

test('in the crate, the bookplate shows its side and can\'t turn', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Neuromancer')
  await plate(page).click()
  await expectSide(page, true)
  await closeBook(page, book)
  await item(page, 'Neuromancer').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  await rest(page)
  await page.locator('[data-object^="crate-book "]').focus()
  await page.keyboard.press('Enter')
  await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
  await expect(page.locator('.page')).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await expect(page.getByRole('img', { name: 'Bookplate: “Only for me”. It can’t turn while the book is in the crate.' })).toBeVisible()
  await expect(print(page)).toHaveText('Only for me')
  await expect(page.locator('button.bookplate')).toHaveCount(0)
  await plate(page).click({ force: true })
  await rest(page)
  expect(await side(page)).toBe(1)
})

for (const [place, position] of [['spine', 'standing'], ['front cover', 'face-out']] as const) test(`a hidden book has no sign on its ${place}`, async ({ page }) => {
  await open(page, 0)
  const positionNow = () => page.evaluate(() => window.room.engine.field.places.find(({ book }) => book.title === 'Neuromancer')?.position ?? 'standing')
  // The key R gives the next position.
  for (let turns = 0; turns < 2 && (await positionNow()) !== position; turns++) {
    await item(page, 'Neuromancer').focus()
    await page.keyboard.press('r')
    await rest(page)
  }
  expect(await positionNow()).toBe(position)
  // The first way of a book gives its neighbors their final texts.
  await closeBook(page, await openBook(page, 'Neuromancer'))
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur() })
  await page.mouse.move(3, 3)
  await rest(page)
  const before = await page.screenshot()
  const book = await openBook(page, 'Neuromancer')
  await plate(page).click()
  await expectSide(page, true)
  await closeBook(page, book)
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur() })
  await page.mouse.move(3, 3)
  await rest(page)
  const [many, most] = await page.evaluate(async (pictures) => {
    const [first, second] = await Promise.all(pictures.map(async (source) => {
      const image = new Image()
      image.src = `data:image/png;base64,${source}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const context = canvas.getContext('2d')
      if (!context) throw new Error('There is no canvas.')
      context.drawImage(image, 0, 0)
      return context.getImageData(0, 0, canvas.width, canvas.height).data
    }))
    const differences = first && second ? Array.from(first, (value, index) => Math.abs(value - (second[index] ?? 0))) : []
    return [differences.length > 0 ? differences.reduce((count, value) => count + Number(value > 0), 0) : -1, differences.reduce((highest, value) => Math.max(highest, value), 0)] as const
  }, [before, await page.screenshot()].map((picture) => picture.toString('base64')))
  if (position === 'standing') expect(many).toBe(0)
  else {
    // Each change of a front-facing book, also back to "shown", rounds some pixels at the edge of its front by 1 of 255.
    expect(many).toBeGreaterThanOrEqual(0)
    expect(many).toBeLessThanOrEqual(MOST_VALUES)
    expect(most).toBeLessThanOrEqual(MOST_DIFFERENT)
  }
  await expect(item(page, 'Neuromancer')).not.toContainText(/hidden|only for/i)
})

for (const light of ['day', 'night'] as const) {
  test(`the print of the bookplate is readable by ${light}`, async ({ page }) => {
    await open(page, 0)
    if (light === 'night') await turnLampOff(page)
    // A tall plate, and the flat one of a long title on a small page.
    for (const [title, shape] of [['Neuromancer', 'tall'], ['Hitchhiker', 'flat']] as const) {
      for (const [width, height] of [[1150, 650], [820, 600]] as const) {
        await page.setViewportSize({ width, height })
        await rest(page)
        const book = await openWithKeys(page, title)
        await expect(plate(page)).toHaveAttribute('data-shape', shape)
        for (const isHidden of [true, false]) {
          await plate(page).click()
          await expectSide(page, isHidden)
          const own = (await readSizes(page)).filter(({ text }) => /^(Friends see this book|Only for me)$/.test(text))
          expect(own).toHaveLength(1)
          if (process.env['CONTRAST_LOG']) console.log(`${title} ${String(width)}x${String(height)}: ${JSON.stringify(own)}`)
          expect(own[0]?.size).toBeGreaterThan(LEAST_SIZE - 0.05)
          expect(await findPaleWords(page, `${title}, ${light}`)).toEqual([])
          expect(await findCrowded(page, '.plate-side[data-up="true"]')).toEqual([])
        }
        await closeBook(page, book)
      }
    }
  })
}

test('in the test language, the print of the bookplate stays in its frame', async ({ page }) => {
  await page.goto('/?language=test')
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  for (const title of ['Neuromancer', 'Hitchhiker', 'The Goldfinch']) {
    const book = await openWithKeys(page, title)
    for (let turn = 0; turn < 2; turn++) {
      await expect(print(page)).toHaveText(/^\[.+\]$/)
      const { inner, words, picture } = await page.evaluate(() => {
        const boxOf = (selector: string) => {
          const { left, top, right, bottom } = document.querySelector(`.plate-side[data-up="true"] ${selector}`)?.getBoundingClientRect() ?? new DOMRect()
          return { left, top, right, bottom }
        }
        return { inner: boxOf('.plate-frame .plate-fine'), words: boxOf('.plate-print'), picture: boxOf('.plate-picture') }
      })
      for (const box of [words, picture]) {
        expect(box.left, title).toBeGreaterThan(inner.left)
        expect(box.right, title).toBeLessThan(inner.right)
        expect(box.top, title).toBeGreaterThan(inner.top)
        expect(box.bottom, title).toBeLessThan(inner.bottom)
      }
      expect(picture.bottom - picture.top, title).toBeGreaterThan(14)
      await plate(page).click()
      await rest(page)
    }
    await closeBook(page, book)
  }
})

test.describe('with reduced motion, because the test opens each book of the demo', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })
  test('no print of the title page touches the bookplate, also with the open stamps and the reason for no ribbon', { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    const titles = await page.evaluate(() => window.room.books.map(({ title }) => title))
    expect(titles.length).toBeGreaterThan(20)
    for (const title of titles) {
      const book = await openWithKeys(page, title)
      const topOfPlate = await plate(page).evaluate((element) => element.getBoundingClientRect().top)
      const expectFree = async (name: string) => {
        const over = await book.evaluate((page) => {
          const own = page.querySelector('.bookplate')?.getBoundingClientRect() ?? new DOMRect()
          return [...page.querySelectorAll<HTMLElement>('.page-title :is(p, h2, button)')].filter((each) => {
            const { top, bottom, width } = each.getBoundingClientRect()
            return width > 0 && Math.min(bottom, own.bottom) - Math.max(top, own.top) > 0.5
          }).map((each) => each.textContent)
        })
        expect.soft(over, `${title}, ${name}`).toEqual([])
        expect.soft(await plate(page).evaluate((element) => element.getBoundingClientRect().top), `${title}, ${name}`).toBeCloseTo(topOfPlate, 1)
      }
      await expectFree('at rest')
      const hint = book.getByRole('button', { name: 'No ribbon yet' })
      if (await hint.count() > 0) await hint.click()
      await book.getByRole('group', { name: 'Format' }).getByRole('button').first().click()
      await expect(book.locator('.page-format')).toHaveAttribute('data-open', 'true')
      await expectFree('with the stamps')
      await page.keyboard.press('Escape')
      await closeBook(page, book)
    }
  })
})

test('the bookplate goes through nothing while it turns, with the stamp, the private note, and a book that goes back', async ({ page }) => {
  await open(page, 0)
  for (const title of ['Foundation', 'Hitchhiker']) {
    const book = await openWithKeys(page, title)
    await expectSolid(page, `${title}: the plate turns over and back`, async () => {
      await plate(page).click()
      await page.waitForFunction(() => window.room.plate.side > 0.4)
      await plate(page).click()
    })
    await expectSolid(page, `${title}: the stamp comes while the plate turns`, async () => {
      await book.getByRole('group', { name: 'Format' }).getByRole('button').first().click()
      await plate(page).click()
      await book.getByRole('button', { name: 'E-book' }).click()
    })
    await expectSolid(page, `${title}: the private note waits for the plate`, async () => {
      await plate(page).click()
      await page.waitForFunction(() => window.room.plate.isMoving)
      await book.locator('.note-corner').click()
      await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
    })
    await page.keyboard.press('Escape')
    await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'in')
    await rest(page)
    await expectSolid(page, `${title}: the ribbon card waits for the plate`, async () => {
      await plate(page).click()
      await page.waitForFunction(() => window.room.plate.isMoving)
      await book.getByRole('button', { name: /^Status|^No ribbon yet/ }).click()
    })
    await page.keyboard.press('Escape')
    await rest(page)
    await expectSolid(page, `${title}: the book goes back while the plate turns`, async () => {
      await plate(page).click()
      await page.waitForFunction(() => window.room.plate.isMoving)
      await page.keyboard.press('Escape')
      // The plate turns completely before the cover shuts.
      expect(await page.evaluate(() => new Promise((resolve) => {
        const look = () => {
          const { plate, engine } = window.room
          if (engine.pulled.openAngle < 0.99) resolve(plate.isMoving)
          else requestAnimationFrame(look)
        }
        look()
      }))).toBe(false)
      await expect(book).toHaveCount(0)
    })
  }
})

test('the open private note covers the bookplate and its print', async ({ page }) => {
  await open(page, 0)
  const book = await openWithKeys(page, 'Neuromancer')
  const box = await plate(page).boundingBox()
  if (!box) throw new Error('The open book has no bookplate.')
  /** How many values of the picture belong to the print of the plate. */
  const printed = async () => {
    const pictures: string[] = []
    for (const display of ['', 'none']) {
      await page.locator('.plate-layer').evaluate((layer: HTMLElement, value) => { layer.style.display = value }, display)
      pictures.push((await page.screenshot({ clip: box })).toString('base64'))
    }
    await page.locator('.plate-layer').evaluate((layer: HTMLElement) => { layer.style.display = '' })
    return page.evaluate(async (images) => {
      const [first, second] = await Promise.all(images.map(async (data) => {
        const image = new Image()
        image.src = `data:image/png;base64,${data}`
        await image.decode()
        const canvas = new OffscreenCanvas(image.width, image.height)
        const context = canvas.getContext('2d')
        context?.drawImage(image, 0, 0)
        return context?.getImageData(0, 0, image.width, image.height).data
      }))
      return first && second ? first.reduce((count, value, index) => count + Number(value !== second[index]), 0) : -1
    }, pictures)
  }
  expect(await printed()).toBeGreaterThan(100)
  await book.locator('.note-corner').click()
  await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
  await rest(page)
  // The caret of the note blinks.
  await page.addStyleTag({ content: '* { caret-color: transparent !important }' })
  expect(await printed()).toBe(0)
})

test('the open book with its bookplate draws no frame at rest, and the kept picture stays right', async ({ page }) => {
  await open(page, 0)
  await openBook(page, 'Foundation')
  await page.mouse.move(3, 3)
  const difference = async () => logDifference(await page.evaluate(() => {
    const { engine } = window.room
    engine.draw()
    return engine.comparePicture()
  })).most
  for (const isHidden of [true, false]) {
    await plate(page).press('Enter')
    await expectSide(page, isHidden)
    await expectStill(page)
    expect(await difference()).toBeLessThanOrEqual(MOST_DIFFERENT)
  }
})

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })
  test('the bookplate has its other side at once', async ({ page }) => {
    await open(page, 0)
    await openBook(page, 'Foundation')
    await expectSide(page, false)
    await plate(page).click()
    await expect.poll(() => side(page)).toBe(1)
    await expectSide(page, true)
  })
})

async function crateBook(page: Page, title: string) {
  await item(page, title).focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
}

for (const [width, height] of [[1150, 650], [820, 600], [390, 844]] as const) {
  test.describe(`at ${String(width)}x${String(height)}`, () => {
    test.use({ viewport: { width, height } })

    test(`no control of the open book lies under another thing, ${String(width)}x${String(height)}`, async ({ page }) => {
      await open(page, 0)
      const shapes = new Set<string | null>()
      for (const title of ['Neuromancer', 'Hyperion', 'Hitchhiker']) {
        const book = await openWithKeys(page, title)
        shapes.add(await plate(page).getAttribute('data-shape'))
        await expectFreeControls(page, `${title}, at rest`, /^Bookplate/, /[Pp]rivate note/, /^Status|^No ribbon yet/)
        await book.locator('.page-format').getByRole('button').first().click()
        await rest(page)
        await expectFreeControls(page, `${title}, with the stamps`, /^Bookplate/, /^E-book/)
        await page.keyboard.press('Escape')
        await rest(page)
        await book.getByRole('button', { name: 'Write a line' }).click()
        await rest(page)
        await expectFreeControls(page, `${title}, with a new line`, /^Bookplate/, /^Write it down/)
        await page.keyboard.press('Escape')
        await rest(page)
        await book.locator('.note-corner').click()
        await rest(page)
        await expect(book.locator('.note-sheet textarea')).toBeVisible()
        // The open note lies on the title page, so no input reaches the plate below it.
        await expectFreeControls(page, `${title}, with the private note`, /^Fold it back/)
        await page.keyboard.press('Escape')
        await rest(page)
        await closeBook(page, book)
      }
      expect([...shapes].sort()).toEqual(['flat', 'tall'])
      for (const title of ['Neuromancer', 'Hitchhiker']) {
        await crateBook(page, title)
        await rest(page)
        await page.locator('[data-object^="crate-book "]').filter({ hasText: title }).focus()
        await page.keyboard.press('Enter')
        await page.locator('.crate-strip').getByRole('button', { name: 'Open it' }).click()
        await expect(page.locator('.page')).toHaveAttribute('data-ready', 'true')
        await rest(page)
        await expectFreeControls(page, `${title}, in the crate`, /^Bookplate/)
        await page.keyboard.press('Escape')
        await expect(page.locator('.page')).toHaveCount(0)
        await rest(page)
      }
    })

    test(`without WebGL, no control of the open book lies under another thing, ${String(width)}x${String(height)}`, async ({ page }) => {
      await openWithoutScene(page)
      /** Without the scene, only the CSS moves the papers. */
      const settle = () => expect.poll(() => page.evaluate(() => document.getAnimations().filter(({ playState }) => playState === 'running').length)).toBe(0)
      for (const title of ['Neuromancer', 'Hyperion', 'Hitchhiker']) {
        await item(page, title).click()
        const book = page.getByRole('dialog', { name: title })
        await expect(plate(page)).toBeVisible()
        await expectFreeControls(page, `${title}, at rest`, /^Bookplate/, /[Pp]rivate note/, /^Put back/, /^Status|^No ribbon yet/)
        await book.getByRole('button', { name: 'Write a line' }).click()
        // The form comes a moment after the press, and then it opens.
        await expect(book.locator('.entry')).toBeVisible()
        await settle()
        await expectFreeControls(page, `${title}, with a new line`, /^Bookplate/, /^Write it down/, /^Put back/)
        await page.keyboard.press('Escape')
        await expect(book.locator('.entry')).toHaveCount(0)
        await book.locator('.note-corner').click()
        const note = book.locator('.note-sheet textarea')
        await expect(note).toBeVisible()
        await settle()
        await expectFreeControls(page, `${title}, with the private note`, /^Bookplate/, /^Fold it back/, /^Put back/)
        await note.click()
        await note.fill('Only for my eyes')
        await expect(note).toHaveValue('Only for my eyes')
        await page.keyboard.press('Escape')
        await expect(note).toHaveCount(0)
        await plate(page).click()
        await expect(plate(page)).toHaveAccessibleName(HIDDEN)
        await expect(print(page)).toHaveText('Only for me')
        await book.getByRole('button', { name: 'Put back' }).click()
        await expect(book).toHaveCount(0)
      }
      await crateBook(page, 'Neuromancer')
      await page.locator('[data-object^="crate-book "]').click()
      await page.getByRole('button', { name: 'Open it' }).click()
      await expect(page.getByRole('img', { name: /^Bookplate: “Only for me”/ })).toBeVisible()
      await expectFreeControls(page, 'Neuromancer, in the crate', /^Bookplate/, /^Put back/)
      await page.locator('.note-corner').click()
      await expect(page.locator('.note-sheet')).toBeVisible()
      await settle()
      await expectFreeControls(page, 'Neuromancer, in the crate, with the private note', /^Put back/)
      await page.keyboard.press('Escape')
      await expect(page.locator('.note-sheet')).toHaveCount(0)
      await page.locator('.page').getByRole('button', { name: 'Put back' }).click()
      await expect(page.locator('.page')).toHaveCount(0)
    })
  })
}
