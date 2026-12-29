import { expect, type Page } from '@playwright/test'
import { ELEMENTS } from '../catalog/elements.ts'
import { drawFrames } from '../catalog/frames.ts'
import { addStand, crop, frame, openDesk, rectOf, select, setGround, shootElement } from '../catalog/shots.ts'
import { isSamePicture, type Pixels } from '../catalog/look.ts'
import type { Ground } from '../catalog/stand.ts'
import type { WorldElement } from '../catalog/types.ts'
import { logDifference, MOST_DIFFERENT, MOST_VALUES, rest, test } from './room.ts'

/** The catalog of the elements shows each one alone, see `web/catalog/`. Two shoots of the same thing must give the same picture, or nobody can see what changed. */

// Some tests hold the clock, and the real one of the CI can't stand still.
test.use({ clock: 'counted' })

const find = (id: string): WorldElement => {
  const element = ELEMENTS.find((each) => each.id === id)
  if (!element) throw new Error(`The catalog has no element ${id}.`)
  return element
}

async function open(page: Page, element: WorldElement) {
  // The pointer stays where the last page had it, and a thing under it shines.
  await page.mouse.move(3, 3)
  await page.goto(element.url)
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0)
  await addStand(page)
}

/** The picture of the browser, so the words on the papers are in it too. */
async function take(page: Page, element: WorldElement): Promise<Buffer> {
  await setGround(page, element.ground)
  const rect = await rectOf(page)
  if (!rect) throw new Error(`${element.id} isn't there.`)
  return crop(page, frame(rect, 600, [400, 500]), 1, true, 1)
}

/** How many values of two pictures differ by more than the browser itself does, and how many colors the picture has. */
const compare = (page: Page, first: Buffer, second: Buffer) => page.evaluate(async ({ urls, limit }) => {
  const [a, b] = await Promise.all(urls.map(async (url) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 0, canvas.width, canvas.height).data
  }))
  if (!a || a.length !== b?.length) throw new Error('The pictures have two sizes.')
  const found = { count: 0, most: 0, colors: new Set<number>() }
  for (const [at, value] of a.entries()) {
    const difference = Math.abs(value - (b[at] ?? 0))
    found.most = Math.max(found.most, difference)
    if (difference > limit) found.count++
    if (at % 4 === 0) found.colors.add(value)
  }
  return { count: found.count, most: found.most, colors: found.colors.size }
}, { urls: [first, second].map((file) => `data:image/png;base64,${file.toString('base64')}`), limit: MOST_DIFFERENT })

const expectSame = async (page: Page, first: Buffer, second: Buffer) => {
  const found = logDifference(await compare(page, first, second))
  expect(found.count).toBeLessThanOrEqual(MOST_VALUES)
  // An empty ground has only a few colors.
  expect(found.colors).toBeGreaterThan(60)
}

for (const id of ['books-lever', 'paper-find-card']) {
  test(`the catalog shows ${id} alone, with the same picture each time`, async ({ page }) => {
    const element = find(id)
    const pictures: Buffer[] = []
    for (let round = 0; round < 2; round++) {
      await open(page, element)
      await element.states[0]?.go?.(page)
      await rest(page)
      await select(page, element, {})
      pictures.push(await take(page, element))
    }
    const [first, second] = pictures
    if (!first || !second) throw new Error('There are no two pictures.')
    await expectSame(page, first, second)
  })
}

test('the pointer is on its element in the picture of the day and of the night', async ({ page, browser, baseURL, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit can\'t write the WebP pictures of the catalog, which takes them with Firefox.')
  if (!baseURL) throw new Error('There is no server.')
  const drawers = find('books-drawers')
  const states = drawers.states.filter(({ name }) => name === 'One drawer, shut' || name === 'Under the pointer')
  const { shots, errors } = await shootElement(browser, baseURL, await openDesk(page.context()), { ...drawers, states, motions: [] })
  expect(errors).toEqual([])
  const pictureOf = (name: string) => {
    const file = shots.files.get(name)
    if (!file) throw new Error(`There is no picture ${name}.`)
    return file
  }
  // The drawer comes out a little under the pointer. In the night, the last thing that moved was the lamp.
  for (const light of ['day', 'night']) {
    const found = await compare(page, pictureOf(`one-drawer-shut-front-${light}.webp`), pictureOf(`under-the-pointer-front-${light}.webp`))
    expect(found.count, light).toBeGreaterThan(MOST_VALUES * 5)
  }
})

test('the catalog records the same frame of a motion each time', async ({ page }) => {
  const element = find('books-bell')
  const pictures: Buffer[] = []
  for (let round = 0; round < 2; round++) {
    await open(page, element)
    await select(page, element, {})
    const before = await take(page, element)
    await page.evaluate(() => { window.holdClock(true) })
    await element.motions[0]?.play(page, () => Promise.resolve())
    for (let frames = 0; frames < 20; frames++) await page.evaluate(() => window.stepClock())
    pictures.push(await take(page, element))
    // The bell swings, so this frame isn't the one at rest.
    expect((await compare(page, before, pictures.at(-1) ?? before)).count).toBeGreaterThan(MOST_VALUES * 5)
    // The bell is the switch of the sounds, and the browser keeps it for the next visit.
    await page.evaluate(() => {
      window.holdClock(false)
      localStorage.clear()
    })
  }
  const [first, second] = pictures
  if (!first || !second) throw new Error('There are no two pictures.')
  await expectSame(page, first, second)
})

test('a picture from the side has the words of a paper', async ({ page }) => {
  const element = find('desk')
  await open(page, element)
  await element.states[0]?.go?.(page)
  await rest(page)
  const pictures: Buffer[] = []
  for (const papers of [[], element.papers]) {
    await select(page, element, { papers })
    await setGround(page, element.ground)
    await page.evaluate(() => { window.stand.turn(26, 22, 800, 440, 2, true, true) })
    pictures.push(Buffer.from(await page.evaluate(() => window.stand.toFile(null)), 'base64'))
    await page.evaluate(() => { window.stand.showPage() })
  }
  const [without, withWords] = pictures
  if (!without || !withWords) throw new Error('There are no two pictures.')
  expect((await compare(page, without, withWords)).count).toBeGreaterThan(1000)
})

for (const id of ['books-duster', 'films-duster']) {
  test(`the light of a picture from the side takes no part of ${id} away`, async ({ page }) => {
    const element = find(id)
    await open(page, element)
    await select(page, element, {})
    await setGround(page, element.ground)
    // The number of pixels of the thing itself, first with the lights of the room only, and then with the light of the stand too.
    const [plain, lit] = await page.evaluate(() => [true, false].map((isPlain) => {
      window.stand.turn(34, 20, 800, 650, 1, false, true, isPlain)
      const mask = window.stand.mask(1)
      if (!mask) throw new Error('The thing has no mask.')
      const planes = Uint8Array.from(atob(mask.planes), (character) => character.charCodeAt(0))
      return planes.subarray(0, planes.length / 2).reduce((sum, byte) => sum + byte.toString(2).replaceAll('0', '').length, 0)
    }))
    if (plain === undefined || lit === undefined) throw new Error('There are no two pictures.')
    // The handle alone has fewer pixels than this.
    expect(plain).toBeGreaterThan(20_000)
    expect(Math.abs(lit - plain) / plain).toBeLessThan(0.02)
  })
}

test('another ground and other furniture around a thing are no other look of the thing itself',async ({ page }) => {
  // It stands on the bookcase.
  const element = find('desk-bell')
  await open(page, element)
  await element.states[0]?.go?.(page)
  await rest(page)
  await select(page, element, {})
  const rect = await rectOf(page)
  if (!rect) throw new Error('The bell is not there.')
  const view = frame(rect, 600, [400, 500])
  const look = async (parts: readonly string[], ground: Ground): Promise<Pixels> => {
    await select(page, element, { parts })
    await setGround(page, ground)
    await crop(page, view, 1, false, null)
    const { pixels, mask } = await page.evaluate(() => ({ pixels: [...window.stand.pixels], mask: window.stand.mask(1) }))
    if (!mask) throw new Error('The bell has no mask.')
    const planes = Buffer.from(mask.planes, 'base64')
    // The renderer gives the lowest row first.
    const row = mask.width * 4
    const data = Uint8Array.from(pixels, (_, at) => pixels[(mask.height - 1 - Math.floor(at / row)) * row + (at % row)] ?? 0)
    return { width: mask.width, height: mask.height, data, mask: { width: mask.width, height: mask.height, bits: planes.subarray(0, planes.length / 2), others: planes.subarray(planes.length / 2) } }
  }
  const whole = ({ width, height, data }: Pixels): Pixels => ({ width, height, data })
  const [first, second] = [await look(element.parts, 'air'), await look(['objects.deskBell'], 'floor')]
  expect(isSamePicture(whole(first), whole(second))).toBe(false)
  expect(isSamePicture(first, second, undefined, 'things')).toBe(false)
  expect(isSamePicture(first, second)).toBe(true)
  // The mask has the bell, and not everything or nothing.
  const share = (first.mask?.bits.reduce((sum, byte) => sum + byte.toString(2).replaceAll('0', '').length, 0) ?? 0) / (first.width * first.height)
  expect(share).toBeGreaterThan(0.1)
  expect(share).toBeLessThan(0.7)
})

for (const [id, state, least, most] of [
  // The holder hangs on a nail, some millimeters in front of the wall.
  ['books-spare-label', 0, 4, 8], ['films-spare-label', 0, 4, 8],
  // The back of the bookcase isn't at the wall.
  ['desk-bell', 0, 40, 70],
  ['books-way-sign', 1, 3, 9],
] as const) {
  test(`the wall behind ${id} is as far away as in its room, state ${String(state)}`, async ({ page }) => {
    const element = find(id)
    await open(page, element)
    const shown = element.states[state]
    if (!shown) throw new Error('The element has no such state.')
    await shown.go?.(page)
    await rest(page)
    await select(page, element, shown)
    await setGround(page, shown.ground ?? element.ground)
    const distance = await page.evaluate(() => window.stand.wallDistance)
    expect(distance).toBeGreaterThan(least)
    expect(distance).toBeLessThan(most)
  })
}

test('the shade that the room paints on the wall is behind its thing', async ({ page }) => {
  for (const [id, count] of [['books-bell', 1], ['books-duster', 1], ['books-note', 0]] as const) {
    const element = find(id)
    await open(page, element)
    await element.states[0]?.go?.(page)
    await rest(page)
    await select(page, element, {})
    await setGround(page, element.ground)
    expect(await page.evaluate(() => window.stand.shadeCount), id).toBe(count)
    // In the air, there is no wall for it.
    await setGround(page, 'air')
    expect(await page.evaluate(() => window.stand.shadeCount), id).toBe(0)
  }
})

test('a thing on the floor has the wall of its room behind it', async ({ page }) => {
  const onFloor = ['books-bookcase', 'books-lift', 'books-wheel', 'books-wheel-crank', 'books-crate', 'books-chair', 'films-cabinet', 'films-lift', 'films-crate', 'films-projector']
  // The speaker stands on the cabinet, which isn't in its picture.
  for (const id of [...onFloor, 'films-speaker']) {
    const element = find(id)
    await open(page, element)
    const [shown] = element.states
    await shown?.go?.(page)
    await rest(page)
    await select(page, element, shown ?? {})
    await setGround(page, 'floor')
    const { hasRoomWall, distance } = await page.evaluate(() => ({ hasRoomWall: window.stand.hasRoomWall, distance: window.stand.wallDistance }))
    expect.soft(hasRoomWall, id).toBe(onFloor.includes(id))
    expect.soft(distance, `${id} is in front of the wall`).toBeGreaterThanOrEqual(0)
  }
})

test('the shade on the floor is the one of the room, or the one of the stand for a thing without a shade', async ({ page }) => {
  for (const [id, count] of [['books-crate', 1], ['books-chair', 1], ['books-wheel', 5], ['films-crate', 1], ['films-projector', 1], ['films-speaker', 0]] as const) {
    const element = find(id)
    await open(page, element)
    await element.states[0]?.go?.(page)
    await rest(page)
    await select(page, element, {})
    await setGround(page, element.ground)
    expect(await page.evaluate(() => [window.stand.shadeCount, window.stand.hasContact]), id).toEqual([count, count === 0])
  }
  // A thing that moves on the floor has its shade in its own group, so a second one would stay behind.
  await page.evaluate(() => {
    const { materials, objects: { bell: { group } } } = window.room.engine
    const shade = group.clone()
    shade.traverse((each) => { if ('material' in each) each.material = materials.footShade })
    group.add(shade)
  })
  await setGround(page, 'floor')
  expect(await page.evaluate(() => window.stand.hasContact)).toBe(false)
})

test('all pieces of an element are in its picture, also when the room draws them together', async ({ page }) => {
  const cabinet = find('games-cabinet')
  const [shut] = cabinet.states
  await open(page, cabinet)
  await shut?.go?.(page)
  await rest(page)
  await select(page, cabinet, {})
  const complete = await take(page, cabinet)
  await select(page, cabinet, { parts: [...cabinet.parts].reverse() })
  expect((await take(page, cabinet)).equals(complete), 'No piece is there only because it is the first one.').toBe(true)
  await select(page, cabinet, { parts: ['piece:cabinet'] })
  expect((await take(page, cabinet)).equals(complete), 'The doors are in the picture.').toBe(false)
})

test('the box of an element has no space for doors that the cabinet hides, or for cartridges that are not there', async ({ page }) => {
  for (const [id, parts] of [['films-doors', ['objects.doors']], ['films-cartridge', find('films-cartridge').parts]] as const) {
    const element = find(id)
    const [state] = element.states
    await open(page, element)
    await state?.go?.(page)
    await rest(page)
    await select(page, element, { parts })
    const { bounds, room } = await page.evaluate(() => ({ bounds: window.stand.bounds, room: { top: window.room.engine.room.opening.top, right: window.room.engine.room.bookcase.right } }))
    if (!bounds) throw new Error(`${id} isn't there.`)
    if (id === 'films-doors') expect(bounds.max[1], 'The opening ends here.').toBeLessThan(room.top + 1)
    else expect(bounds.max[0], 'The set stands on the cabinet, left of its edge.').toBeLessThan(room.right - 10)
  }
})

test("the picture of the porter's trolley has its books, and no space for the card on the bookcase", async ({ page }) => {
  const trolley = find('books-trolley')
  const [state] = trolley.states
  await open(page, trolley)
  await state?.go?.(page)
  await rest(page)
  await select(page, trolley, {})
  expect(await page.evaluate(() => window.stand.chosenItems.length), 'The books stand on the deck.').toBeGreaterThan(0)
  const height = async () => { const rect = await rectOf(page); return rect ? rect.bottom - rect.top : 0 }
  const own = await height()
  await select(page, trolley, { fit: ['objects.trolley'] })
  expect(await height(), 'The card is far above the trolley.').toBeGreaterThan(own * 1.5)
})

test('the weaker light on the trays is only in a picture with the wheel', async ({ page }) => {
  const [label, wheel] = [find('books-spare-label'), find('books-wheel')]
  await open(page, label)
  await rest(page)
  /** The change of the light in the pictures of the lamp and of the moon while the stand draws, and after it. */
  const lightFor = async (element: WorldElement) => {
    const [shown] = element.states
    if (!shown) throw new Error('The element has no state.')
    await select(page, element, shown)
    return page.evaluate(() => {
      const { stand } = window
      const pictures = stand.beams.map(({ map }) => (map as unknown as { image: { data: Uint16Array } }).image.data)
      const lightOf = () => pictures.reduce((sum, data) => sum + data.reduce((most, each) => most + each, 0), 0)
      const before = lightOf()
      const restore = stand['isolate']()
      const during = lightOf()
      restore()
      return { more: during - before, after: lightOf() - before }
    })
  }
  const withoutWheel = await lightFor(label)
  expect(withoutWheel.more).toBeGreaterThan(0)
  expect(withoutWheel.after).toBe(0)
  expect(await lightFor(wheel)).toEqual({ more: 0, after: 0 })
})

test('an animation that starts with the held clock moves only with its frames', async ({ page }) => {
  await open(page, find('books-lever'))
  const times = await page.evaluate(async () => {
    window.holdClock(true)
    let motion: Animation | undefined
    requestAnimationFrame(() => { motion = document.body.animate({ opacity: [1, 0.9] }, 1000) })
    await window.stepClock()
    const found = [motion?.currentTime]
    // `performance.now` and the timers of the page stand still, so this waits for the browser itself.
    await new Promise((resolve) => { const channel = new MessageChannel(); let count = 0; channel.port1.onmessage = () => { if (++count > 5000) resolve(null); else channel.port2.postMessage(null) }; channel.port2.postMessage(null) })
    found.push(motion?.currentTime)
    await window.stepClock()
    found.push(motion?.currentTime)
    window.holdClock(false)
    return found.map(Number)
  })
  expect(times[0]).toBe(0)
  expect(times[1]).toBe(0)
  expect(times[2]).toBeCloseTo(1000 / 60, 1)
})

test('the frames of a motion show each step alone, though each one has only the changes', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit can show a WebP picture, but it can\'t write one. The catalog takes its pictures with Firefox.')
  const size = { width: 200, height: 120 }
  const steps = [10, 10, 61, 130]
  // A box goes to the right over a ground of stripes, and it waits at its first place.
  const urls = await page.evaluate(({ size, steps }) => steps.map((x) => {
    const canvas = Object.assign(document.createElement('canvas'), size)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    for (let at = 0; at < size.width; at += 40) Object.assign(context, { fillStyle: at % 80 ? '#224466' : '#aa8844' }).fillRect(at, 0, 40, size.height)
    Object.assign(context, { fillStyle: '#ffffff' }).fillRect(x, 31, 40, 40)
    return canvas.toDataURL()
  }), { size, steps })
  const { file, frames } = await drawFrames(page, urls, size, 50, 1400)
  // Each rectangle has 16 pixels more on each side than the change, inside of the picture.
  expect(frames.map(({ x, y, width, height }) => [x, y, width, height])).toEqual([[0, 0, 200, 120], [0, 15, 117, 72], [45, 15, 141, 72]])
  expect(frames.map(({ milliseconds }) => milliseconds)).toEqual([100, 50, 1400])
  // The box is at one place at each time. A frame that leaves something of the one before would show two.
  const places = await page.evaluate(async ({ url, frames, size }) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const context = Object.assign(document.createElement('canvas'), size).getContext('2d')
    return frames.map(({ x, y, width, height, left, top }) => {
      context?.drawImage(image, left, top, width, height, x, y, width, height)
      return [20, 80, 150].filter((x) => (context?.getImageData(x, 50, 1, 1).data[2] ?? 0) > 200)
    })
  }, { url: `data:image/webp;base64,${file.toString('base64')}`, frames, size })
  expect(places).toEqual([[20], [80], [150]])
})

test('with the held clock, the page hears the end of an animation in the same step', async ({ page }) => {
  await open(page, find('books-lever'))
  const steps = await page.evaluate(async () => {
    window.holdClock(true)
    const found: number[] = []
    // The browser sends the event with its own frames, so one try can be right by chance.
    for (let round = 0; round < 30; round++) {
      const heard: Event[] = []
      document.body.animate({ opacity: [1, 0.9] }, 40).addEventListener('finish', (event) => { heard.push(event) })
      let count = 0
      while (heard.length === 0 && count < 20) {
        await window.stepClock()
        count++
      }
      found.push(count)
    }
    window.holdClock(false)
    return found
  })
  expect(steps).toEqual(Array.from({ length: 30 }, () => 3))
})
