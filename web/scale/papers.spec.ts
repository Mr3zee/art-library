import { expect, type Page } from '@playwright/test'
import { ALONE, announced, expectStill, item, labelOf, NIGHTLY, objectOf, open, openBook, press, rest, slip, test, WINDOWS } from './room.ts'

const PAPER_TEXT = '.page-card *, .page-title *, .page-pocket *, .paper *'
const READABLE = 4.5

async function turnLampOff(page: Page) {
  await press(page, 'lamp')
  await expect.poll(() => page.evaluate(() => window.room.isLampOn)).toBe(false)
  await rest(page)
}

/**
 * The words with too little contrast. The color of a word comes from its style, and the paper is the brightest usual color
 * of the pixels around it on a screenshot without the words.
 */
async function findPaleWords(page: Page, name: string) {
  const texts = await page.evaluate((selector) => {
    const words = [...document.querySelectorAll<HTMLElement>(selector)].flatMap((element) => {
      const box = element.getBoundingClientRect()
      const isField = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      const own = isField ? element.value || element.placeholder : [...element.childNodes].filter((node) => node instanceof Text).map((node) => node.data).join('').trim()
      const style = getComputedStyle(element)
      if (!own || box.width < 4 || box.height < 4 || style.visibility === 'hidden' || element.closest('.visually-hidden')) return []
      const isHint = isField && element.value === ''
      const { color, opacity } = isHint ? getComputedStyle(element, '::placeholder') : style
      return [{ text: own.slice(0, 30), color, opacity: Number(opacity), box: { left: box.left, top: box.top, width: box.width, height: box.height } }]
    })
    const hidden = document.createElement('style')
    hidden.id = 'no-words'
    // The papers are on the canvas.
    hidden.textContent = '.page, .paper { visibility: hidden }'
    document.head.append(hidden)
    return words
  }, PAPER_TEXT)
  const image = (await page.screenshot({ scale: 'css' })).toString('base64')
  return page.evaluate(
    async ({ image, texts, name, least }) => {
      document.querySelector('#no-words')?.remove()
      const picture = new Image()
      picture.src = `data:image/png;base64,${image}`
      await picture.decode()
      const canvas = document.createElement('canvas')
      canvas.width = picture.width
      canvas.height = picture.height
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) return ['There is no canvas.']
      context.drawImage(picture, 0, 0)
      const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
      const luminance = (red: number, green: number, blue: number) => 0.2126 * linear(red / 255) + 0.7152 * linear(green / 255) + 0.0722 * linear(blue / 255)
      return texts.flatMap(({ text, color, opacity, box }) => {
        const [red = 0, green = 0, blue = 0] = (color.match(/[\d.]+/g) ?? []).map(Number)
        const { data } = context.getImageData(box.left, box.top, Math.max(1, box.width), Math.max(1, box.height))
        const tones: number[] = []
        for (let at = 0; at < data.length; at += 4) tones.push(luminance(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0))
        tones.sort((a, b) => a - b)
        const paper = tones[Math.floor(tones.length / 2)] ?? 0
        const ink = luminance(red, green, blue)
        const ratio = (Math.max(paper, ink) + 0.05) / (Math.min(paper, ink) + 0.05)
        return ratio < least || opacity < 0.99 ? [`${name}: "${text}" has ${ratio.toFixed(2)}`] : []
      })
    },
    { image, texts, name, least: READABLE },
  )
}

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
    await expect(slip(page)).toContainText('The book is removed.')
    await page.waitForTimeout(700)
    pale.push(...(await findPaleWords(page, 'slip')))
    await slip(page).getByRole('button', { name: 'Let it go' }).click()
    const unfinished = await openBook(page, 'Thinking, Fast and Slow')
    await look('book with the line "Not finished"')
    await page.keyboard.press('Escape')
    await expect(unfinished).toHaveCount(0)
    const book = await openBook(page, 'Foundation')
    await look('book')
    await book.getByRole('button', { name: 'Private note', exact: true }).click()
    await look('empty private note')
    // The page was hidden for the picture, so the field has no focus.
    await book.getByRole('textbox', { name: 'Private note' }).fill('Bob has it')
    await book.getByRole('button', { name: 'Write it down' }).click()
    await expect(book.getByRole('button', { name: /^Change the private note/ })).toBeEnabled()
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
      window.room.engine.pulled.setCovered(true)
    })
    await rest(page)
    expect(await page.evaluate(() => window.room.pageText)).toEqual({ picture: 1, elements: 0 })
    const picture = await look()
    await page.evaluate(() => {
      window.room.engine.pulled.setCovered(false)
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
      const { renderer } = window.room.engine
      const draw = renderer.render.bind(renderer)
      const frames: { picture: number; elements: number }[] = []
      Object.assign(window, { textFrames: frames })
      renderer.render = (...values: Parameters<typeof draw>) => {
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

test('the ink is on the picture of the page when the stamp lifts', { tag: [NIGHTLY, ALONE] }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await rest(page)
  const seen = await page.evaluate(async () => {
    const button = [...document.querySelectorAll<HTMLElement>('.entry .page-rating button')][7]
    const { ink } = window.room.engine.materials
    if (!button) return []
    /** How much ink the left edge of the ring has. */
    const inkOfRing = () => {
      const canvas = ink.uInk.value?.image as HTMLCanvasElement | undefined
      const page = document.querySelector('.page-ink')?.getBoundingClientRect()
      if (!canvas || !page) return 0
      const box = button.getBoundingClientRect()
      const scale = canvas.width / page.width
      const { data } = canvas.getContext('2d')?.getImageData((box.left - page.left - 1) * scale, (box.top + box.height / 2 - page.top) * scale, 4 * scale, 1) ?? { data: [] }
      return Math.max(0, ...data.filter((_, at) => at % 4 === 3))
    }
    const seen: { time: number; alpha: number }[] = []
    const start = performance.now()
    button.click()
    while (performance.now() - start < 620) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      seen.push({ time: performance.now() - start, alpha: inkOfRing() })
    }
    return seen
  })
  // The stamp hits the paper after 260 ms, and it is away from the number after 500 ms.
  expect(seen.filter(({ time }) => time < 200).every(({ alpha }) => alpha < 60)).toBe(true)
  expect(seen.filter(({ time }) => time > 500).every(({ alpha }) => alpha > 120)).toBe(true)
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

test('the focus goes to the free line after a line is crossed out', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  await book.locator('.page-line-edit').first().press('Enter')
  await book.getByRole('button', { name: 'Cross out' }).press('Enter')
  await expect(slip(page)).toContainText('The line is erased.')
  await expect(book.getByRole('button', { name: 'Write a line' })).toBeFocused()
})

test('the keyboard moves a shelf to the first and to the last place, and the typed name stays open', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await page.locator(`[data-object="${await labelOf(page, 'Ideas')}"]`).press('Enter')
  const field = page.getByRole('textbox', { name: 'Name of the shelf' })
  await field.fill('Half a na')
  for (const [way, last] of [['earlier', 'Ideas'], ['later', 'Wishlist cart']] as const) {
    const word = page.getByRole('button', { name: `Move the shelf one place ${way}` })
    await word.focus()
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press('Enter')
      await page.waitForTimeout(250)
    }
    await expect(word).toBeFocused()
    await expect(word).toHaveAttribute('aria-disabled', 'true')
    await expect(field).toHaveValue('Half a na')
    const names = await page.evaluate(() => [...document.querySelectorAll('.mirror section')].map((each) => each.getAttribute('aria-label')?.split(',')[0]))
    expect(way === 'earlier' ? names[0] : names.at(-1)).toBe(last)
  }
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(page.getByRole('region', { name: /^Ideas/ })).toHaveCount(1)
})

test('after two removals, the crate names and returns the last book', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const crate = page.locator('[data-object="crate"]')
  for (const title of ['Hyperion', 'Neuromancer']) {
    await item(page, title).focus()
    await page.keyboard.press('Space')
    await page.waitForFunction(() => window.room.books.some(({ mode }) => mode === 'hand'))
    await page.keyboard.press('Delete')
    await expect(crate).toHaveText(`Take ${title} back out of the crate`)
  }
  await expect.poll(() => page.evaluate(() => window.room.given)).toBe('Neuromancer')
  await crate.press('Enter')
  await expect(item(page, 'Neuromancer')).toHaveCount(1)
  await expect(item(page, 'Hyperion')).toHaveCount(0)
  await expect(crate).toHaveText('Crate for books to give away')
  await expectStill(page)
})

test('the slip leaves the crate and its tag free at each size', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  for (const [width, height] of [...WINDOWS, [1300, 700], [1440, 900], [1920, 1080], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    await item(page, 'Hyperion').focus()
    await page.keyboard.press('Space')
    await page.waitForFunction(() => window.room.books.some(({ mode }) => mode === 'hand'))
    await page.keyboard.press('Delete')
    await expect(slip(page)).toHaveAttribute('data-still', 'true')
    const { paper, crate } = await page.evaluate(() => {
      const { left, right, top, bottom } = document.querySelector('.slip')?.getBoundingClientRect() ?? new DOMRect()
      return { paper: { left, right, top, bottom }, crate: window.room.object('crate') }
    })
    if (!crate) throw new Error('There is no crate.')
    const size = `${String(width)}x${String(height)}`
    // In a narrow window, the camera moves to the side, so only the heights tell that the slip is never over the crate.
    const isAbove = paper.bottom <= (await objectOf(page, 'crate')).bottom - 40 && width < height
    expect(paper.left >= crate.right || paper.right <= crate.left || isAbove, size).toBe(true)
    expect(paper.left >= 0 && paper.right <= width && paper.top >= 0 && paper.bottom <= height, size).toBe(true)
    await slip(page).getByRole('button', { name: 'Take it back' }).click()
    await expect(slip(page)).toHaveCount(0)
  }
})

test('a finger on a label scrolls, and after a long press it moves the shelf with a slip to take it back', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const order = () => page.evaluate(() => [...document.querySelectorAll('.mirror section')].map((each) => each.getAttribute('aria-label')?.split(',')[0]))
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
  await page.waitForTimeout(500)
  await drag()
  expect(await order()).not.toEqual(before)
  await expect(slip(page)).toContainText('The shelf Classics has another place.')
  await slip(page).getByRole('button', { name: 'Take it back' }).click()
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
  await page.addInitScript(() => {
    const getContext = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (this: HTMLCanvasElement, ...values: unknown[]) => unknown
    Reflect.set(HTMLCanvasElement.prototype, 'getContext', function (this: HTMLCanvasElement, type: string, ...values: unknown[]) {
      return type.startsWith('webgl') ? null : getContext.call(this, type, ...values)
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Label of the shelf Classics' }).click()
  await page.getByRole('textbox', { name: 'Name of the shelf' }).fill('Old friends')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: /^Old friends/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'New shelf' })).toBeVisible()
  await item(page, 'Hyperion').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('Delete')
  await page.getByRole('button', { name: 'Take Hyperion back out of the crate' }).click()
  await expect(item(page, 'Hyperion')).toHaveCount(1)
  await item(page, 'Foundation').click()
  await page.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('button', { name: 'Postponed', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Status: Postponed' })).toBeVisible()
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
