import { expect, type Page } from '@playwright/test'
import { ALONE, announced, open, openBook, press, rest, test } from './room.ts'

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
      'above the shade': wall(room.lamp.x - 190, rim + 62),
      'below the shade': wall(room.lamp.x - 190, rim - 130),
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

test('after a pull of the cord the lamp comes to rest, and the room draws nothing', { tag: ALONE }, async ({ page }) => {
  await open(page)
  const { builds, textures } = await page.evaluate(() => window.room.stats)
  for (const isOn of [false, true]) {
    await pull(page)
    const angle = () => page.evaluate(() => Math.abs(window.room.engine.objects.lamp.swingAngle))
    await expect.poll(angle, { intervals: [20] }).toBeGreaterThan(0.01)
    await rest(page)
    expect(await angle()).toBe(0)
    const frames = await page.evaluate(() => window.room.frames)
    await page.waitForTimeout(10_000)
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
