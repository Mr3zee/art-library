import { expect } from '@playwright/test'
import type { Mesh, Object3D } from 'three'
import { findProblems, lift, NIGHTLY, objectOf, open, openWithoutScene, places, pointOf, rest, START_LIMIT, test, WINDOWS } from './room.ts'

test('the text of the open book is on its pages at each size of the window', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const { x, y } = await pointOf(page, 'Foundation')
  await page.mouse.click(x, y)
  const book = page.getByRole('dialog', { name: 'Foundation' })
  await expect(book).toHaveAttribute('data-ready', 'true')
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height })
    await rest(page)
    const { card, title, dialog, group } = await page.evaluate(() => {
      const boxOf = (selector: string) => {
        const { left, right, top, bottom } = document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect()
        return { left, right, top, bottom }
      }
      return { card: boxOf('.page-card'), title: boxOf('.page-title'), dialog: boxOf('.page'), group: window.room.openBook }
    })
    const name = `${String(width)}x${String(height)}`
    expect(dialog.left >= -1 && dialog.right <= width + 1 && dialog.top >= -1 && dialog.bottom <= height + 1, name).toBe(true)
    if (!group) throw new Error('There is no open book.')
    // The fold of the 3D book, and the middle of the card on its page.
    expect(Math.abs(group.fold - (dialog.left + dialog.right) / 2), name).toBeLessThan(2)
    expect(Math.abs(group.top - dialog.top), name).toBeLessThan(2)
    expect(Math.abs((card.left + card.right) / 2 - (dialog.left + group.fold) / 2), name).toBeLessThan(2)
    expect(title.left >= group.fold - 2 && title.right <= dialog.right + 1, name).toBe(true)
  }
})

test('the duster sorts a shelf, and all books come to their boards', { tag: NIGHTLY }, async ({ page }) => {
  await open(page)
  await page.locator('[data-object="duster"]').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu', { name: 'Sort the shelf Mixed' })).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menu', { name: 'Sort the shelf The long shelf' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Author' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator('[aria-live]')).toContainText('The long shelf is tidy.')
  await expect(page.locator('[data-object="duster"]')).toBeFocused()
  await rest(page)
  expect(await findProblems(page)).toEqual([])
})

test('the sounds play into a volume of 0, and the bell closes the audio', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const audio = () =>
    page.evaluate(() => {
      const contexts = Reflect.get(window, 'audioContexts') as AudioContext[]
      return { isSilent: Reflect.get(window, 'silent') === true, states: contexts.map((context) => context.state) }
    })
  // The audio can be there before the first press, but it has no work.
  const { isSilent, states } = await audio()
  expect({ isSilent, isRunning: states.includes('running') }).toEqual({ isSilent: true, isRunning: false })
  const { x, y } = await page.evaluate(() => window.room.object('bell') ?? { x: 0, y: 0 })
  await page.mouse.click(x, y)
  const sounds = page.getByRole('switch', { name: 'Sounds' })
  await expect(sounds).not.toBeChecked()
  await expect.poll(async () => (await audio()).states.every((state) => state === 'closed')).toBe(true)
  await page.mouse.click(x, y)
  await expect(sounds).toBeChecked()
  await expect.poll(async () => (await audio()).states.length).toBeGreaterThan(0)
})

test('the lamp turns off, and the next visit remembers it', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const lamp = page.getByRole('switch', { name: 'Lamp' })
  await expect(lamp).toBeChecked()
  const { x, y } = await page.evaluate(() => window.room.object('lamp') ?? { x: 0, y: 0 })
  await page.mouse.click(x, y)
  await expect(lamp).not.toBeChecked()
  await rest(page)
  expect(await page.evaluate(() => window.room.isLampOn)).toBe(false)
  await page.reload()
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await rest(page)
  await expect(lamp).not.toBeChecked()
  await lamp.press('Enter')
  await expect(lamp).toBeChecked()
})

test('the room comes back after the graphics card stops', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const before = await places(page)
  await page.evaluate(() => {
    const extension = window.room.engine.renderer.getContext().getExtension('WEBGL_lose_context')
    Object.assign(window, { extension })
    extension?.loseContext()
  })
  await expect(page.locator('.mirror-visible')).toBeVisible()
  await page.evaluate(() => {
    const extension = Reflect.get(window, 'extension') as WEBGL_lose_context | null
    extension?.restoreContext()
  })
  await expect(page.locator('.mirror-visible')).toHaveCount(0)
  await page.waitForFunction(() => window.room.books.length > 0 && !window.room.isMoving)
  expect(await places(page)).toEqual(before)
})

test('without WebGL, the library is a list that opens its books', { tag: NIGHTLY }, async ({ page }) => {
  await page.addInitScript(() => {
    const original = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (this: HTMLCanvasElement, ...values: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...values: unknown[]) {
      return values[0] === 'webgl2' ? null : original.apply(this, values)
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  await page.goto('/')
  const button = page.getByRole('button', { name: 'Hyperion by Dan Simmons' })
  await expect(button).toBeVisible()
  await button.click()
  const book = page.getByRole('dialog', { name: 'Hyperion' })
  await expect(book.getByText('Bantam Books')).toBeVisible()
  await book.getByRole('button', { name: 'Put back' }).click()
  await expect(book).toHaveCount(0)
})

for (const [width, columns] of [[1150, 2], [390, 1]] as const) {
  test(`without WebGL, the things of the room are on cards of the same width as the shelves, ${String(width)} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.addInitScript(() => {
      const original = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (this: HTMLCanvasElement, ...values: unknown[]) => unknown
      Object.assign(HTMLCanvasElement.prototype, { getContext(this: HTMLCanvasElement, ...values: unknown[]) { return values[0] === 'webgl2' ? null : original.apply(this, values) } })
    })
    await page.goto('/')
    await expect(page.locator('.mirror-visible [data-object="lamp"]')).toBeVisible()
    const { cards, loose, cut } = await page.locator('.mirror-visible').evaluate((lists) => ({
      cards: [...lists.querySelectorAll('section')].map((card) => card.getBoundingClientRect()).map(({ left, width }) => ({ left: Math.round(left), width: Math.round(width) })),
      loose: [...lists.querySelectorAll<HTMLElement>('[data-object]')].filter((thing) => !thing.closest('section li')).map(({ dataset }) => dataset['object']),
      cut: lists.scrollWidth - lists.clientWidth,
    }))
    expect(loose, 'These things are on no card.').toEqual([])
    expect(new Set(cards.map(({ width }) => width)).size, 'All cards have the same width.').toBe(1)
    expect(new Set(cards.map(({ left }) => left)).size, 'The cards are in columns.').toBe(columns)
    expect(cut).toBe(0)
  })
}

test('without WebGL, no letter of a title is cut off', { tag: NIGHTLY }, async ({ page }) => {
  await openWithoutScene(page)
  for (const title of ['The Fellowship of the Ring', "The Hitchhiker's Guide to the Galaxy", 'Hyperion']) {
    await page.getByRole('button', { name: title }).first().click()
    const book = page.getByRole('dialog', { name: title })
    // The box of the font has all letters with their upper and lower ends. The box of the title cuts what is outside of it.
    const { below, isWhole } = await book.getByRole('heading', { name: title }).evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const lowest = Math.max(...[...range.getClientRects()].map(({ bottom }) => bottom))
      return { below: lowest - element.getBoundingClientRect().bottom, isWhole: element.scrollHeight <= element.clientHeight }
    })
    expect(below, title).toBeLessThanOrEqual(0.5)
    expect(isWhole, title).toBe(true)
    await book.getByRole('button', { name: 'Put back' }).click()
    await expect(book).toHaveCount(0)
  }
})

test('a book in the hand goes back when the graphics card stops', { tag: NIGHTLY }, async ({ page }) => {
  await open(page, 0)
  const before = await places(page)
  await lift(page, await pointOf(page, 'Neuromancer'))
  await page.mouse.move(400, 420, { steps: 4 })
  await page.evaluate(() => {
    const extension = window.room.engine.renderer.getContext().getExtension('WEBGL_lose_context')
    extension?.loseContext()
    setTimeout(() => extension?.restoreContext(), 500)
  })
  await expect(page.locator('.mirror-visible')).toBeVisible()
  await expect(page.locator('.mirror-visible')).toHaveCount(0)
  await page.waitForFunction(() => window.room.books.length > 0 && !window.room.isMoving)
  expect(await page.evaluate(() => window.room.books.some(({ mode }) => mode === 'hand'))).toBe(false)
  expect(await places(page)).toEqual(before)
  await page.mouse.up()
  await rest(page)
  expect(await places(page)).toEqual(before)
})

for (const [name, url] of [['books', '/?books=300'], ['films', '/?room=films&books=300']] as const) {
  test(`the furniture makes the floor dark where it stands, ${name}`, async ({ page }) => {
    await page.goto(url)
    await page.waitForFunction(() => 'room' in window, null, { timeout: START_LIMIT })
    await rest(page)
    // The edge of the light of the lamp goes over the floor. So each place is compared with itself without the shades, and not with the open floor.
    const shares = await page.evaluate(() => {
      const { engine } = window.room
      const { room: { floor, bookcase, cart }, materials, rig: { camera } } = engine
      engine.setQuality({ pixelRatio: 1, shadowSize: 2048, shadowEvery: 1, lightEvery: 1 }, 1)
      const shades: Object3D[] = []
      engine.root.traverse((object: Object3D & Partial<Pick<Mesh, 'material'>>) => {
        if (object.visible && (object.material === materials.shade || object.material === materials.footShade)) shades.push(object)
      })
      /** The brightness of the floor along a line from the wall to the reader. */
      const readFloor = (x: number) => {
        camera.fov = 24
        camera.position.set(x - 60, floor + 330, 1900)
        camera.lookAt(x, floor + 60, 0)
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld()
        const picture = engine.takePicture().read()
        const { drawingBufferWidth: width, drawingBufferHeight: height } = engine.renderer.getContext()
        return Array.from({ length: 24 }, (_, step) => {
          const row = Array.from({ length: 21 }, (_, column) => {
            const at = camera.position.clone().set(x + (column - 10) * 6, floor, -120 + step * 10).project(camera)
            const pixel = (Math.floor(((at.y + 1) / 2) * height) * width + Math.floor(((at.x + 1) / 2) * width)) * 4
            return (picture[pixel] ?? 0) * 0.299 + (picture[pixel + 1] ?? 0) * 0.587 + (picture[pixel + 2] ?? 0) * 0.114
          })
          return row.reduce((sum, value) => sum + value, 0) / row.length
        })
      }
      const darkest = (x: number) => {
        const shaded = readFloor(x)
        for (const shade of shades) shade.visible = false
        const plain = readFloor(x)
        for (const shade of shades) shade.visible = true
        return Math.min(...shaded.map((value, index) => value / (plain[index] ?? 0)))
      }
      return { bookcase: darkest(bookcase.left + (bookcase.right - bookcase.left) * 0.3), cart: darkest((cart.left + cart.right) / 2) }
    })
    // The bookcase has 0.69, and the wheels have less than 0.6. A floor without the shades has 1.
    expect(shares.bookcase, 'the bookcase').toBeLessThan(0.8)
    expect(shares.cart, 'the wheel').toBeLessThan(0.7)
  })
}

test('the duster is one drawing with few triangles, and its feathers follow its motion', async ({ page }) => {
  await open(page, 0)
  const head = await page.evaluate(() => {
    const { duster } = window.room.engine.objects
    const meshes: { triangles: number; isTransparent: boolean }[] = []
    duster.group.traverse((object) => {
      if (!('isMesh' in object)) return
      const { geometry, material } = object as unknown as { geometry: { index: { count: number } | null }; material: { transparent: boolean; forceSinglePass: boolean } }
      // Two passes would draw the feathers in a wrong order.
      if (material.transparent && !material.forceSinglePass) throw new Error('The feathers need one pass.')
      meshes.push({ triangles: (geometry.index?.count ?? 0) / 3, isTransparent: material.transparent })
    })
    return meshes
  })
  expect(head.filter((each) => each.isTransparent)).toHaveLength(1)
  expect(head.reduce((sum, { triangles }) => sum + triangles, 0)).toBeLessThan(40_000)

  const textures = await page.evaluate(() => window.room.stats.textures)
  const { x, y } = await objectOf(page, 'duster')
  await page.mouse.move(x, y)
  await rest(page)
  await page.mouse.click(x, y)
  await page.mouse.move(x - 300, y + 60, { steps: 6 })
  await expect.poll(() => page.evaluate(() => Math.abs(window.room.engine.materials.featherBend.value))).toBeGreaterThan(0.005)
  await page.keyboard.press('Escape')
  await rest(page)
  await expect.poll(() => page.evaluate(() => Math.abs(window.room.engine.materials.featherBend.value))).toBeLessThan(0.02)
  await page.setViewportSize({ width: 1000, height: 600 })
  await rest(page)
  expect(await page.evaluate(() => window.room.stats.textures)).toBe(textures)
})
