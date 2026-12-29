import { expect, type Page } from '@playwright/test'
import type { BookcaseView } from 'art-library-client'
import { readSheet } from './contrast.ts'
import { compareFrames, result, tooLarge } from './keptPicture.ts'
import { budgetsOf, expectFramesInBudgets } from './frameBudgets.ts'
import { countPrograms, installRecorder, record } from './recorder.ts'
import { announced, findProblems, lift, logDifference, MOST_DIFFERENT, MOST_VALUES, NIGHTLY, pass, press, rest, restTexts, slip, START_LIMIT, test } from './room.ts'
import { openHome, visit } from './visits.ts'
import { expectSolid } from './watch.ts'

/** Both rooms have the same rules, and each one has the widths and the parts of its own kind. */
const ROOMS = ['books', 'films'] as const
type RoomName = (typeof ROOMS)[number]
type Position = 'standing' | 'lying' | 'face-out'

async function openRoom(page: Page, room: RoomName, options = 'books=300') {
  await page.goto(`/?room=${room}&${options}`)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
  await rest(page)
}

/** The things on the boards of the view, from the left to the right. */
const itemsOf = (page: Page) => page.evaluate(() => {
  const { engine, openings } = window.room
  const { field } = engine
  return field.visible
    .filter(({ place, mode }) => place.area === 'bookcase' && mode === 'shelf')
    .map(({ place, position, front }) => {
      const { left, right, bottom, top } = front
      const [low, high] = [engine.project(left, bottom, 0), engine.project(right, top, 0)]
      return { itemId: place.book.itemId, title: place.book.title, isCase: place.book.case != null, row: place.row, board: place.board, x: place.x, position, stack: place.stack?.id ?? null, below: place.stack?.below ?? 0, left: low.x, right: high.x, top: high.y, bottom: low.y }
    })
    .filter(({ top, bottom }) => top > openings.bookcase.top - 4 && bottom < openings.bookcase.bottom + 4)
    .sort((a, b) => a.board - b.board || a.x - b.x || a.below - b.below)
})
type Item = Awaited<ReturnType<typeof itemsOf>>[number]
const middleOf = ({ left, right, top, bottom }: Item) => ({ x: (left + right) / 2, y: (top + bottom) / 2 })
const find = async (page: Page, itemId: string): Promise<Item> => {
  const found = (await itemsOf(page)).find((each) => each.itemId === itemId)
  if (!found) throw new Error(`The item ${itemId} isn't in the view.`)
  return found
}
const positionOf = async (page: Page, itemId: string): Promise<Position> => (await find(page, itemId)).position
const mirrored = (page: Page, itemId: string) => page.locator(`.mirror [data-item="${itemId}"]`)

/** What a test wants of a board: the millimeters that are free at its right end, and the number of its items. The travel case of a series never lies. */
interface Wanted { free: [number, number]; items: number; position?: Position; hasCases?: boolean }
/** Space for a stack and for an item that shows its front. A can is much thicker than most books. */
const WIDE: Record<RoomName, Wanted> = { books: { free: [300, Infinity], items: 5 }, films: { free: [325, Infinity], items: 3 } }
const FULL: Wanted = { free: [0, 60], items: 5 }

/** Goes to a board that fits, wherever it is in the library. @returns its items from the left to the right */
async function seek(page: Page, wanted: Wanted): Promise<Item[]> {
  const found = await page.evaluate(({ free: [least, most], items, position, hasCases }) => {
    const { field, room, travels } = window.room.engine
    const boards = new Map<string, { board: number; ids: string[]; right: number; end: number; positions: string[]; cases: number }>()
    for (const place of field.places) {
      if (place.area !== 'bookcase') continue
      const end = room.bays.find(({ left, right }) => place.x >= left - 1 && place.x < right)?.right ?? 0
      const key = `${String(place.board)} ${String(end)}`
      const board = boards.get(key) ?? { board: place.board, ids: [], right: 0, end, positions: [], cases: 0 }
      board.ids.push(place.book.itemId)
      board.positions.push(place.position ?? 'standing')
      if (place.book.case) board.cases++
      board.right = Math.max(board.right, field.spaceOf(place).right)
      boards.set(key, board)
    }
    const board = [...boards.values()].find(({ ids, right, end, positions, cases }) => (hasCases !== false || cases === 0) && ids.length >= items && end - right >= least && end - right <= most && (!position || positions.includes(position)))
    if (!board) return null
    const { row, visibleRows } = room
    const now = Math.round(travels.bookcase.position / row)
    if (board.board < now || board.board >= now + visibleRows) travels.bookcase.stepBy(board.board - now)
    return board
  }, wanted)
  if (!found) throw new Error('No board of the library has this space.')
  await page.mouse.move(3, 3)
  await rest(page)
  return (await itemsOf(page)).filter(({ itemId }) => found.ids.includes(itemId))
}

/** The three ways to turn an item. */
const WAYS = {
  key: async (page: Page, { itemId }: Item) => {
    await mirrored(page, itemId).focus()
    await page.keyboard.press('r')
  },
  'right click': async (page: Page, { itemId }: Item) => {
    const { x, y } = middleOf(await find(page, itemId))
    await page.mouse.click(x, y, { button: 'right' })
  },
  'second finger': async (page: Page, { itemId }: Item) => {
    const { x, y } = middleOf(await find(page, itemId))
    await finger(page, 'pointerdown', 71, x, y)
    await finger(page, 'pointerdown', 72, x + 90, y + 20)
    await finger(page, 'pointerup', 72, x + 90, y + 20)
    await finger(page, 'pointerup', 71, x, y)
  },
} as const

const finger = (page: Page, type: string, pointerId: number, x: number, y: number) => page.evaluate(([type, pointerId, x, y]) => {
  document.querySelector('canvas')?.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, pointerType: 'touch', isPrimary: pointerId === 71, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 }))
}, [type, pointerId, x, y] as const)

async function turn(page: Page, itemId: string, times = 1) {
  for (let count = 0; count < times; count++) {
    await mirrored(page, itemId).focus()
    await page.keyboard.press('r')
    await rest(page)
  }
}

/** The hand carries an item to a point of the window. */
async function drag(page: Page, itemId: string, to: { x: number; y: number }) {
  await lift(page, middleOf(await find(page, itemId)))
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.mouse.up()
  await rest(page)
}

/** Where each item of the library is, without its height in a stack. */
const placesOf = (page: Page) => page.evaluate(() => Object.fromEntries(window.room.engine.field.places.map(({ book, area, board, x, position = 'standing' }) => [book.itemId, `${area} ${String(board)} ${x.toFixed(1)} ${position}`])))

async function expectWhole(page: Page) {
  // The thing under the pointer is a little out of its row.
  await page.mouse.move(3, 3)
  await rest(page)
  expect(await findProblems(page)).toEqual([])
  const { most, count } = logDifference(await page.evaluate(() => window.room.engine.comparePicture()))
  expect(most, 'The kept picture is not the room.').toBeLessThanOrEqual(MOST_DIFFERENT)
  expect(count).toBeLessThanOrEqual(MOST_VALUES)
}

for (const room of ROOMS) for (const way of ['key', 'right click', 'second finger'] as const) test(`a reader turns an item with each input: ${way}, ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const chosen = (await seek(page, WIDE[room]))[2]
  if (!chosen) throw new Error('The board is empty.')
  for (const position of ['lying', 'face-out', 'standing'] as const) {
    await expectSolid(page, `to ${position}`, () => WAYS[way](page, chosen))
    expect(await positionOf(page, chosen.itemId)).toBe(position)
    await expectWhole(page)
  }
  await expect(page.locator('.page')).toHaveCount(0)
})

/** An item with a drawn title that never showed its front. */
async function neverShown(page: Page, room: RoomName): Promise<string> {
  const drawn = await page.evaluate(() => window.room.engine.field.places.flatMap(({ book, position = 'standing' }) => (position !== 'standing' || book.smallCoverUrl || book.mediumCoverUrl ? [] : [book.itemId])))
  const { itemId } = (await seek(page, { ...WIDE[room], hasCases: false })).find((each) => drawn.includes(each.itemId)) ?? {}
  if (itemId === undefined) throw new Error('The board has no item without a picture.')
  return itemId
}

for (const room of ROOMS) test(`the first turn of an item has the print on its cover in each frame: ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const itemId = await neverShown(page, room)
  // In each frame of the motion, the picture has to change when the print goes away. So the test also finds a print that is there and that nobody sees.
  await page.evaluate((itemId) => {
    const { engine } = window.room
    const actors = Reflect.get(engine.field, 'actors') as Map<string, { drawn: { part: { mesh: import('three').InstancedMesh; shares: import('three').InstancedBufferAttribute }; rules: { hasPictures?: true }; index: number }[] }>
    const seen: { facing: number; front: number; most: number }[] = []
    const draw = engine.draw.bind(engine)
    engine.draw = () => {
      draw()
      const body = actors.get(itemId)?.drawn.find(({ rules }) => rules.hasPictures)
      if (!body) return
      const { part: { mesh, shares }, index } = body
      const front = shares.getX(index)
      const read = (value: number) => {
        shares.setX(index, value)
        shares.clearUpdateRanges()
        shares.needsUpdate = true
        return engine.takePicture().read()
      }
      const without = read(0)
      const most = read(front).reduce((most, value, at) => Math.max(most, Math.abs(value - (without[at] ?? 0))), 0)
      // Z of the side of the item: 0 when the reader sees it from its edge, and 1 from its front.
      seen.push({ facing: mesh.instanceMatrix.array[index * 16 + 2] ?? 0, front, most })
    }
    Object.assign(window, { seen })
  }, itemId)
  await turn(page, itemId, 2)
  expect(await positionOf(page, itemId)).toBe('face-out')
  const seen = await page.evaluate(() => Reflect.get(window, 'seen') as { facing: number; front: number; most: number }[])
  expect(seen.length).toBeGreaterThan(20)
  expect(Math.min(...seen.map(({ front }) => front)), 'the print on the front').toBeGreaterThan(0)
  const turned = seen.filter(({ facing }) => facing > 0.01)
  expect(turned.length).toBeGreaterThan(5)
  expect(Math.min(...turned.map(({ most }) => most)), 'the print in the picture').toBeGreaterThan(60)
})

for (const room of ROOMS) test(`a cover keeps its print while the item turns its front away: ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const itemId = await neverShown(page, room)
  await turn(page, itemId, 2)
  expect(await positionOf(page, itemId)).toBe('face-out')
  // It looks at each frame that the room draws, until the item stands and is at rest.
  await page.evaluate((itemId) => {
    const { engine } = window.room
    const seen: { front: number; edge: number; isSharp: boolean; ribbon: number[] | null }[] = []
    const draw = engine.draw.bind(engine)
    engine.draw = () => {
      draw()
      const found = engine.field.visible.find(({ place }) => place.book.itemId === itemId)
      if (found) seen.push({ ...found.prints, isSharp: found.isSharp, ribbon: found.ribbon })
    }
    Object.assign(window, { seen })
  }, itemId)
  await turn(page, itemId)
  expect(await positionOf(page, itemId)).toBe('standing')
  const seen = await page.evaluate(() => Reflect.get(window, 'seen') as { front: number; edge: number; isSharp: boolean; ribbon: number[] | null }[])
  expect(seen.length).toBeGreaterThan(10)
  expect(Math.min(...seen.map(({ front }) => front)), 'the print on the front').toBeGreaterThan(0)
  expect(new Set(seen.map(({ front }) => front)).size, 'the print on the front stays the same').toBe(1)
  expect(seen.filter(({ isSharp }) => !isSharp), 'the print keeps its pixels').toEqual([])
  expect(Math.min(...seen.map(({ edge }) => edge)), 'the text on the edge').toBe(1)
  // The ribbon has its complete width and length in each frame: it goes around the corner, and none folds away or grows.
  const ribbons = seen.flatMap(({ ribbon }) => (ribbon ? [ribbon] : []))
  for (const ribbon of ribbons) for (const column of [0, 4]) expect(Math.hypot(...ribbon.slice(column, column + 3))).toBeCloseTo(1, 3)
})

// The test looks for a frame with the ribbon at the corner. A slow computer jumps over the corner, and the way of the ribbon is the same.
test.describe('with the same time for each frame', () => {
  test.use({ clock: 'counted' })
  test('a book has one ribbon, which goes around the corner at its foot while the book turns', async ({ page }) => {
    await openRoom(page, 'books')
    const board = await seek(page, { ...WIDE.books, hasCases: false })
    const itemId = await page.evaluate((ids) => window.room.engine.field.places.find(({ book, position = 'standing' }) => position === 'standing' && ids.includes(book.itemId) && book.ribbon)?.book.itemId ?? null, board.map(({ itemId }) => itemId))
    if (itemId === null) throw new Error('No book of the board has a ribbon.')
    await turn(page, itemId)
    // The place of the ribbon in its book, in each frame: how far it is around the corner.
    await page.evaluate((itemId) => {
      const { engine } = window.room
      const seen: { angle: number; x: number; y: number; z: number; thickness: number }[] = []
      const draw = engine.draw.bind(engine)
      engine.draw = () => {
        draw()
        const found = engine.field.visible.find(({ place }) => place.book.itemId === itemId)
        if (!found?.ribbon) return
        const { matrix, ribbon, size } = found
        const dot = (a: number, b: number) => [0, 1, 2].reduce((sum, row) => sum + (ribbon[a + row] ?? 0) * (matrix[b + row] ?? 0), 0)
        const inBook = (axis: number) => [0, 1, 2].reduce((sum, row) => sum + ((ribbon[12 + row] ?? 0) - (matrix[12 + row] ?? 0)) * (matrix[axis + row] ?? 0), 0)
        seen.push({ angle: Math.atan2(-dot(0, 8), dot(0, 0)), x: inBook(0), y: inBook(4), z: inBook(8), thickness: size[0] })
      }
      Object.assign(window, { seen })
    }, itemId)
    await turn(page, itemId)
    expect(await positionOf(page, itemId)).toBe('face-out')
    const seen = await page.evaluate(() => Reflect.get(window, 'seen') as { angle: number; x: number; y: number; z: number; thickness: number }[])
    expect(seen.length).toBeGreaterThan(10)
    for (const { y } of seen) expect(y, 'the ribbon comes out at the foot').toBeCloseTo(0, 2)
    expect(seen[0]?.angle).toBeCloseTo(0, 3)
    const last = seen.at(-1)
    if (!last) throw new Error('No frame.')
    expect(last.angle).toBeCloseTo(Math.PI / 2, 2)
    expect(last.x).toBeCloseTo(last.thickness, 1)
    expect(last.z).toBeLessThan(0)
    expect(seen.some(({ angle }) => angle > 0.2 && angle < 1.3), 'a frame with the ribbon at the corner').toBe(true)
  })
})

for (const room of ROOMS) test(`the light on an item comes from its place, so it doesn't jump when the item lands: ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const [chosen] = await seek(page, { ...WIDE[room], hasCases: false })
  if (!chosen) throw new Error('The board is empty.')
  await turn(page, chosen.itemId)
  expect(await positionOf(page, chosen.itemId)).toBe('lying')
  // An item in the air has the number of the free space, and in one frame it gets the number of its board.
  const change = await page.evaluate((itemId) => {
    const { engine } = window.room
    const actor = engine.field.visible.find(({ place }) => place.book.itemId === itemId)
    if (!actor) throw new Error('The item is not near the view.')
    const FREE = 2
    const read = () => engine.takePicture().read()
    const before = read()
    const actors = Reflect.get(engine.field, 'actors') as Map<string, { drawn: { part: { traits: import('three').InstancedBufferAttribute }; index: number }[] }>
    const numbers = actors.get(itemId)?.drawn.map(({ part: { traits }, index }) => {
      const number = traits.getW(index)
      traits.setW(index, FREE)
      traits.clearUpdateRanges()
      traits.needsUpdate = true
      return number
    }) ?? []
    const after = read()
    return { numbers, most: after.reduce((most, value, at) => Math.max(most, Math.abs(value - (before[at] ?? 0))), 0) }
  }, chosen.itemId)
  expect(change.numbers.length).toBeGreaterThan(0)
  expect(change.numbers).not.toContain(2)
  expect(change.most, 'the largest change of a pixel, of 255').toBeLessThanOrEqual(2)
})

/** The part of the window that changes without the ribbon of a book, and the foot and the head of its spine there, in CSS pixels. */
const ribbonOf = (page: Page, itemId: string) => page.evaluate((itemId) => {
  const { engine } = window.room
  type Drawn = { rules: { name: string }; index: number; part: { sizes: import('three').InstancedBufferAttribute } }
  const actors = Reflect.get(engine.field, 'actors') as Map<string, { drawn: Drawn[] }>
  const ribbon = actors.get(itemId)?.drawn.find(({ rules }) => rules.name === 'ribbon')
  const found = engine.field.visible.find(({ place }) => place.book.itemId === itemId)
  if (!ribbon || !found) throw new Error('The book has no ribbon.')
  const before = engine.takePicture().read()
  const { sizes } = ribbon.part
  const show = (wide: number) => {
    sizes.setX(ribbon.index, wide)
    sizes.clearUpdateRanges()
    sizes.needsUpdate = true
  }
  const wide = sizes.getX(ribbon.index)
  show(0)
  const after = engine.takePicture().read()
  show(wide)
  engine.takePicture()
  const { drawingBufferWidth, drawingBufferHeight } = engine.renderer.getContext()
  const ratio = engine.renderer.getPixelRatio()
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity]
  for (let at = 0; at < after.length; at += 4) {
    if (Math.abs((after[at] ?? 0) - (before[at] ?? 0)) + Math.abs((after[at + 1] ?? 0) - (before[at + 1] ?? 0)) < 40) continue
    const [x, y] = [((at / 4) % drawingBufferWidth) / ratio, (drawingBufferHeight - 1 - Math.floor(at / 4 / drawingBufferWidth)) / ratio]
    ;[left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)]
  }
  const { matrix, size } = found
  const pointAt = (x: number, y: number) => {
    const [a = 0, b = 0, c = 0] = [0, 1, 2].map((row) => (matrix[row] ?? 0) * x + (matrix[4 + row] ?? 0) * y + (matrix[12 + row] ?? 0))
    return engine.project(a, b, c)
  }
  return { left, right, top, bottom, foot: pointAt(size[0] / 2, 0), head: pointAt(size[0] / 2, size[1]) }
}, itemId)

test('the ribbon of a shut book hangs out at the foot, when the book stands, lies, and shows its front', async ({ page }) => {
  await openRoom(page, 'books')
  const board = await seek(page, { ...WIDE.books, hasCases: false })
  const itemId = await page.evaluate((ids) => window.room.engine.field.places.find(({ book, position = 'standing' }) => position === 'standing' && ids.includes(book.itemId) && book.ribbon && book.ribbon.status !== 'NOT_STARTED')?.book.itemId ?? null, board.map(({ itemId }) => itemId))
  if (itemId === null) throw new Error('No book of the board has a long ribbon.')
  for (const position of ['standing', 'lying', 'face-out'] as const) {
    expect(await positionOf(page, itemId)).toBe(position)
    const { left, right, top, bottom, foot, head } = await ribbonOf(page, itemId)
    expect(right, `${position}: the ribbon shows`).toBeGreaterThan(left)
    expect((bottom - top) / (right - left), `${position}: it hangs down`).toBeGreaterThan(1)
    if (position === 'lying') expect(Math.abs((left + right) / 2 - foot.x), 'it is at the foot, and not at the head').toBeLessThan(Math.abs(head.x - foot.x) * 0.15)
    else expect(top, `${position}: it is below the foot`).toBeGreaterThan(foot.y - 3)
    await turn(page, itemId)
  }
})

test('no ribbon covers the words of a shelf label', async ({ page }) => {
  await openRoom(page, 'books')
  await seek(page, { ...WIDE.books, hasCases: false })
  const books = await page.evaluate(() => {
    const { engine } = window.room
    const labels = engine.objects.labels.places
    const { opening } = engine.room
    const top = opening.top + engine.travels.bookcase.position
    return engine.field.visible.flatMap(({ place, size, pose, mode }) => {
      const label = labels.find(({ x, y }) => mode === 'shelf' && place.area === 'bookcase' && place.book.ribbon && Math.abs(pose.y - y - top) < 20 && pose.x < x + 40 && pose.x + size[0] > x - 40)
      // The words begin 5.5 mm below the board.
      return label && pose.y > opening.bottom && pose.y < opening.top ? [{ itemId: place.book.itemId, words: engine.project(label.x, pose.y - 5.5, 3).y }] : []
    })
  })
  expect(books.length).toBeGreaterThan(0)
  for (const { itemId, words } of books) expect((await ribbonOf(page, itemId)).bottom).toBeLessThan(words + 1)
})

/** The items of the board, and where the ones are now that went to another board. */
async function pushedFrom(page: Page, items: Item[], before: Record<string, string>) {
  const after = await placesOf(page)
  const boardIn = (places: Record<string, string>, itemId: string) => Number(places[itemId]?.split(' ')[1])
  return items.map(({ itemId }) => itemId).filter((itemId) => boardIn(after, itemId) === boardIn(before, itemId) + 1)
}

for (const room of ROOMS) test(`a turn on a full board pushes the last items to the next board: ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const items = await seek(page, FULL)
  const chosen = items[1]
  if (!chosen) throw new Error('The board is empty.')
  const before = await placesOf(page)
  for (const position of ['lying', 'face-out'] as const) {
    await expectSolid(page, `to ${position}`, () => WAYS['right click'](page, chosen))
    expect(await positionOf(page, chosen.itemId)).toBe(position)
    const pushed = await pushedFrom(page, items, before)
    expect(pushed.length).toBeGreaterThan(0)
    expect(pushed, 'The last items go, and no other one.').toEqual(items.slice(-pushed.length).map(({ itemId }) => itemId))
    await expect(announced(page)).toContainText(chosen.title)
    await expectWhole(page)
    const { frames } = await page.evaluate(() => window.room)
    await pass(page, 1500)
    expect(await page.evaluate(() => window.room.frames), 'Items at rest draw nothing.').toBe(frames)
  }
  await expectSolid(page, 'it stands, and the others come back', () => WAYS['right click'](page, chosen))
  expect(await placesOf(page)).toEqual(before)
  await expectWhole(page)
})

for (const room of ROOMS) test(`the last item of a full board goes to the next board, and the view follows it: ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const items = await seek(page, FULL)
  const last = items.at(-1)
  if (!last) throw new Error('The board is empty.')
  // The board of the item is the last one of the view.
  await page.evaluate((board) => {
    const { travels, room } = window.room.engine
    travels.bookcase.stepBy(board - room.visibleRows + 1 - Math.round(travels.bookcase.position / room.row))
  }, last.board)
  await rest(page)
  await expectSolid(page, 'the item changes its board', () => turn(page, last.itemId))
  const moved = await find(page, last.itemId)
  expect([moved.board, moved.position]).toEqual([last.board + 1, 'lying'])
  await expect(mirrored(page, last.itemId)).toBeFocused()
  await expectWhole(page)
})

for (const room of ROOMS) test(`a turn on another device pushes the same items here: ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const items = await seek(page, FULL)
  const chosen = items[1]
  if (!chosen) throw new Error('The board is empty.')
  const before = await placesOf(page)
  // The open item of this device is on the same board, so its place moves only after it is back.
  await mirrored(page, items[0]?.itemId ?? '').press('Enter')
  await expect(page.locator('.page')).toHaveAttribute('data-ready', 'true')
  await rest(page)
  await expectSolid(page, 'the change comes while an item is open', async () => {
    await page.evaluate((itemId) => window.room.changeElsewhere('TURN', itemId), chosen.itemId)
    await expect(mirrored(page, chosen.itemId)).toHaveText(/, lying$/)
    await page.keyboard.press('Escape')
    await expect.poll(() => page.evaluate(() => window.room.engine.pulled.awayId)).toBeNull()
  })
  expect(await positionOf(page, chosen.itemId)).toBe('lying')
  expect((await pushedFrom(page, items, before)).length).toBeGreaterThan(0)
  await expectWhole(page)
})

for (const room of ROOMS) test(`lying items make a stack, and the largest stack takes no more: ${room}`, { tag: NIGHTLY }, async ({ page }) => {
  // Among 300 films, each board with this space has the case of a series too.
  await openRoom(page, room, room === 'films' ? 'books=2000' : 'books=300')
  const items = await seek(page, { free: [190, Infinity], items: 7, hasCases: false })
  for (const [index, { itemId }] of items.entries()) {
    await expectSolid(page, `item ${String(index + 1)} lies down`, () => turn(page, itemId))
  }
  const lying = (await itemsOf(page)).filter(({ itemId, position }) => position === 'lying' && items.some((each) => each.itemId === itemId))
  const stacks = [...new Set(lying.map(({ stack }) => stack))]
  const sizes = stacks.map((stack) => lying.filter((each) => each.stack === stack).length)
  if (process.env['BUDGET_LOG']) console.log(room, items.length, sizes.join())
  expect(Math.max(...sizes)).toBeLessThanOrEqual(8)
  expect(Math.max(...sizes)).toBeGreaterThan(3)
  // The cans are thick, so the height of the board is the limit of their stack.
  if (room === 'films') {
    const heightOf = (itemIds: string[]) => page.evaluate((itemIds) => itemIds.reduce((sum, itemId) => sum + (window.room.engine.field.bookOf(itemId)?.thicknessMm ?? NaN), 0), itemIds)
    const most = await page.evaluate(() => {
      const { engine } = window.room
      return (Reflect.get(engine, 'whole') as BookcaseView).shape.canSpaceMm - (engine.field.kind.stack?.air ?? NaN)
    })
    let isFull = false
    for (let count = 0; count < 3 && !isFull; count++) {
      const now = await itemsOf(page)
      const stack = now.filter(({ stack }) => stack === stacks[0])
      const top = stack.at(-1)
      const next = now.filter(({ board, position, isCase }) => board !== top?.board && position === 'standing' && !isCase).at(-1)
      if (!top || !next) throw new Error('There is no can for the top of the stack.')
      isFull = await heightOf([...stack, next].map(({ itemId }) => itemId)) > most
      await expectSolid(page, isFull ? 'a can finds a full stack' : 'a can goes on top of the stack', () => drag(page, next.itemId, { x: (top.left + top.right) / 2, y: top.top + 4 }))
      expect((await itemsOf(page)).filter(({ stack }) => stack === top.stack)).toHaveLength(stack.length + (isFull ? 0 : 1))
    }
    expect(isFull, 'The stack never got full.').toBe(true)
  }
  const second = lying.find(({ below }) => below > 0)
  if (!second) throw new Error('Nothing lies on another item.')
  await expect(mirrored(page, second.itemId)).toHaveText(/, lying, second from the bottom$/)
  await expectSolid(page, 'an item leaves the middle of the stack', () => turn(page, second.itemId))
  await expectWhole(page)
})

test('a thin book leaves the stack below two others and goes in front of its shelf to the next board, and it touches nothing', async ({ page }) => {
  await openRoom(page, 'books', 'books=300&turned=1')
  const lying = (await itemsOf(page)).filter(({ position }) => position === 'lying')
  const [bottom] = lying
  const stack = lying.filter(({ stack }) => stack === bottom?.stack).toSorted((a, b) => a.below - b.below)
  expect(stack).toHaveLength(4)
  const thin = stack[1]
  if (!thin) throw new Error('The stack has no second book.')
  await expectSolid(page, 'the book leaves the stack', () => turn(page, thin.itemId))
  expect((await itemsOf(page)).filter(({ stack }) => stack === bottom?.stack)).toHaveLength(3)
})

for (const room of ROOMS) test(`turned items stay right in all that the room does: ${room}`, { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, room, 'books=2000&turned=1')
  await expectWhole(page)
  const turned = (await itemsOf(page)).filter(({ position }) => position !== 'standing')
  expect(turned.length).toBeGreaterThan(3)
  await expectSolid(page, 'the lever', async () => { await press(page, 'lever'); await rest(page); await press(page, 'lever') })
  await expectSolid(page, 'the lamp', async () => { await press(page, 'lamp'); await rest(page); await press(page, 'lamp') })
  await rest(page)
  for (const wanted of ['lying', 'face-out'] as const) {
    const one = (await itemsOf(page)).find(({ position }) => position === wanted) ?? (await seek(page, { free: [0, Infinity], items: 1, position: wanted })).find(({ position }) => position === wanted)
    if (!one) throw new Error(`Nothing is ${wanted}.`)
    await expectSolid(page, `${wanted}: to the crate`, async () => {
      const { x, y } = middleOf(await find(page, one.itemId))
      const over = await page.evaluate(() => {
        const { engine } = window.room
        return engine.project(engine.room.crate.x, engine.room.floor + 150, 0)
      })
      await lift(page, { x, y })
      await page.mouse.move(over.x, over.y, { steps: 10 })
      await page.mouse.up()
      await rest(page)
    })
  }
  await expectWhole(page)
})

for (const room of ROOMS) test(`the drag puts an item onto a stack, and between others it stands: ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const items = await seek(page, { free: [250, Infinity], items: 5 })
  const [a, b, , , last] = items
  if (!a || !b || !last) throw new Error('The board has too few items.')
  await turn(page, a.itemId)
  await turn(page, b.itemId)
  const stack = await find(page, b.itemId)
  await expectSolid(page, 'an item goes onto the stack', () => drag(page, last.itemId, { x: (stack.left + stack.right) / 2, y: stack.top }))
  const moved = await find(page, last.itemId)
  expect([moved.position, moved.stack]).toEqual(['lying', (await find(page, a.itemId)).stack])
  const others = (await itemsOf(page)).filter(({ board, position, itemId }) => board === stack.board && position === 'standing' && itemId !== last.itemId)
  const [before, after] = others
  if (!before || !after) throw new Error('The board has too few standing items.')
  const free = (await itemsOf(page)).find(({ board, position }) => board !== stack.board && position === 'standing')
  if (!free) throw new Error('The view has one board only.')
  await expectSolid(page, 'an item goes between two standing ones', () => drag(page, free.itemId, { x: after.left, y: middleOf(after).y }))
  expect(await positionOf(page, free.itemId)).toBe('standing')
})

for (const room of ROOMS) test(`an open item goes back to its position, and no input turns it while it is open: ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const [a, b, c] = await seek(page, WIDE[room])
  if (!a || !b || !c) throw new Error('The board has too few items.')
  // The first item is in a stack below the second one, and the third one shows its front.
  await turn(page, a.itemId)
  await turn(page, b.itemId)
  await turn(page, c.itemId, 2)
  const before = await placesOf(page)
  const [below, above] = [await find(page, a.itemId), await find(page, b.itemId)]
  expect([below.position, above.position, above.stack, (await find(page, c.itemId)).position]).toEqual(['lying', 'lying', below.stack, 'face-out'])
  const away = () => page.evaluate(() => window.room.engine.pulled.awayId)
  for (const [name, item] of [['at the bottom of a stack', a], ['on top of a stack', b], ['with its front to the room', c]] as const) {
    const home = await find(page, item.itemId)
    await expectSolid(page, `${name}: it opens`, () => mirrored(page, item.itemId).press('Enter'))
    await expect(page.locator('.page')).toHaveAttribute('data-ready', 'true')
    await rest(page)
    await page.keyboard.press('r')
    for (const { x, y } of [a, b, c].map(middleOf)) await page.evaluate(([x, y]) => {
      document.querySelector('canvas')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))
    }, [x, y] as const)
    await rest(page)
    expect(await away(), `${name}: an input to turn it closes it.`).toBe(item.itemId)
    expect(await placesOf(page), name).toEqual(before)
    await expectWhole(page)
    await expectSolid(page, `${name}: it goes back`, async () => {
      await page.keyboard.press('Escape')
      await expect.poll(away).toBeNull()
    })
    expect(await placesOf(page), name).toEqual(before)
    const back = await find(page, item.itemId)
    expect([back.position, back.stack, back.below]).toEqual([home.position, home.stack, home.below])
    await expectWhole(page)
  }
})

test('a right click turns an item in the hand, and it lands in this position', async ({ page }) => {
  await openRoom(page, 'books')
  const items = await seek(page, WIDE.books)
  const [first, , chosen] = items
  if (!first || !chosen) throw new Error('The board has too few items.')
  await lift(page, middleOf(chosen))
  await page.mouse.move(first.left + 2, middleOf(first).y, { steps: 12 })
  await rest(page)
  await page.evaluate(() => { document.querySelector('canvas')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
  await rest(page)
  expect(await page.evaluate(() => window.room.books.filter(({ mode }) => mode === 'hand').length)).toBe(1)
  await page.mouse.up()
  await rest(page)
  expect(await positionOf(page, chosen.itemId)).toBe('lying')
  await expectWhole(page)
})

test('tidying up keeps each position, and the way back restores the order', async ({ page }) => {
  await openRoom(page, 'books')
  const items = await seek(page, WIDE.books)
  const [a, b, c] = items
  if (!a || !b || !c) throw new Error('The board has too few items.')
  await turn(page, a.itemId)
  await turn(page, c.itemId, 2)
  const before = await placesOf(page)
  const dust = async (name: RegExp) => {
    await page.locator('[data-object="duster"]').focus()
    await page.keyboard.press('Enter')
    await page.locator('[role="menuitem"]').filter({ hasText: name }).first().press('Enter')
    await rest(page)
  }
  await dust(/title/i)
  const tidy = await placesOf(page)
  expect(tidy, 'The order of the user was the one of the titles.').not.toEqual(before)
  for (const [{ itemId }, position] of [[a, 'lying'], [c, 'face-out']] as const) expect(tidy[itemId]).toMatch(new RegExp(` ${position}$`))
  await expectWhole(page)
  await dust(/^As it was/)
  expect(await placesOf(page)).toEqual(before)
  await expectWhole(page)
})

for (const room of ROOMS) test(`each frame of a turn is the same as a complete new picture: ${room}`, { tag: NIGHTLY }, async ({ page }) => {
  await openRoom(page, room)
  await compareFrames(page)
  for (const [board, wanted] of [['with free space', WIDE[room]], ['that is full', FULL]] as const) {
    const chosen = (await seek(page, wanted))[2]
    if (!chosen) throw new Error('The board is empty.')
    await result(page)
    for (const name of ['to lying', 'to its front', 'to standing']) {
      await turn(page, chosen.itemId)
      const { checked, differences } = await result(page)
      expect(checked, `${name}, on a board ${board}`).toBeGreaterThan(10)
      expect(differences.filter(tooLarge), `${name}, on a board ${board}`).toEqual([])
    }
  }
})

test('a guest sees how the items of a friend are, and no key and no press turns them', async ({ page }) => {
  await openHome(page, 'turned=1')
  await visit(page, 'mila', 'Mila Stern, mila@a.example')
  const before = await placesOf(page)
  const items = await itemsOf(page)
  expect(new Set(items.map(({ position }) => position))).toEqual(new Set(['standing', 'lying', 'face-out']))
  const lying = items.filter(({ position }) => position === 'lying')
  await expect(mirrored(page, lying[0]?.itemId ?? '')).toHaveText(/, lying, at the bottom/)
  for (const wanted of ['standing', 'lying', 'face-out']) {
    const one = items.find(({ position }) => position === wanted)
    if (!one) throw new Error(`Nothing is ${wanted}.`)
    await WAYS.key(page, one)
    await rest(page)
    await WAYS['right click'](page, one)
    await rest(page)
    expect(await placesOf(page), wanted).toEqual(before)
  }
  await expect(page.locator('.page')).toHaveCount(0)
  await expectWhole(page)
})

for (const room of ROOMS) test(`the mirror says how each item is, and the keys are enough: ${room}`, async ({ page }) => {
  await openRoom(page, room)
  const items = await seek(page, WIDE[room])
  const [a, b] = items
  if (!a || !b) throw new Error('The board has too few items.')
  const words = await mirrored(page, a.itemId).textContent()
  await turn(page, a.itemId)
  await expect(mirrored(page, a.itemId)).toHaveText(`${words ?? ''}, lying`)
  await expect(announced(page)).toHaveText(`${a.title} lies.`)
  await expect(mirrored(page, a.itemId)).toBeFocused()
  await turn(page, b.itemId)
  await expect(mirrored(page, a.itemId)).toHaveText(/, lying, at the bottom$/)
  await expect(mirrored(page, b.itemId)).toHaveText(/, lying, second from the bottom$/)
  await turn(page, b.itemId)
  await expect(mirrored(page, b.itemId)).toHaveText(/, with its front to the room$/)
  await mirrored(page, a.itemId).focus()
  await page.keyboard.press('ArrowRight')
  await expect(mirrored(page, b.itemId)).toBeFocused()
})

test('a turn that was not saved goes back, and the slip can try it again', async ({ page }) => {
  await openRoom(page, 'books')
  const chosen = (await seek(page, WIDE.books))[2]
  if (!chosen) throw new Error('The board is empty.')
  await page.evaluate(() => { window.room.failNextChange() })
  await turn(page, chosen.itemId)
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  expect(await positionOf(page, chosen.itemId)).toBe('standing')
  await page.getByRole('button', { name: 'Try again' }).click()
  await rest(page)
  expect(await positionOf(page, chosen.itemId)).toBe('lying')
})

for (const room of ROOMS) test(`a large library with stacks and fronts keeps the budgets: ${room}`, { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(countPrograms)
  await openRoom(page, room, 'books=2000&turned=1')
  await installRecorder(page)
  const budgets = await budgetsOf(page)
  // On a full board, the last items fly to the next one.
  const chosen = (await seek(page, FULL))[0]
  if (!chosen) throw new Error('The board is empty.')
  for (const name of ['to lying', 'to its front', 'to standing', 'the lever']) {
    const { frames } = await record(page, async () => { await (name === 'the lever' ? press(page, 'lever') : WAYS.key(page, chosen)) }, rest)
    expect(frames.length, name).toBeGreaterThan(0)
    expectFramesInBudgets(`${name}, ${room}`, frames, budgets)
  }
  await restTexts(page)
  await rest(page)
  const stats = await page.evaluate(() => window.room.stats)
  if (process.env['BUDGET_LOG']) console.log(room, JSON.stringify(stats), JSON.stringify(budgets))
  for (const key of ['lights', 'textures', 'textBytes'] as const) expect.soft(stats[key], key).toBeLessThanOrEqual(budgets[key])
  const frames = await page.evaluate(() => window.room.frames)
  await pass(page, 800)
  expect(await page.evaluate(() => window.room.frames), 'Items at rest draw nothing.').toBe(frames)
})

for (const room of ROOMS) test.describe(() => {
  test.use({ deviceScaleFactor: 2 })

  test(`the rating on a front is readable: ${room}`, { tag: NIGHTLY }, async ({ page }) => {
    await openRoom(page, room, 'books=2000&turned=1')
    /** The stickers with a rating on the fronts of the view. */
    const stickers = () => page.evaluate(() => {
      const { engine } = window.room
      const { kind, visible } = engine.field
      return visible.flatMap(({ place, position, mode, pose }) => {
        const size = kind.sizeOf(place.book)
        const box = position === 'face-out' && mode === 'shelf' && place.area === 'bookcase' ? kind.marksOf(place.book, size, position).rating : null
        if (!box) return []
        const [[, low, far], [, high, near]] = box
        const [start, end] = [engine.project(pose.x - near, pose.y + high, pose.z + size.thickness), engine.project(pose.x - far, pose.y + low, pose.z + size.thickness)]
        const inset = (end.x - start.x) * 0.15
        return [{ title: place.book.title, x: start.x + inset, y: start.y + inset, width: end.x - start.x - 2 * inset, height: end.y - start.y - 2 * inset }]
      })
    })
    let found: Awaited<ReturnType<typeof stickers>> = []
    for (let step = 0; step < 20 && found.length === 0; step++) {
      found = (await stickers()).filter(({ y, height }) => y > 60 && y + height < 560)
      if (found.length > 0) break
      await page.evaluate(() => { window.room.engine.travels.bookcase.stepBy(window.room.engine.room.visibleRows) })
      await rest(page)
    }
    expect(found.length, 'No front in the library has a rating.').toBeGreaterThan(0)
    for (const { title, ...clip } of found) {
      const { contrast } = await readSheet(page, clip)
      if (process.env['BUDGET_LOG']) console.log(room, title, contrast.toFixed(2), clip.width.toFixed(1))
      expect.soft(contrast, title).toBeGreaterThan(4.5)
    }
  })
})

test('in a narrow window, a finger holds an item and another one turns it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openRoom(page, 'books')
  const chosen = (await seek(page, WIDE.books)).find(({ left, right }) => left > 20 && right < 300)
  if (!chosen) throw new Error('The board has no item in the window.')
  await expectSolid(page, 'the item lies down', () => WAYS['second finger'](page, chosen))
  expect(await positionOf(page, chosen.itemId)).toBe('lying')
  // The kept picture isn't compared here, because the scroll before the turn leaves 2 other pixels in WebKit (D-F5-3).
  await rest(page)
  expect(await findProblems(page)).toEqual([])
})
