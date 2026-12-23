import { expect } from '@playwright/test'
import { ALONE, expectStill, findProblems, item, lift, NIGHTLY, open, openBook, places, pointOf, press, rest, rowOf, shelfOf, someBook, test, touch } from './room.ts'

test('the keyboard reaches, opens, and moves each book', async ({ page }) => {
  await open(page, 0)
  expect(await page.locator('.mirror [data-item]').count()).toBe(40)
  await page.keyboard.press('Tab')
  await expect(item(page, 'Dune')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(item(page, 'The Left Hand of Darkness')).toBeFocused()
  await page.keyboard.press('End')
  await expect(item(page, 'The Martian')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(item(page, 'Dune')).toBeFocused()

  await page.keyboard.press('Enter')
  const book = page.getByRole('dialog', { name: 'Dune' })
  await expect(book.getByRole('group', { name: 'Library card' })).toBeFocused()
  await expect(book).toHaveAttribute('data-ready', 'true')
  await page.keyboard.press('Tab')
  await expect(book.getByRole('button', { name: 'Write a line' })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(book.getByRole('button', { name: 'Put back' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(book.getByRole('group', { name: 'Library card' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(book).toHaveCount(0)
  await expect(item(page, 'Dune')).toBeFocused()
  await rest(page)
  expect(await findProblems(page)).toEqual([])

  const live = page.locator('[aria-live]')
  await page.keyboard.press('Space')
  await expect(live).toContainText('Dune over Other worlds, position 1 of 12')
  await page.keyboard.press('ArrowRight')
  await expect(live).toContainText('position 2 of 12')
  await page.keyboard.press('ArrowDown')
  await expect(live).toContainText('Dune over Classics')
  await page.keyboard.press('Escape')
  await expect(live).toContainText('Dune is back on Other worlds, position 1 of 12.')
  await rest(page)
  await expect(item(page, 'Dune')).toBeFocused()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await expect(live).toContainText(/Dune is on Classics, position \d+ of 15/)
  await rest(page)
  expect(await rowOf(page, 'Dune')).toBe('Classics, 15 books')
  await expect(item(page, 'Dune')).toBeFocused()
})

test('a click without a pointer opens a book', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  await item(page, 'Hyperion').evaluate((button: HTMLElement) => {
    button.click()
  })
  await expect(page.getByRole('dialog', { name: 'Hyperion' })).toHaveAttribute('data-ready', 'true')
})

test('a pointer carries a book to another shelf, and the cart refuses a book with reads', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const start = await pointOf(page, 'Neuromancer')
  const goal = await pointOf(page, 'Sapiens')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 4, start.y)
  expect(await page.evaluate(() => window.room.books.some((book) => book.mode === 'hand'))).toBe(false)
  await page.mouse.move(goal.x, goal.y, { steps: 12 })
  await page.waitForFunction(() => window.room.books.some((book) => book.mode === 'hand'))
  await page.mouse.up()
  await rest(page)
  expect(await rowOf(page, 'Neuromancer')).toBe('Ideas, 9 books')
  expect(await findProblems(page)).toEqual([])

  const read = await pointOf(page, 'Dune')
  const cart = await pointOf(page, 'The Road')
  await page.mouse.move(read.x, read.y)
  await page.mouse.down()
  await page.mouse.move(cart.x, cart.y, { steps: 12 })
  await expect(page.locator('[aria-live]')).toContainText('This book has a line on its card')
  await page.mouse.up()
  await rest(page)
  expect(await rowOf(page, 'Dune')).toBe('Other worlds, 11 books')
  expect(await findProblems(page)).toEqual([])

  // The number of the pointer isn't the same in all browsers.
  await page.evaluate(() => {
    window.addEventListener('pointerdown', (event) => Object.assign(window, { pointerId: event.pointerId }), true)
  })
  // Each of these puts the book back.
  for (const cancel of ['Escape', 'blur', 'contextmenu', 'pointercancel']) {
    const { x, y } = await pointOf(page, 'Foundation')
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(goal.x, goal.y, { steps: 8 })
    await page.waitForFunction(() => window.room.books.some((book) => book.mode === 'hand'))
    if (cancel === 'Escape') await page.keyboard.press('Escape')
    else {
      await page.evaluate((name) => {
        const pointerId = Number(Reflect.get(window, 'pointerId'))
        window.dispatchEvent(name === 'pointercancel' ? new PointerEvent(name, { pointerId }) : new Event(name))
      }, cancel)
    }
    await page.mouse.up()
    await rest(page)
    expect(await rowOf(page, 'Foundation'), cancel).toBe('Other worlds, 11 books')
    expect(await findProblems(page), cancel).toEqual([])
  }
})

test('a finger scrolls with a swipe, and lifts a book after a long press', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  const book = await someBook(page)
  await touch(page, 'pointerdown', book.x, book.y)
  for (let step = 1; step <= 10; step++) await touch(page, 'pointermove', book.x, book.y - step * 25)
  await touch(page, 'pointerup', book.x, book.y - 250)
  await rest(page)
  expect(await page.evaluate(() => window.room.scroll.bookcase)).toBeGreaterThan(100)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.evaluate(() => {
    window.room.scrollTo('bookcase', 0)
  })
  await rest(page)
  await touch(page, 'pointerdown', book.x, book.y)
  await page.waitForFunction(() => window.room.books.some((each) => each.mode === 'hand'))
  await touch(page, 'pointermove', book.x + 60, book.y)
  await touch(page, 'pointercancel', book.x + 60, book.y)
  await rest(page)
  expect(await page.evaluate(() => window.room.books.some((each) => each.mode === 'hand'))).toBe(false)
})

test('the lever and all other inputs stop on whole shelves', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  const shelf = () => page.evaluate(() => window.room.scroll.bookcase / window.room.scroll.row)
  const lever = page.getByRole('slider', { name: 'Lever of the bookcase' })
  const place = await page.evaluate(() => window.room.object('lever'))
  if (!place) throw new Error('There is no lever.')
  const x = (place.left + place.right) / 2

  await page.mouse.click(x, place.bottom - 14)
  await rest(page)
  expect(await shelf()).toBe(1)
  await expect(lever).toHaveAttribute('aria-valuenow', '2')
  await page.mouse.click(x, place.top + 6)
  await rest(page)
  expect(await shelf()).toBe(0)

  await page.mouse.move(x, place.y)
  await page.mouse.down()
  await page.mouse.move(x, place.y + 60, { steps: 4 })
  await page.waitForFunction(() => window.room.scroll.bookcase > 400)
  await page.mouse.up()
  await rest(page)
  expect(await shelf()).toBeGreaterThan(1)
  expect((await shelf()) % 1).toBe(0)

  await lever.focus()
  await page.keyboard.press('End')
  await rest(page)
  expect(await page.evaluate(() => window.room.scroll.bookcase === window.room.scroll.bookcaseLimit)).toBe(true)
  await page.keyboard.press('Home')
  await page.keyboard.press('PageDown')
  await rest(page)
  expect(await shelf()).toBe(2)
  await page.mouse.move(300, 300)
  for (let count = 0; count < 9; count++) await page.mouse.wheel(0, 77)
  await rest(page)
  expect(await shelf()).toBeGreaterThan(2)
  expect((await shelf()) % 1).toBe(0)
})

for (const area of ['bookcase', 'cart'] as const) {
  test(`a book at the edge of the ${area} moves the boards only while the pointer is there`, area === 'cart' ? { tag: NIGHTLY } : {}, async ({ page }) => {
    await open(page)
    const book = await someBook(page, area)
    const opening = await page.evaluate((area) => window.room.openings[area], area)
    const middle = (opening.top + opening.bottom) / 2
    const held = () => page.evaluate(() => window.room.books.find(({ mode }) => mode === 'hand')?.board)
    const under = (y: number) => page.evaluate(([x, y]) => window.room.boardAt(x, y), [book.x, y] as const)
    await lift(page, book)
    await page.mouse.move(book.x, opening.bottom - 12, { steps: 5 })
    await page.waitForFunction((area) => window.room.scroll[area] > window.room.scroll.row * 1.2, area)

    // The pointer goes back to the middle: the shelves stop, and the target is the board under the pointer.
    await page.mouse.move(book.x, middle - 60, { steps: 5 })
    await rest(page)
    const stop = await shelfOf(page, area)
    expect(stop % 1).toBe(0)
    expect(stop).toBeLessThan(5)
    // The layout can put a book at the end of a board to the start of the next one.
    expect(Math.abs((await held() ?? -9) - await under(middle - 60))).toBeLessThanOrEqual(1)
    await expectStill(page)
    expect(await shelfOf(page, area)).toBe(stop)

    // While the pointer waits at the edge, the target follows the boards.
    await page.mouse.move(book.x, opening.bottom - 12, { steps: 5 })
    await page.waitForFunction(([area, stop]) => window.room.scroll[area] > window.room.scroll.row * (stop + 1.2), [area, stop] as const)
    // The books change their boards only while the boards are still, so the library is ahead of the picture.
    await page.evaluate((itemId) => {
      window.addEventListener('pointerup', ({ clientX, clientY }) => {
        const { room } = window
        Object.assign(window, { shown: [room.boardAt(clientX, clientY), room.engine.wantedBoardOf(itemId)] })
      }, { capture: true, once: true })
    }, book.itemId)
    await page.mouse.up()
    await rest(page)
    const [board, target] = await page.evaluate(() => Reflect.get(window, 'shown') as [number, number])
    expect(Math.abs(target - board)).toBeLessThanOrEqual(1)
    expect((await shelfOf(page, area)) % 1).toBe(0)
    expect(await page.evaluate((itemId) => window.room.boards.get(itemId), book.itemId)).toBe(target)
    expect(await findProblems(page)).toEqual([])
    await expectStill(page)
  })
}

test('a book from the edge of its board does not start the shelves', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  const book = await someBook(page, 'bookcase', 1)
  const bottom = await page.evaluate(() => window.room.openings.bookcase.bottom)
  await lift(page, { x: book.x, y: bottom - 40 })
  await page.waitForTimeout(500)
  expect(await shelfOf(page)).toBe(0)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await rest(page)
  expect(await shelfOf(page)).toBe(0)
})

test('a key that stays down does its action one time', async ({ page }) => {
  await open(page, 0)
  const hold = async (key: string) => {
    for (let count = 0; count < 6; count++) await page.keyboard.down(key)
    await page.waitForTimeout(100)
    await page.keyboard.up(key)
  }
  const lamp = page.getByRole('switch', { name: 'Lamp' })
  for (const [key, isOn] of [['Enter', false], ['Enter', true], ['Space', false]] as const) {
    await lamp.focus()
    await hold(key)
    await expect(lamp, key).toBeChecked({ checked: isOn })
  }
  await item(page, 'Dune').focus()
  await hold('Space')
  await rest(page)
  expect(await page.evaluate(() => window.room.books.some(({ mode }) => mode === 'hand'))).toBe(true)
  // The arrow keys can repeat.
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('ArrowRight')
  await page.keyboard.up('ArrowRight')
  await expect(page.locator('[aria-live]')).toContainText('position 3 of 12')
  await hold('Space')
  await rest(page)
  expect(await page.evaluate(() => window.room.books.some(({ mode }) => mode === 'hand'))).toBe(false)
})

test('after a travel, the book under the resting pointer is the one that is out', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  const book = await someBook(page)
  const hovered = () => page.evaluate(([x, y]) => ({ out: window.room.hovered, under: window.room.bookAt(x, y) }), [book.x, book.y] as const)
  await page.mouse.move(book.x, book.y)
  await rest(page)
  expect(await hovered()).toEqual({ out: book.itemId, under: book.itemId })
  await page.mouse.wheel(0, 120)
  await page.waitForFunction(() => window.room.scroll.bookcase > 0)
  await rest(page)
  const { out, under } = await hovered()
  expect(out).toBe(under)
  expect(out).not.toBe(book.itemId)
  expect(await findProblems(page)).toEqual([])
  await expectStill(page)
})

test('the shelves stay under a slow finger, and a flick goes on to a whole shelf', { tag: ALONE }, async ({ page }) => {
  await open(page)
  const { x, y } = await someBook(page)
  // The middle of the bookcase front is 1 to 1 under the finger.
  const pixels = () => page.evaluate(() => (window.room.scroll.bookcase * window.innerHeight) / window.room.engine.rig.view.height)
  await touch(page, 'pointerdown', x, y)
  for (let step = 1; step <= 10; step++) await touch(page, 'pointermove', x, y - step * 4)
  await rest(page)
  expect(Math.abs((await pixels()) - 40)).toBeLessThan(1.5)
  await touch(page, 'pointermove', x, y - 75)
  await rest(page)
  expect(Math.abs((await pixels()) - 75)).toBeLessThan(1.5)
  await expectStill(page)
  await touch(page, 'pointerup', x, y - 75)
  await rest(page)
  expect(await shelfOf(page)).toBe(0)

  // The page sends the events of a flick itself, because the test is too slow for it.
  await page.evaluate(async ([x, y]) => {
    const send = (type: string, dy: number) =>
      document.querySelector('canvas')?.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 78, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y - dy, buttons: 1 }))
    send('pointerdown', 0)
    for (let step = 1; step <= 5; step++) {
      await new Promise((resolve) => setTimeout(resolve, 12))
      send('pointermove', step * 24)
    }
    send('pointerup', 120)
  }, [x, y] as const)
  await rest(page)
  expect(await shelfOf(page)).toBeGreaterThanOrEqual(1)
  expect((await shelfOf(page)) % 1).toBe(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expectStill(page)
})

test('the book of the keyboard stays in the view, and a page step moves the focus along', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  await page.keyboard.press('Tab')
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-item') ?? null)
  const isInView = () => page.evaluate(() => {
    const { top, bottom } = window.room.openings.bookcase
    const id = document.activeElement?.getAttribute('data-item')
    return window.room.books.some((book) => book.itemId === id && book.top > top - 4 && book.bottom < bottom + 4)
  })
  const first = await focused()
  await page.keyboard.press('PageDown')
  await rest(page)
  expect(await shelfOf(page)).toBe(2)
  expect(await focused()).not.toBe(first)
  expect(await isInView()).toBe(true)
  expect(await page.evaluate(() => window.room.focus)).toBe(await focused())

  await page.keyboard.press('Space')
  await page.mouse.move(300, 300)
  await page.mouse.wheel(0, 600)
  await page.keyboard.press('PageDown')
  await rest(page)
  expect(await shelfOf(page)).toBe(2)
  expect(await page.evaluate(() => window.room.books.some(({ mode, top, bottom }) => mode === 'hand' && top > 0 && bottom < window.innerHeight))).toBe(true)
  await page.keyboard.press('Escape')
  await rest(page)
  expect(await findProblems(page)).toEqual([])
})

test('the open book goes back with a press on the room and with Escape', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const before = await places(page)
  for (const [width, height] of [[1150, 650], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await rest(page)
    for (const way of ['room', 'Escape'] as const) {
      // In a narrow window, the focus moves the camera to the book.
      await item(page, 'Foundation').focus()
      await page.keyboard.press('Enter')
      const book = page.getByRole('dialog', { name: 'Foundation' })
      await expect(book).toHaveAttribute('data-ready', 'true')
      await rest(page)
      // No control is beside the book.
      const outside = await page.evaluate(() => {
        const { left, right, top, bottom } = document.querySelector('.page')?.getBoundingClientRect() ?? new DOMRect()
        return [...document.querySelectorAll('.page button')].filter((each) => {
          const box = each.getBoundingClientRect()
          return box.width > 0 && !each.matches('.page-ribbon') && (box.left < left - 1 || box.right > right + 1 || box.top < top - 1 || box.bottom > bottom + 1)
        }).length
      })
      expect(outside).toBe(0)
      if (way === 'room') await page.mouse.click(width / 2, height - 6)
      else await page.keyboard.press('Escape')
      await expect(book).toHaveCount(0)
      await expect(item(page, 'Foundation')).toBeFocused()
      await expectStill(page)
      expect(await places(page)).toEqual(before)
    }
  }
})

test('the empty place of the open book lights up under the mouse and takes the book back', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  // The open book must not cover its own place.
  const { x, y, title } = await page.evaluate(() => {
    const { left, top, bottom } = window.room.openings.bookcase
    const book = window.room.books.filter((each) => each.area === 'bookcase' && each.top > top && each.bottom < bottom && each.thickness > 14).sort((a, b) => a.left - b.left)[0]
    return { x: book ? (book.left + book.right) / 2 : left, y: book ? (book.top + book.bottom) / 2 : top, title: book?.title ?? '' }
  })
  await page.mouse.click(x, y)
  const book = page.getByRole('dialog', { name: title })
  await expect(book).toHaveAttribute('data-ready', 'true')
  await page.mouse.move(6, 6)
  await rest(page)
  expect(await page.evaluate(() => window.room.isGapMarked)).toBe(false)
  await page.mouse.move(x, y, { steps: 3 })
  await expect.poll(() => page.evaluate(() => window.room.isGapMarked)).toBe(true)
  await expectStill(page)
  await page.mouse.click(x, y)
  await expect(book).toHaveCount(0)
  expect(await page.evaluate(() => window.room.isGapMarked)).toBe(false)
  await expectStill(page)
})

test('a press on the book, its card, its ribbons, or the ink pad keeps the book open', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Foundation')
  const pressMiddle = async (selector: string) => {
    const box = await page.locator(selector).first().boundingBox()
    if (!box) throw new Error(`There is no ${selector}.`)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await rest(page)
    await expect(book).toHaveCount(1)
    await expect(book).toHaveAttribute('data-ready', 'true')
  }
  await pressMiddle('.page-title h2')
  await pressMiddle('.page-pocket')
  await pressMiddle('.page-card header')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await page.keyboard.type('May 2024')
  await rest(page)
  await pressMiddle('.ink-pad')
  await expect(book.getByRole('textbox', { name: 'Date read' })).toHaveValue('May 2024')
  await book.getByRole('button', { name: /^Status/ }).click()
  await rest(page)
  await pressMiddle('.ribbon-card h3')
  await expect(page.locator('.ribbon-card')).toHaveCount(1)
  // The first press beside the book closes only the ribbon card.
  await page.mouse.click(12, 320)
  await expect(page.locator('.ribbon-card')).toHaveCount(0)
  await expect(book).toHaveCount(1)
})

test('the invisible button puts the book back, and its focus mark goes around the book', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Dune')
  await page.keyboard.press('Shift+Tab')
  const button = book.getByRole('button', { name: 'Put back' })
  await expect(button).toBeFocused()
  const { mark, dialog, style } = await page.evaluate(() => {
    const boxOf = (selector: string) => {
      const { left, right, top, bottom } = document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect()
      return [left, right, top, bottom].map(Math.round)
    }
    return { mark: boxOf('.page-back'), dialog: boxOf('.page'), style: getComputedStyle(document.querySelector('.page-back') ?? document.body).outlineStyle }
  })
  expect(mark).toEqual(dialog)
  expect(style).toBe('solid')
  await page.keyboard.press('Enter')
  await expect(book).toHaveCount(0)
  await expect(item(page, 'Dune')).toBeFocused()
})

// React renders in a task of its own, and the browser can draw frames before it. A slow machine does that now and then.
test('a book gets the focus back when the page renders some frames late', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(() => {
    class LateChannel extends MessageChannel {
      constructor() {
        super()
        const { port2 } = this
        const send = port2.postMessage.bind(port2)
        port2.postMessage = (message: unknown) => {
          if ('isLate' in window) setTimeout(() => { send(message) }, 100)
          else send(message)
        }
      }
    }
    window.MessageChannel = LateChannel
  })
  await open(page, 0)
  const book = await openBook(page, 'Dune')
  await page.evaluate(() => { Object.assign(window, { isLate: true }) })
  await page.keyboard.press('Escape')
  await expect(book).toHaveCount(0)
  await expect(item(page, 'Dune')).toBeFocused()
})

// A fast user goes on while the label is on its way back. The label must not take the focus then, or the next key goes to it.
test('the keys go to the book that the user chose, also when the frames come late after a label closed', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (callback) => ('isLate' in window ? window.setTimeout(() => request(callback), 200) : request(callback))
  })
  await open(page, 0)
  await press(page, 'spare')
  const field = page.locator('.label-editor input, .paper input').first()
  await expect(field).toBeFocused()
  await rest(page)
  await page.evaluate(() => { Object.assign(window, { isLate: true }) })
  await page.keyboard.press('Escape')
  await expect(field).not.toBeFocused()
  await item(page, 'Neuromancer').focus()
  // The time of the late frames of the label.
  await page.waitForTimeout(400)
  await expect(item(page, 'Neuromancer')).toBeFocused()
  await page.keyboard.press('Space')
  await expect.poll(() => page.evaluate(() => window.room.books.some(({ mode }) => mode === 'hand'))).toBe(true)
})
