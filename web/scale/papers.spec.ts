import { expect, type Page } from '@playwright/test'
import design from '../src/design/warm-study.design.json' with { type: 'json' }
import { crossedLine } from './card.ts'
import { announced, expectStill, failMove, item, labelOf, NIGHTLY, objectOf, open, openBook, openWithoutScene, pass, press, rest, slip, slowFrames, test, WINDOWS } from './room.ts'
import { findPaleWords, turnLampOff } from './contrast.ts'
import { expectSolid } from './watch.ts'

/** After this time, the foot of the stamp is on the paper. */
const STAMP_FALLS_MS = design.tokens['motion.stamp']

/** Winds own ribbons until the card says that there are enough. */
async function windRibbons(page: Page, count: number, first = 1) {
  for (let index = first; index < first + count; index++) {
    await page.getByRole('button', { name: 'New ribbon' }).click()
    await page.keyboard.type(`Lent to somebody far ${String(index)}`)
    await page.keyboard.press('Enter')
    await expect(page.locator('.ribbon-write')).toHaveCount(0)
  }
  await rest(page)
}

test('the note of the date has its own lines, and no text of the form is cut or covers another one', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: 'Write a line' }).click()
  const field = book.getByRole('textbox', { name: 'Date read' })
  const note = book.locator('.entry-date-note')
  const check = async (name: string) => {
    await rest(page)
    const { problems, lines } = await page.evaluate(() => {
      const boxOf = (selector: string) => document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect()
      const input = document.querySelector<HTMLInputElement>('.entry input')
      const context = document.createElement('canvas').getContext('2d')
      const problems: string[] = []
      if (!input || !context) return { problems: ['There is no field.'], lines: 0 }
      const style = getComputedStyle(input)
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      if (context.measureText(input.value || input.placeholder).width > input.clientWidth) problems.push('The date is cut.')
      const [note, stamps, field, card] = [boxOf('.entry-date-note'), boxOf('.entry .page-rating'), boxOf('.entry input'), boxOf('.page-card ol')]
      if (note.bottom > stamps.top + 1) problems.push('The note covers the numbers.')
      if (note.top < field.bottom - 1) problems.push('The note covers the date.')
      if (note.right > card.right + 1) problems.push('The note is wider than the card.')
      const element = document.querySelector('.entry-date-note')
      if (element && element.scrollHeight > element.clientHeight + 1) problems.push('The note is cut.')
      const actions = boxOf('.entry-actions')
      if (actions.bottom > card.bottom + 1) problems.push('The words below the form are outside of the card.')
      return { problems, lines: Math.round(note.height / parseFloat(getComputedStyle(document.querySelector('.page-card ol') ?? document.body).lineHeight)) }
    })
    expect(problems, name).toEqual([])
    return lines
  }
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height })
    const size = `${String(width)}x${String(height)}`
    await field.fill('')
    await field.press('Tab')
    expect(await check(`empty ${size}`), size).toBe(1)
    await field.fill('3/4/15')
    await field.press('Tab')
    await expect(note).toHaveAttribute('data-problem', 'true')
    await check(`problem ${size}`)
    await field.fill('2024-05')
    await expect(note).toHaveText('= May 2024')
    await check(`understood ${size}`)
  }
})

for (const isOn of [true, false]) {
  test(`all words on all papers are readable with the lamp ${isOn ? 'on' : 'off'}`, { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    if (!isOn) await turnLampOff(page)
    const pale: string[] = []
    const look = async (name: string) => {
      await rest(page)
      pale.push(...(await findPaleWords(page, name)))
    }
    await press(page, await labelOf(page, 'Classics'))
    await look('label')
    await page.keyboard.press('Escape')
    await press(page, 'spare')
    await look('new shelf')
    await page.keyboard.press('Escape')
    await item(page, 'Neuromancer').focus()
    await page.keyboard.press('Space')
    await page.waitForFunction(() => window.room.books.some(({ mode }) => mode === 'hand'))
    await page.keyboard.press('Delete')
    await rest(page)
    await page.getByRole('button', { name: /^Neuromancer by .* From / }).press('Enter')
    await look('strip of a crated book')
    const strip = page.locator('.crate-strip')
    await strip.getByRole('button', { name: 'Open it' }).click()
    await look('crated book')
    await page.keyboard.press('Escape')
    await expect(page.locator('.page')).toHaveCount(0)
    await page.getByRole('button', { name: 'Empty the crate' }).press('Enter')
    await look('strip over the open floor')
    await strip.getByRole('button', { name: 'Close the floor' }).click()
    await expect(strip).toHaveCount(0)
    await failMove(page, 'Classics', 'Other worlds')
    pale.push(...(await findPaleWords(page, 'slip')))
    await slip(page).getByRole('button', { name: 'Put away' }).click()
    const unfinished = await openBook(page, 'Thinking, Fast and Slow')
    await look('book with the line "Not finished"')
    await page.keyboard.press('Escape')
    await expect(unfinished).toHaveCount(0)
    const book = await openBook(page, 'Foundation')
    await look('book')
    await book.getByRole('button', { name: 'Private note', exact: true }).click()
    await look('empty private note')
    await book.getByRole('textbox', { name: 'Private note' }).fill('x '.repeat(5001))
    await look('private note with a problem')
    await book.getByRole('textbox', { name: 'Private note' }).fill('Bob has it')
    await look('private note')
    await book.getByRole('button', { name: 'Fold it back' }).click()
    await expect(book.getByRole('button', { name: /^Open the private note/ })).toBeVisible()
    await look('book with a private note')
    await book.getByRole('button', { name: 'Write a line' }).click()
    await look('empty form')
    await book.getByRole('textbox', { name: 'Date read' }).fill('3/4/15')
    await page.keyboard.press('Tab')
    await look('form with a problem')
    await page.keyboard.press('Escape')
    await book.getByRole('button', { name: /^Status/ }).click()
    await look('ribbons')
    await page.getByRole('button', { name: 'New ribbon' }).click()
    await look('new ribbon')
    expect(pale).toEqual([])
  })

  test(`the text and its picture are the same with the lamp ${isOn ? 'on' : 'off'}, and each frame has one of them`, { tag: NIGHTLY }, async ({ page }) => {
    await open(page, 0)
    if (!isOn) await turnLampOff(page)
    const book = await openBook(page, 'Foundation')
    await book.getByRole('button', { name: 'Write a line' }).click()
    await page.keyboard.type('May 2024')
    await rest(page)
    // The title is far from the stamp, so only the change of the text can change it.
    const title = await book.getByRole('heading', { name: 'Foundation' }).boundingBox()
    if (!title) throw new Error('There is no title.')
    const clip = { x: Math.floor(title.x), y: Math.floor(title.y) - 4, width: Math.ceil(title.width), height: Math.ceil(title.height) + 8 }
    const look = async () => (await page.screenshot({ clip })).toString('base64')
    const text = await look()
    await page.evaluate(() => {
      window.room.engine.pulled.setCovered(true, false)
    })
    await rest(page)
    expect(await page.evaluate(() => window.room.pageText)).toEqual({ picture: 1, elements: 0 })
    const picture = await look()
    await page.evaluate(() => {
      window.room.engine.pulled.setCovered(false, false)
    })
    await rest(page)
    const { mean, tone } = await page.evaluate(async (images) => {
      const [first, second] = await Promise.all(
        images.map(async (data) => {
          const image = new Image()
          image.src = `data:image/png;base64,${data}`
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const context = canvas.getContext('2d')
          context?.drawImage(image, 0, 0)
          return context?.getImageData(0, 0, image.width, image.height).data ?? new Uint8ClampedArray()
        }),
      )
      if (!first || !second) return { mean: Infinity, tone: Infinity }
      let [mean, tone] = [0, 0]
      first.forEach((value, at) => {
        mean += Math.abs(value - (second[at] ?? 0)) / first.length
        tone += (value - (second[at] ?? 0)) / first.length
      })
      return { mean, tone: Math.abs(tone) }
    }, [text, picture])
    // The same letters in the same ink. A shift of one pixel in one browser changes only the mean.
    expect(tone).toBeLessThan(0.6)
    expect(mean).toBeLessThan(6)

    await page.evaluate(() => {
      const { picture } = window.room.engine
      const draw = picture.draw.bind(picture)
      const frames: { picture: number; elements: number }[] = []
      Object.assign(window, { textFrames: frames })
      picture.draw = (...values: Parameters<typeof draw>) => {
        draw(...values)
        frames.push(window.room.pageText)
      }
    })
    await book.getByRole('button', { name: '8 of 10', exact: true }).click()
    await rest(page)
    await book.getByRole('button', { name: /^Status/ }).click()
    await rest(page)
    await page.keyboard.press('Escape')
    await rest(page)
    const frames = await page.evaluate(() => Reflect.get(window, 'textFrames') as { picture: number; elements: number }[])
    expect(frames.some(({ picture }) => picture === 1)).toBe(true)
    expect(frames.some(({ picture }) => picture === 0)).toBe(true)
    expect(frames.filter(({ picture, elements }) => picture + elements !== 1)).toEqual([])
  })
}

test.describe('with the clock of the screen', () => {
  test.use({ clock: 'real' })
  /** With 60 ms, a frame can end the time of the stamp on the paper. With 150 ms, the stamp is slower than the real time, see `LONGEST_FRAME`. */
  for (const milliseconds of [0, 60, 150]) {
    test(`the ink is on the picture of the page when the stamp lifts, ${milliseconds === 0 ? 'with fast frames' : `with frames of ${String(milliseconds)} ms`}`, { tag: NIGHTLY }, async ({ page }) => {
      await open(page, 0)
      const book = await openBook(page, 'Foundation')
      await book.getByRole('button', { name: 'Write a line' }).click()
      await rest(page)
      if (milliseconds > 0) await slowFrames(page, milliseconds)
      const seen = await page.evaluate(async () => {
        const button = [...document.querySelectorAll<HTMLElement>('.entry .page-rating button')][7]
        const { engine } = window.room
        const { ink } = engine.materials
        if (!button) return []
        /** How much ink the left edge of the ring has. */
        const inkOfRing = () => {
          const canvas = ink.uInk.value?.image as HTMLCanvasElement | undefined
          const page = document.querySelector('.page-ink')?.getBoundingClientRect()
          if (!canvas || !page) return 0
          const box = button.getBoundingClientRect()
          const scale = canvas.width / page.width
          const { data } = canvas.getContext('2d')?.getImageData((box.left + box.width / 2 - (box.height / 2) * 0.86 - page.left - 2) * scale, (box.top + box.height / 2 - page.top) * scale, 4 * scale, 1) ?? { data: [] }
          // The line is thinner than a pixel, so two pixels can share it.
          return Array.from(data).reduce((sum, value, at) => (at % 4 === 3 ? sum + value : sum), 0) / scale
        }
        /** Each frame that the reader sees: the time of the stamp itself since the press, and the ink on the paper below it. */
        const seen: { time: number; alpha: number }[] = []
        const draw = engine.draw.bind(engine)
        engine.draw = () => {
          draw()
          seen.push({ time: (engine.stamp as unknown as { time: number }).time, alpha: inkOfRing() })
        }
        button.click()
        do await new Promise((resolve) => requestAnimationFrame(resolve))
        while (window.room.isMoving)
        engine.draw = draw
        return seen
      })
      const [before, after] = [seen.filter(({ time }) => time < STAMP_FALLS_MS), seen.filter(({ time }) => time >= STAMP_FALLS_MS)]
      expect(before.length).toBeGreaterThan(1)
      expect(after.length).toBeGreaterThan(2)
      expect(before.filter(({ alpha }) => alpha >= 60), 'The ink is there before the stamp.').toEqual([])
      expect(after.filter(({ alpha }) => alpha <= 120), 'The stamp was on the paper, and there is no ink.').toEqual([])
    })
  }
})

test('the names of many own ribbons are complete, and the list scrolls', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: /^Status/ }).click()
  const check = (name: string) =>
    page.evaluate((name) => {
      const list = document.querySelector('.ribbon-rows')?.getBoundingClientRect() ?? new DOMRect()
      const foot = document.querySelector('.ribbon-card footer')?.getBoundingClientRect() ?? new DOMRect()
      const more = document.querySelector('.ribbon-more')?.getBoundingClientRect()
      const rows = [...document.querySelectorAll<HTMLElement>('.ribbon-row')]
      const problems = rows.flatMap((row) => {
        const text = row.querySelector<HTMLElement>('.ribbon-pick span')
        if (!text) return ['A row has no name.']
        const [box, place] = [text.getBoundingClientRect(), row.getBoundingClientRect()]
        const isCut = text.scrollWidth > text.clientWidth + 1 || getComputedStyle(text).textOverflow === 'ellipsis' || box.height > place.height + 1
        return isCut ? [`${name}: ${text.textContent} is cut.`] : []
      })
      const visible = rows.filter((row) => row.getBoundingClientRect().top > list.top - 2 && row.getBoundingClientRect().bottom < list.bottom + 2).length
      if ((more?.bottom ?? list.bottom) > foot.top + 1) problems.push(`${name}: the foot covers the list.`)
      return { problems, visible, count: rows.length }
    }, name)
  // The demo data has one own ribbon.
  await windRibbons(page, 6)
  expect((await check('7')).problems).toEqual([])
  await windRibbons(page, 13, 7)
  await page.mouse.move(2, 2)
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const { problems, visible, count } = await check(`20 at ${String(width)}x${String(height)}`)
    expect(problems).toEqual([])
    expect(count).toBe(25)
    expect(visible).toBeGreaterThan(4)
  }
  await page.setViewportSize({ width: 1150, height: 650 })
  await rest(page)
  await page.getByRole('button', { name: 'Lent to somebody far 1', exact: true }).focus()
  await expect(page.getByRole('button', { name: 'Lent to somebody far 1', exact: true })).toBeInViewport()
  await page.getByRole('button', { name: 'Unread', exact: true }).focus()
  await expect(page.getByRole('button', { name: /more below$/ })).toBeVisible()
  await expectStill(page)
})

test('Escape goes back one step from the choice of another ribbon', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: /^Status/ }).click()
  await windRibbons(page, 1)
  await page.getByRole('button', { name: 'Change the ribbon Lent to somebody far 1' }).click()
  await page.getByRole('button', { name: 'Cut it off' }).click()
  await expect(page.locator('#ribbon-note')).toContainText('1 book has this ribbon.')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Cut it off' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'New ribbon' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.ribbon-card')).toHaveCount(0)
  await expect(book).toHaveCount(1)
})

test('an unfinished line stays on the card while the book closes, and it is there again', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await page.keyboard.type('May 2024')
  await rest(page)
  await page.evaluate(() => {
    const seen: number[] = []
    Object.assign(window, { formsSeen: seen })
    const look = () => {
      if (document.querySelector('.page')) seen.push(document.querySelectorAll('.page .entry input').length)
      requestAnimationFrame(look)
    }
    look()
  })
  await page.mouse.click(12, 320)
  await expect(book).toHaveCount(0)
  const seen = await page.evaluate(() => Reflect.get(window, 'formsSeen') as number[])
  expect(seen.length).toBeGreaterThan(5)
  expect(seen.every((count) => count === 1)).toBe(true)
  await rest(page)
  const again = await openBook(page, 'Foundation')
  await expect(again.getByRole('textbox', { name: 'Date read' })).toHaveValue('May 2024')
  await expectStill(page)
})

test('the focus goes with a line that is crossed out', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.locator('.page-line-edit').first().press('Enter')
  await book.getByRole('button', { name: 'Cross out' }).press('Enter')
  await expect(crossedLine(book)).toBeFocused()
})

test('the keyboard moves a shelf to the first and to the last place, and the typed name stays open', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await page.locator(`[data-object="${await labelOf(page, 'Ideas')}"]`).press('Enter')
  const field = page.getByRole('textbox', { name: 'Name of the shelf' })
  await field.fill('Half a na')
  for (const [way, last] of [['earlier', 'Ideas'], ['later', 'Wishlist wheel']] as const) {
    const word = page.getByRole('button', { name: `Move the shelf one place ${way}` })
    await word.focus()
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press('Enter')
      await pass(page, 250)
    }
    await expect(word).toBeFocused()
    await expect(word).toHaveAttribute('aria-disabled', 'true')
    await expect(field).toHaveValue('Half a na')
    const names = await page.evaluate(() => [...document.querySelectorAll('.mirror section:not([data-group])')].map((each) => each.getAttribute('aria-label')?.split(',')[0]))
    expect(way === 'earlier' ? names[0] : names.at(-1)).toBe(last)
  }
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(page.getByRole('region', { name: /^Ideas/ })).toHaveCount(1)
})

test('the slip leaves the crate and its tag free at each size', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  for (const [width, height] of [...WINDOWS, [1300, 700], [1440, 900], [1920, 1080], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    // A narrow window shows only a part of the room, and the camera moves to the side.
    const canPan = await page.evaluate(() => window.room.engine.rig.canPan)
    if (canPan) {
      await page.evaluate(() => { window.room.engine.rig.goTo(0) })
      await rest(page)
      await failMove(page, 'Other worlds', 'Ideas')
    } else await failMove(page, 'Classics', 'Other worlds')
    const { paper, crate } = await page.evaluate(() => {
      const { left, right, top, bottom } = document.querySelector('.slip')?.getBoundingClientRect() ?? new DOMRect()
      return { paper: { left, right, top, bottom }, crate: window.room.object('crate') }
    })
    if (!crate) throw new Error('There is no crate.')
    const size = `${String(width)}x${String(height)}`
    // Where the camera moves, only the heights tell that the slip is never over the crate.
    const isAbove = paper.bottom <= (await objectOf(page, 'crate')).bottom - 40 && canPan
    expect(paper.left >= crate.right || paper.right <= crate.left || isAbove, size).toBe(true)
    expect(paper.left >= 0 && paper.right <= width && paper.top >= 0 && paper.bottom <= height, size).toBe(true)
    // A narrow slip has its two actions below each other.
    const isCut = await page.evaluate(() => {
      const paper = document.querySelector('.slip')?.getBoundingClientRect()
      return [...document.querySelectorAll('.slip-actions button')].some((each) => each.getBoundingClientRect().right > (paper?.right ?? 0) - 6)
    })
    expect(isCut, size).toBe(false)
    await slip(page).getByRole('button', { name: 'Put away' }).click()
    await expect(slip(page)).toHaveCount(0)
  }
})

test('a finger on a label scrolls, and after a long press it moves the shelf, and a second drag moves it back', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const order = () => page.evaluate(() => [...document.querySelectorAll('.mirror section:not([data-group])')].map((each) => each.getAttribute('aria-label')?.split(',')[0]))
  const before = await order()
  const from = await objectOf(page, await labelOf(page, 'Classics'))
  const to = await objectOf(page, await labelOf(page, 'Ideas'))
  const finger = (type: string, x: number, y: number) =>
    page.evaluate(
      ([type, x, y]) => {
        document.querySelector('canvas')?.dispatchEvent(
          new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1 }),
        )
      },
      [type, x, y] as const,
    )
  const drag = async () => {
    for (let step = 1; step <= 6; step++) await finger('pointermove', from.x + ((to.x - from.x) * step) / 6, from.y + ((to.y - from.y) * step) / 6)
    await finger('pointerup', to.x, to.y)
    await rest(page)
  }
  await finger('pointerdown', from.x, from.y)
  await drag()
  expect(await order()).toEqual(before)
  await expect(page.locator('.label-editor')).toHaveCount(0)

  await finger('pointerdown', from.x, from.y)
  await pass(page, 500)
  await drag()
  expect(await order()).not.toEqual(before)
  await expect(announced(page)).toHaveText('Classics is now after Ideas. It was after Other worlds.')
  const [back, start] = [await objectOf(page, await labelOf(page, 'Classics')), await objectOf(page, await labelOf(page, 'Ideas'))]
  await finger('pointerdown', back.x, back.y)
  await pass(page, 500)
  await finger('pointermove', (back.x + start.x) / 2, (back.y + start.y) / 2)
  await finger('pointermove', start.x, start.y)
  await finger('pointerup', start.x, start.y)
  await expect.poll(order).toEqual(before)
  await expect(slip(page)).toHaveCount(0)
  await expectStill(page)
})

test('a new shelf and a new ribbon that the server refuses keep their text, and the slip says why', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await press(page, 'spare')
  const field = page.getByRole('textbox', { name: 'Name of the shelf' })
  await page.keyboard.type('Poetry')
  await page.evaluate(() => {
    window.room.failNextChange()
  })
  await page.keyboard.press('Enter')
  await expect(page.locator('#label-note')).toHaveAttribute('data-problem', 'true')
  await expect(field).toHaveValue('Poetry')
  await expect(page.getByRole('region', { name: /^Poetry/ })).toHaveCount(0)
  await field.press('Enter')
  await expect(page.getByRole('region', { name: 'Poetry, 0 books' })).toHaveCount(1)
  await rest(page)

  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('button', { name: 'New ribbon' }).click()
  await page.keyboard.type('For the train')
  await page.evaluate(() => {
    window.room.failNextChange()
  })
  await page.keyboard.press('Enter')
  await expect(slip(page)).toBeVisible()
  const name = page.getByRole('textbox', { name: 'Name of the ribbon' })
  await expect(name).toHaveValue('For the train')
  await slip(page).getByRole('button', { name: 'Put away' }).click()
  await name.press('Enter')
  await expect(book.getByRole('button', { name: 'Status: For the train' })).toHaveCount(1)
  await rest(page)
})

test('a screen reader hears each save in the book', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await page.keyboard.type('May 2024')
  await page.keyboard.press('Enter')
  await expect(announced(page)).toHaveText('The line of May 2024 is on the card.')
  await book.getByRole('button', { name: 'Stamp the format' }).click()
  await book.getByRole('button', { name: 'Audiobook', exact: true }).click()
  await expect(announced(page)).toHaveText('The stamp says Audiobook.')
  await book.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('button', { name: 'Postponed', exact: true }).click()
  await expect(announced(page)).toHaveText('The ribbon is Postponed now.')
})

test('without WebGL, the lists have the labels, the crate, and the ribbon', { tag: NIGHTLY }, async ({ page }) => {
  await openWithoutScene(page)
  await page.getByRole('button', { name: 'Label of the shelf Classics' }).click()
  await page.getByRole('textbox', { name: 'Name of the shelf' }).fill('Old friends')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: /^Old friends/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'New shelf' })).toBeVisible()
  await item(page, 'Hyperion').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  await page.getByRole('button', { name: /^Hyperion by .* From / }).click()
  await page.getByRole('button', { name: /^Put it back on / }).click()
  await expect(item(page, 'Hyperion')).toHaveCount(1)
  await item(page, 'Foundation').click()
  await page.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('button', { name: 'Postponed', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Status: Postponed' })).toBeVisible()
})

test('the ribbon card touches nothing on its way, also in a high window with much floor', { tag: NIGHTLY }, async ({ page }) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await open(page, 0)
    const book = await openBook(page, 'Foundation')
    await expectSolid(page, `${String(width)}x${String(height)}`, async () => {
      await book.getByRole('button', { name: /^Status/ }).click()
      await rest(page)
      await page.keyboard.press('Escape')
      await expect(page.locator('.ribbon-card')).toHaveCount(0)
    })
  }
})

test('nothing covers the ribbon of the open book, from the head of the page to its free end', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const check = async (name: string) => {
    for (const [width, height] of WINDOWS) {
      await page.setViewportSize({ width, height })
      await rest(page)
      const ribbon = await page.evaluate(() => window.room.findRibbonGaps())
      const box = await page.locator('.page-title').boundingBox()
      if (!ribbon || !box) throw new Error('There is no ribbon.')
      const at = `${name} ${String(width)}x${String(height)}`
      expect(ribbon.gaps, at).toEqual([])
      // The cover is a little larger than the pages.
      expect(Math.abs(ribbon.top - box.y) / box.height, at).toBeLessThan(0.04)
      expect(ribbon.bottom, at).toBeGreaterThan(box.y + box.height * 1.02)
    }
    await page.setViewportSize({ width: 1150, height: 650 })
    await rest(page)
  }
  for (const title of ['Foundation', 'Dune']) {
    const book = await openBook(page, title)
    await check(title)
    await page.keyboard.press('Escape')
    await expect(book).toHaveCount(0)
    await rest(page)
  }
  await turnLampOff(page)
  await openBook(page, 'Foundation')
  await check('lamp off')
})

test('the mark for the focus shows only while the reader moves with the keyboard', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  /** The marks on the thing with the focus: the picture behind it, its shadow, and an outline that isn't transparent. */
  const marks = () =>
    page.evaluate(() => {
      const element = document.activeElement
      if (!element || element === document.body) return null
      const { backgroundImage, boxShadow, outlineStyle, outlineColor } = getComputedStyle(element)
      return { hasPen: backgroundImage !== 'none' || boxShadow !== 'none', hasLine: outlineStyle !== 'none' && !/(, 0\)|transparent)$/.test(outlineColor) }
    })
  const back = book.locator('.page-back')
  await back.focus()
  expect(await marks(), 'the book after a press of the pointer').toEqual({ hasPen: false, hasLine: false })
  const write = book.getByRole('button', { name: 'Write a line' })
  await write.click()
  await expect(book.getByRole('textbox', { name: 'Date read' })).toBeFocused()
  expect(await marks(), 'the field after a press of the pointer').toEqual({ hasPen: false, hasLine: false })
  await page.keyboard.press('Tab')
  expect((await marks())?.hasPen, 'after the key Tab').toBe(true)
  await page.mouse.move(2, 2)
  await page.mouse.down()
  await page.mouse.up()
  await expect(page.locator('html')).not.toHaveAttribute('data-keys')
})
