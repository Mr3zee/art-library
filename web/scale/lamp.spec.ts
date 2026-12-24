import { expect, type Page } from '@playwright/test'
import { readWords } from './contrast.ts'
import { announced, item, labelOf, moveShelf, open, openBook, pass, press, rest, slip, test } from './room.ts'

type Spot = 'left bay' | 'right bay' | 'cart' | 'above the shade' | 'below the shade'
type Light = Record<Spot, number>

/** The time runs only in steps of the test, so each moment of a switch is the same on each machine. */
const stopTime = (page: Page) =>
  page.evaluate(() => {
    const { engine } = window.room
    let left = 0
    engine.inspect = (_, step) => {
      const time = left
      left = 0
      step(time)
    }
    Object.assign(window, {
      runFor: async (seconds: number) => {
        for (let rest = seconds; rest > 1e-6; rest -= 0.01) {
          left = Math.min(0.01, rest)
          while (left > 0) await new Promise(requestAnimationFrame)
        }
      },
    })
  })
const runFor = (page: Page, seconds: number) => page.evaluate((seconds) => (Reflect.get(window, 'runFor') as (seconds: number) => Promise<void>)(seconds), seconds)
const startTime = (page: Page) =>
  page.evaluate(() => {
    window.room.engine.inspect = null
    window.room.engine.motor.redraw()
  })

/** Draws the room and reads the mean brightness of its parts, as light from 0 to 1. */
const look = (page: Page): Promise<Light> =>
  page.evaluate(() => {
    const { engine, bays } = window.room
    const { renderer, room, rig } = engine
    let top: import('three').Object3D = engine.field.group
    while (top.parent) top = top.parent
    renderer.render(top, rig.camera)
    const context = renderer.getContext()
    const ratio = renderer.getPixelRatio()
    const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    const lightOf = (left: number, right: number, upper: number, lower: number) => {
      const [width, height] = [Math.floor((right - left) * ratio), Math.floor((lower - upper) * ratio)]
      const pixels = new Uint8Array(width * height * 4)
      context.readPixels(Math.floor(left * ratio), Math.floor(context.drawingBufferHeight - lower * ratio), width, height, context.RGBA, context.UNSIGNED_BYTE, pixels)
      let sum = 0
      for (let at = 0; at < pixels.length; at += 4) sum += 0.2126 * linear((pixels[at] ?? 0) / 255) + 0.7152 * linear((pixels[at + 1] ?? 0) / 255) + 0.0722 * linear((pixels[at + 2] ?? 0) / 255)
      return sum / (width * height)
    }
    const bay = (index: number) => {
      const { left = 0, right = 0, top = 0, bottom = 0 } = bays[index] ?? {}
      return lightOf(left, right, top, bottom)
    }
    const { cart } = window.room.openings
    const wall = (x: number, y: number) => {
      const place = engine.project(x, y, -262)
      return lightOf(place.x - 12, place.x + 12, place.y - 6, place.y + 6)
    }
    const rim = room.height - 74
    return {
      'left bay': bay(0),
      'right bay': bay(room.bays.length - 1),
      cart: lightOf(cart.left, cart.right, cart.top, cart.bottom),
      // The wall between the duster and the cart.
      'above the shade': wall(room.lamp.x - 150, rim + 62),
      'below the shade': wall(room.lamp.x - 150, rim - 130),
    }
  })

/** How much light the shadows of the lamp and of the moon take from the picture. */
const shadowsOf = (page: Page) =>
  page.evaluate(() => {
    const { engine } = window.room
    const { renderer, rig } = engine
    let top: import('three').Object3D = engine.field.group
    while (top.parent) top = top.parent
    const context = renderer.getContext()
    const [width, height] = [context.drawingBufferWidth, context.drawingBufferHeight]
    const read = () => {
      renderer.render(top, rig.camera)
      const pixels = new Uint8Array(width * height * 4)
      context.readPixels(0, 0, width, height, context.RGBA, context.UNSIGNED_BYTE, pixels)
      return pixels
    }
    const lights: import('three').SpotLight[] = []
    top.traverse((each) => {
      if ('isSpotLight' in each && each.castShadow) lights.push(each as import('three').SpotLight)
    })
    const before = read()
    return lights.map((light) => {
      light.shadow.intensity = 0
      const without = read()
      light.shadow.intensity = 1
      return without.reduce((count, value, at) => count + Number(value - (before[at] ?? 0) > 8), 0) / (width * height)
    })
  })

interface Surface {
  /** The mean brightness, as light from 0 to 1. */
  light: number
  /** The mean difference between the strongest and the weakest channel of the screen, from 0 to 1. */
  color: number
}

/** The first label of a shelf, the wood and the wall above it, and the spines of its bay. */
const readSurfaces = (page: Page): Promise<Record<'label' | 'wood' | 'wall' | 'spines', Surface>> =>
  page.evaluate(() => {
    const { engine, books, bays, labels } = window.room
    const { renderer, room, rig } = engine
    let top: import('three').Object3D = engine.field.group
    while (top.parent) top = top.parent
    renderer.render(top, rig.camera)
    const context = renderer.getContext()
    const ratio = renderer.getPixelRatio()
    const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    const read = (boxes: { left: number; right: number; top: number; bottom: number }[]) => {
      let [light, color, count] = [0, 0, 0]
      for (const { left, right, top, bottom } of boxes) {
        const [width, height] = [Math.floor((right - left) * ratio), Math.floor((bottom - top) * ratio)]
        const pixels = new Uint8Array(width * height * 4)
        context.readPixels(Math.floor(left * ratio), Math.floor(context.drawingBufferHeight - bottom * ratio), width, height, context.RGBA, context.UNSIGNED_BYTE, pixels)
        for (let at = 0; at < pixels.length; at += 4) {
          const [red = 0, green = 0, blue = 0] = [...pixels.subarray(at, at + 3)].map((value) => value / 255)
          light += 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
          color += Math.max(red, green, blue) - Math.min(red, green, blue)
          count++
        }
      }
      return { light: light / count, color: color / count }
    }
    const bay = bays[0]
    const label = labels.find(({ top, bottom }) => top > (bay?.top ?? 0) && bottom < (bay?.bottom ?? 0))
    if (!bay || !label) throw new Error('The first bay has no label.')
    const middle = (label.left + label.right) / 2
    const across = (y: number, z: number, high: number) => {
      const place = engine.project(room.bookcase.left, y, z)
      return { left: middle - 14, right: middle + 14, top: place.y - high, bottom: place.y + high }
    }
    return {
      label: read([{ left: label.left + 3, right: label.right - 3, top: label.top + 2, bottom: label.bottom - 2 }]),
      wood: read([across(room.bookcase.top - 9, 0, 2)]),
      wall: read([across(room.bookcase.top + 60, -262, 6)]),
      spines: read(books.filter(({ area, left, right, top, bottom }) => area === 'bookcase' && left > bay.left - 3 && right < bay.right + 3 && top > bay.top && bottom < bay.bottom + 2).map(({ left, right, top, bottom }) => ({ left: left + 1, right: right - 1, top: top + 4, bottom: bottom - 4 }))),
    }
  })

const pull = async (page: Page) => {
  await press(page, 'lamp')
  await page.mouse.move(400, 12)
}

test('the lamp lights the things below it, and the night has another light', async ({ page }) => {
  await open(page)
  const on = await look(page)
  expect(on.cart, 'the cart is under the lamp').toBeGreaterThan(on['right bay'] * 1.3)
  expect(on['right bay'], 'the light gets weaker with the distance').toBeGreaterThan(on['left bay'] * 1.2)
  expect(on['below the shade'], 'the shade is opaque').toBeGreaterThan(on['above the shade'] * 1.8)
  await pull(page)
  await rest(page)
  const off = await look(page)
  for (const spot of Object.keys(on) as Spot[]) expect(off[spot], spot).toBeLessThan(on[spot] * 0.5)
  expect(off.cart).toBeLessThan(on.cart * 0.15)
  expect(off['left bay'], 'the window is at the left').toBeGreaterThan(off['right bay'] * 1.2)
  expect(off['left bay'], 'the eye keeps some detail').toBeGreaterThan(0.015)
})

test.describe('with one pixel for each CSS pixel', () => {
  // The CI draws a quarter of the pixels. Then each pixel of a narrow spine also has the light of the things next to it.
  test.use({ deviceScaleFactor: 1 })

  test('at night, the papers and the spines sink into the dark room and lose their colors', async ({ page }) => {
    await open(page)
    const on = await readSurfaces(page)
    await pull(page)
    await rest(page)
    const off = await readSurfaces(page)
    expect(off.label.light, 'a paper is brighter than wood').toBeGreaterThan(off.wood.light * 1.3)
    expect(off.label.light, 'a paper is not a lamp').toBeLessThan(off.wall.light * 3)
    expect(off.label.light, 'a paper is never white').toBeLessThan(0.1)
    expect(off.spines.light, 'the spines are not brighter than the room').toBeLessThan(off.wall.light * 2)
    expect(off.spines.light).toBeLessThan(on.spines.light * 0.35)
    expect(off.spines.color).toBeLessThan(on.spines.color * 0.4)
    expect(off.spines.light, 'the spines are visible').toBeGreaterThan(off.wood.light)
  })
})

test('at night, all papers in front of the reader have the same light, and their words are readable', async ({ page }, info) => {
  await open(page, 0)
  await pull(page)
  await rest(page)
  const papers: Record<string, { contrast: number; paper: number; word: string }> = {}
  const look = async (name: string) => {
    const words = await readWords(page)
    expect(words.length, name).toBeGreaterThan(0)
    const [palest] = words.sort((a, b) => a.contrast - b.contrast)
    papers[name] = { contrast: palest?.contrast ?? 0, word: palest?.text ?? '', paper: words.map(({ paper }) => paper).sort((a, b) => a - b)[Math.floor(words.length / 2)] ?? 0 }
  }
  await press(page, await labelOf(page, 'Classics'))
  await rest(page)
  await look('label card')
  await page.keyboard.press('Escape')
  await openBook(page, 'Foundation')
  await look('book and library card')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Foundation' })).toHaveCount(0)
  await rest(page)
  await press(page, 'drawer-2')
  await expect(page.locator('.catalog-card:not([inert])')).toHaveAttribute('data-still', 'true')
  await rest(page)
  await look('card of the catalog')
  await press(page, 'drawer-2')
  await expect(page.locator('.catalog-card')).toHaveCount(0)
  await rest(page)
  await item(page, 'Neuromancer').focus()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.room.books.some(({ mode }) => mode === 'hand'))
  await page.keyboard.press('Delete')
  await rest(page)
  await page.locator('[data-object^="crate-book "]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.crate-strip')).toHaveAttribute('data-still', 'true')
  await look('strip of the crate')
  await page.keyboard.press('Escape')
  await expect(page.locator('.crate-strip')).toHaveCount(0)
  await rest(page)
  await moveShelf(page, 'Classics', 'Other worlds')
  await expect(slip(page)).toHaveAttribute('data-still', 'true')
  await look('slip')
  await info.attach('papers', { body: JSON.stringify(papers, null, 1), contentType: 'application/json' })
  for (const [name, { contrast, paper }] of Object.entries(papers)) {
    expect(contrast, name).toBeGreaterThanOrEqual(4.5)
    expect(paper, name).toBeGreaterThan(0.17)
    expect(paper, name).toBeLessThan(0.32)
  }
})

test('each light has its own shadows, and they go away with it', async ({ page }) => {
  await open(page, 0)
  const [lampOn = 0, moonOn = 0] = await shadowsOf(page)
  expect(lampOn).toBeGreaterThan(0.02)
  expect(moonOn).toBe(0)
  await pull(page)
  await rest(page)
  const [lampOff = 0, moonOff = 0] = await shadowsOf(page)
  expect(lampOff).toBe(0)
  expect(moonOff).toBeGreaterThan(0.005)
})

test('the light follows the wire of the bulb and never goes below the night', async ({ page }) => {
  await open(page, 0)
  const on = await look(page)
  await stopTime(page)
  await pull(page)
  await runFor(page, 0.05)
  expect((await look(page)).cart, 'the cord moves before the light').toBeGreaterThan(on.cart * 0.95)
  const cooling: Light[] = []
  for (let step = 0; step < 16; step++) {
    await runFor(page, 0.05)
    cooling.push(await look(page))
  }
  await startTime(page)
  await rest(page)
  const off = await look(page)
  const share = (light: Light | undefined) => ((light?.cart ?? 0) - off.cart) / (on.cart - off.cart)
  // 80, 180, and 380 ms after the switch. A linear fade would lose the same part in the same time.
  expect(share(cooling[1])).toBeLessThan(0.6)
  expect(share(cooling[3])).toBeLessThan(0.25)
  expect(share(cooling[3]), 'the wire glows after the switch').toBeGreaterThan(0.03)
  expect(share(cooling[1]) - share(cooling[3])).toBeGreaterThan(3 * (share(cooling[3]) - share(cooling[7])))
  for (const [index, light] of cooling.entries()) expect(light['left bay'], `frame ${String(index)}`).toBeGreaterThan(off['left bay'] * 0.5)

  await stopTime(page)
  await pull(page)
  const warming: Light[] = []
  for (let step = 0; step < 10; step++) {
    await runFor(page, 0.05)
    warming.push(await look(page))
  }
  for (const [index, light] of warming.entries()) expect(light['left bay'], `frame ${String(index)}`).toBeGreaterThan(off['left bay'] * 0.93)
  expect(share(warming[1]), 'a cold wire starts slowly').toBeLessThan(0.1)
  expect(share(warming[6])).toBeGreaterThan(0.8)
  await startTime(page)
})

test('on the lowest level, the light around the furniture changes in fewer frames, and the last frame has the right light', async ({ page }) => {
  await open(page, 0)
  await stopTime(page)
  const { all, third, onlyLast } = await page.evaluate(async () => {
    const { engine } = window.room
    const { lamp } = engine.objects
    const { environment } = engine.materials
    const { mix } = environment
    let moons: number[] = []
    environment.mix = (light, moon) => {
      moons.push(moon)
      mix(light, moon)
    }
    const run = Reflect.get(window, 'runFor') as (seconds: number) => Promise<void>
    const change = async (frames: number, isOn: boolean) => {
      moons = []
      lamp.setLightEvery(frames)
      lamp.setOn(isOn)
      // Without a motion, the room draws no frame, and the time stands still.
      while (engine.motor.isMoving) await run(0.01)
      return { count: moons.length, last: moons.at(-1) }
    }
    const all = await change(1, false)
    await change(1, true)
    const third = await change(3, false)
    await change(1, true)
    return { all, third, onlyLast: await change(100_000, false) }
  })
  expect(third.count).toBeLessThan(all.count * 0.45)
  expect(third.count).toBeGreaterThan(all.count * 0.2)
  expect(third.last).toBe(all.last)
  expect(onlyLast).toEqual({ count: 1, last: all.last })
  await startTime(page)
})

test('the papers change their inks while the light changes', async ({ page }) => {
  await open(page, 0)
  const book = await openBook(page, 'Hyperion')
  const layer = page.locator('.page')
  const paper = () =>
    page.evaluate(() => {
      const { engine } = window.room
      return { light: engine.materials.ink.uInkTone.value, night: engine.materials.night.uNight.value }
    })
  await expect(layer).toHaveAttribute('data-night', 'false')
  await stopTime(page)
  await page.evaluate(() => { window.room.engine.objects.lamp.setOn(false) })
  const moments: { isNight: string | null; night: number }[] = []
  for (let step = 0; step < 12; step++) {
    await runFor(page, 0.04)
    moments.push({ isNight: await layer.getAttribute('data-night'), night: (await paper()).night })
  }
  const first = moments.findIndex(({ isNight }) => isNight === 'true')
  expect(first).toBeGreaterThan(0)
  expect(moments[first]?.night).toBeGreaterThan(0.1)
  expect(moments[first]?.night).toBeLessThan(0.6)
  expect(moments.slice(first).every(({ isNight }) => isNight === 'true')).toBe(true)
  await startTime(page)
  await rest(page)
  await expect(book).toBeVisible()
})

test('after a pull of the cord the lamp comes to rest, and the room draws nothing', async ({ page }) => {
  await open(page)
  const { builds, textures } = await page.evaluate(() => window.room.stats)
  for (const isOn of [false, true]) {
    await pull(page)
    const angle = () => page.evaluate(() => Math.abs(window.room.engine.objects.lamp.swingAngle))
    await expect.poll(angle, { intervals: [20] }).toBeGreaterThan(0.01)
    await rest(page)
    expect(await angle()).toBe(0)
    const frames = await page.evaluate(() => window.room.frames)
    await pass(page, 10_000)
    expect(await page.evaluate(() => window.room.frames), String(isOn)).toBe(frames)
  }
  const after = await page.evaluate(() => window.room.stats)
  expect(after.builds).toBe(builds)
  // The shadows of the moon get their picture the first time that the lamp is off.
  expect(after.textures - textures).toBeLessThanOrEqual(2)
  await pull(page)
  await rest(page)
  await pull(page)
  await rest(page)
  expect((await page.evaluate(() => window.room.stats)).textures).toBe(after.textures)
})

test('after a failed load, the room has the light of the night and the lamp is off', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort())
  await page.goto('/?http=1')
  await rest(page)
  await expect(announced(page)).toHaveText(/Pull the lamp cord to try again/)
  const light = await look(page)
  expect(light.cart).toBeLessThan(0.05)
  const [lamp, moon] = await shadowsOf(page)
  expect(lamp).toBe(0)
  expect(moon).toBeGreaterThan(0)
})

test('at the front desk, only the desk has warm light', async ({ page }) => {
  await page.goto('/?signedOut=1')
  await page.waitForFunction(() => 'desk' in window)
  await rest(page)
  const warmth = await page.evaluate(() => {
    const { engine } = window.room
    let top: import('three').Object3D = engine.field.group
    while (top.parent) top = top.parent
    engine.renderer.render(top, engine.rig.camera)
    const context = engine.renderer.getContext()
    const [width, height] = [context.drawingBufferWidth, context.drawingBufferHeight]
    const ratioAt = (x: number, y: number) => {
      const pixels = new Uint8Array(40 * 20 * 4)
      context.readPixels(Math.floor(width * x), Math.floor(height * (1 - y)), 40, 20, context.RGBA, context.UNSIGNED_BYTE, pixels)
      const sum = [0, 0, 0]
      pixels.forEach((value, at) => { if (at % 4 < 3) sum[at % 4] = (sum[at % 4] ?? 0) + value })
      return (sum[0] ?? 0) / Math.max(1, sum[2] ?? 0)
    }
    return { desk: ratioAt(0.3, 0.83), wall: ratioAt(0.88, 0.2) }
  })
  expect(warmth.desk).toBeGreaterThan(1.5)
  expect(warmth.wall).toBeLessThan(0.8)
})
