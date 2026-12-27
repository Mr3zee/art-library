import { expect, type Page } from '@playwright/test'
import type { Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import type { LeaderWay } from '../src/world/films/leaderPath.ts'
import { turnLampOff } from './contrast.ts'
import { NIGHTLY, rest, restTexts, START_LIMIT, test } from './room.ts'

/** The parts of the open can that these tests look at. The page has them as `openFilm`. */
interface Can { leader: Mesh; film: { way: LeaderWay }; reel: { rotation: { z: number } }; axis: Vector3; onChange: () => void }

/** A film with a line, so its leader has a status and a rating. */
const WATCHED = 6
/** From one hole to the next one, and the distance of their middle from the middle of the film, in parts of its width. */
const HOLES = { pitch: 4.75 / 35, middle: 0.5 - (2.01 + 1.4) / 35 }
const DENSITY = 2

test.use({ deviceScaleFactor: DENSITY })

async function openCan(page: Page, isNight: boolean) {
  await page.goto('/?room=films')
  await page.waitForFunction(() => 'room' in window && window.room.books.length > 0, null, { timeout: START_LIMIT })
  await page.evaluate(() => document.fonts.ready)
  await rest(page)
  await restTexts(page)
  if (isNight) await turnLampOff(page)
  const can = await page.evaluate((index) => window.room.books
    .filter(({ area, mode, top, bottom }) => area === 'bookcase' && mode === 'shelf' && top > window.room.openings.bookcase.top - 4 && bottom < window.room.openings.bookcase.bottom + 4)
    .sort((a, b) => a.board - b.board || a.x - b.x)
    .map(({ left, right, top, bottom }) => ({ x: (left + right) / 2, y: (top + bottom) / 2 }))[index], WATCHED)
  if (!can) throw new Error('There is no can.')
  await page.mouse.click(can.x, can.y)
  await expect(page.locator('.film-page')).toHaveAttribute('data-ready', 'true')
  await page.mouse.move(3, 3)
  await rest(page)
  await page.evaluate(() => {
    // A film and the season of a series have the same can, card, and reel. The leader is only in the can of a film.
    const { can, hand } = window.room.engine.pulled as unknown as { can: object; hand: object }
    const shared = ['can', 'card', 'reel']
    Object.assign(window, { openFilm: new Proxy(can, { get: (film, name): unknown => Reflect.get(shared.includes(String(name)) ? hand : film, name) }) })
  })
}

/** A picture with the film, one with a film that shines, and one without a film. The shadow of the film is in all of them. */
async function takePair(page: Page) {
  const show = async (isShown: boolean) => {
    await page.evaluate((isShown) => {
      // Nothing tells the lamps about it, so they keep the shadow of the film.
      const { leader } = Reflect.get(window, 'openFilm') as Can
      leader.visible = isShown
      window.room.engine.motor.redraw()
    }, isShown)
    await rest(page)
  }
  const take = async () => (await page.screenshot({ scale: 'device' })).toString('base64')
  const shine = (glow: number) => page.evaluate((glow) => {
    const { leader } = Reflect.get(window, 'openFilm') as Can
    ;(leader.material as MeshStandardMaterial).emissive.setScalar(glow)
  }, glow)
  const film = await take()
  await show(false)
  const behind = await take()
  await shine(20)
  await show(true)
  const bright = await take()
  await show(false)
  await shine(0)
  await show(true)
  expect(film === behind, 'The two pictures are the same, so they show nothing about the film.').toBe(false)
  expect(film === bright, 'The film does not shine.').toBe(false)
  return { film, bright, behind }
}

/** Reads the pair of pictures at the places of the film. All sizes are in pixels of the screen. */
async function readFilm(page: Page) {
  const pair = await takePair(page)
  return page.evaluate(async ({ pair, HOLES, DENSITY }) => {
    const read = async (data: string) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = new OffscreenCanvas(image.width, image.height)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('There is no canvas.')
      context.drawImage(image, 0, 0)
      return context.getImageData(0, 0, image.width, image.height)
    }
    const [film, bright, behind] = [await read(pair.film), await read(pair.bright), await read(pair.behind)]
    const colorAt = ({ data, width }: ImageData, x: number, y: number) => [0, 1, 2].map((channel) => data[(Math.round(y) * width + Math.round(x)) * 4 + channel] ?? 0)
    const differenceAt = (x: number, y: number) => {
      const [a, b] = [colorAt(bright, x, y), colorAt(behind, x, y)]
      return Math.max(...a.map((value, channel) => Math.abs(value - (b[channel] ?? 0))))
    }
    const { film: { way }, axis } = Reflect.get(window, 'openFilm') as Can
    const camera = window.room.engine.rig.camera as PerspectiveCamera
    const stationAt = (distance: number) => way.at(distance, { middle: axis.clone(), along: axis.clone(), across: axis.clone(), face: axis.clone(), low: -0.5 })
    const onScreen = (distance: number, across: number) => {
      const { middle, across: wide } = stationAt(distance)
      const point = middle.addScaledVector(wide, across * way.width).project(camera)
      return { x: ((point.x + 1) / 2) * window.innerWidth * DENSITY, y: ((1 - point.y) / 2) * window.innerHeight * DENSITY }
    }
    /** The place where the film starts or ends on a line across it, from far outside of it to its middle. */
    const edgeAt = (distance: number, side: 1 | -1) => {
      const [outside, inside] = [onScreen(distance, side * 0.58), onScreen(distance, side * 0.46)]
      const steps = 60
      const seen = Array.from({ length: steps }, (_, step) => differenceAt(outside.x + ((inside.x - outside.x) * step) / steps, outside.y + ((inside.y - outside.y) * step) / steps))
      const first = seen.findIndex((value) => value > 24)
      return first < 0 ? null : 0.58 - (0.12 * first) / steps
    }
    const length = way.length / way.width
    /** The part of the film past the lip of the can. */
    const from = length - 10
    const edges = Array.from({ length: 180 }, (_, index) => (from + ((length - 0.3 - from) * index) / 179) * way.width).map((distance) => ({ at: distance / way.width, upper: edgeAt(distance, -1), lower: edgeAt(distance, 1) }))
    const holes: { at: number; hole: number; film: number }[] = []
    for (let hole = 1; (hole + 0.5) * HOLES.pitch < length - from; hole++) for (const side of [1, -1]) {
      const distance = way.length - (hole + 0.5) * HOLES.pitch * way.width
      const [middle, beside] = [onScreen(distance, side * HOLES.middle), onScreen(distance + 0.5 * HOLES.pitch * way.width, side * HOLES.middle)]
      holes.push({ at: distance / way.width, hole: differenceAt(middle.x, middle.y), film: differenceAt(beside.x, beside.y) })
    }
    // The clear edge of the film beside its holes, from the lip of the can across the join to the numbers.
    const colors = Array.from({ length: 120 }, (_, index) => {
      const { x, y } = onScreen((from + (5.5 * index) / 119) * way.width, 0.472)
      return colorAt(film, x, y)
    })
    return { length, edges, holes, colors }
  }, { pair, HOLES, DENSITY })
}

for (const time of ['day', 'night'] as const) {
  test(`the leader of an open film is one strip of film with real holes, ${time}`, { tag: NIGHTLY }, async ({ page }) => {
    await openCan(page, time === 'night')
    const { edges, holes, colors } = await readFilm(page)
    for (const side of ['upper', 'lower'] as const) {
      const found = edges.flatMap(({ at, [side]: edge }) => (edge === null ? [] : [{ at, edge }]))
      expect.soft(found.length, `The ${side} edge isn't in the picture.`).toBeGreaterThan(edges.length * 0.98)
      // The edge is where a ribbon of one width has it, so it has no step, and the width has no jump.
      expect.soft(found.filter(({ edge }) => Math.abs(edge - 0.5) > 0.02), `the ${side} edge`).toEqual([])
      const bends = found.slice(2).map(({ edge }, index) => Math.abs(edge - 2 * (found[index + 1]?.edge ?? edge) + (found[index]?.edge ?? edge)))
      expect.soft(Math.max(...bends), `a step in the ${side} edge`).toBeLessThan(0.03)
    }
    // Through a hole, the picture is the one without the film.
    expect.soft(holes.filter(({ hole }) => hole > 2), 'holes with something in them').toEqual([])
    expect.soft(holes.filter(({ film }) => film > 60).length, 'film between the holes').toBeGreaterThan(holes.length * 0.98)
    // The film has one color before and after its bend into the flat strip.
    const jumps = colors.slice(1).map((color, index) => Math.max(...color.map((value, channel) => Math.abs(value - (colors[index]?.[channel] ?? value)))))
    expect.soft(Math.max(...jumps), 'a jump in the color of the film').toBeLessThan(10)
  })

  test(`the leader of an open film is behind the flange of the reel, ${time}`, { tag: NIGHTLY }, async ({ page }) => {
    await openCan(page, time === 'night')
    const pair = await takePair(page)
    const { most, count } = await page.evaluate(async ({ pair, DENSITY }) => {
      const read = async (data: string) => {
        const image = new Image()
        image.src = `data:image/png;base64,${data}`
        await image.decode()
        const canvas = new OffscreenCanvas(image.width, image.height)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('There is no canvas.')
        context.drawImage(image, 0, 0)
        return context.getImageData(0, 0, image.width, image.height)
      }
      const [film, behind] = [await read(pair.film), await read(pair.behind)]
      const { reel, axis } = Reflect.get(window, 'openFilm') as Can & { reel: Mesh }
      const camera = window.room.engine.rig.camera as PerspectiveCamera
      let [most, count] = [0, 0]
      // The rim of the flange, in the lower half of the reel. Its geometry has a radius of 92.
      for (let degree = 0; degree < 180; degree++) for (let share = 0.775; share <= 0.845; share += 0.01) {
        const angle = -((degree * Math.PI) / 180) - reel.rotation.z
        const point = reel.localToWorld(axis.clone().set(Math.cos(angle) * share * 92, Math.sin(angle) * share * 92, 0)).project(camera)
        const [x, y] = [Math.round(((point.x + 1) / 2) * window.innerWidth * DENSITY), Math.round(((1 - point.y) / 2) * window.innerHeight * DENSITY)]
        for (const channel of [0, 1, 2]) {
          const at = (y * film.width + x) * 4 + channel
          most = Math.max(most, Math.abs((film.data[at] ?? 0) - (behind.data[at] ?? 0)))
        }
        count++
      }
      return { most, count }
    }, { pair, DENSITY })
    expect(count).toBeGreaterThan(1000)
    expect(most, 'The film is in front of the flange.').toBeLessThanOrEqual(4)
  })
}

test('the reel turns by the length of the film that comes off it, in each frame', async ({ page }) => {
  await openCan(page, false)
  const watch = () => page.evaluate(() => {
    const can = Reflect.get(window, 'openFilm') as Can & { run: { value: number }; cover: { value: number }; size: { height: number }; can: Mesh }
    const frames: { turn: number; out: number }[] = []
    const { onChange } = can
    can.onChange = () => {
      onChange()
      const { position } = can.leader.geometry.attributes
      // The last four points are the cut at the free end.
      const [x, y] = [0, 1].map((axis) => [-4, -1].reduce((sum, index) => sum + (position?.getComponent(position.count + index, axis) ?? 0) / 2, 0))
      const { way } = can.film
      let [out, least] = [0, Infinity]
      for (let step = 0; step <= 1000; step++) {
        const { middle } = way.at((way.length * 1.02 * step) / 1000, { middle: can.axis.clone(), along: can.axis.clone(), across: can.axis.clone(), face: can.axis.clone(), low: -0.5 })
        const far = Math.hypot(middle.x - (x ?? 0), middle.y - (y ?? 0))
        if (far < least) [out, least] = [(way.length * 1.02 * step) / 1000, far]
      }
      if (can.leader.visible) frames.push({ turn: can.reel.rotation.z, out })
    }
    // The radius of the wound film in the room.
    const wound = 0.66 * (can.size.height / 2) * can.can.scale.y
    Object.assign(window, { stopWatch: () => { can.onChange = onChange; return { frames, wound } } })
  })
  const stop = () => page.evaluate(() => (window as unknown as { stopWatch: () => { frames: { turn: number; out: number }[]; wound: number } }).stopWatch())
  await watch()
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => window.room.engine.pulled.awayId)).toBe(null)
  const { frames, wound } = await stop()
  expect(frames.length).toBeGreaterThan(8)
  const [first, last] = [frames[0], frames.at(-1)]
  if (!first || !last) throw new Error('There is no frame.')
  // All film goes back onto the reel, and the turn is the same part of its length in each frame.
  expect(last.out).toBeLessThan(first.out * 0.1)
  const radius = (first.out - last.out) / (last.turn - first.turn)
  expect(Math.abs(radius / wound - 1), 'the length for one turn').toBeLessThan(0.01)
  for (const { turn, out } of frames) expect(Math.abs((first.out - out) - (turn - first.turn) * radius)).toBeLessThan(first.out * 0.01)
})

/** The card lies on the reel, and the lid is closed over both before the can goes back to its board. */
test('no card shows on the can when it goes back to its board', async ({ page }) => {
  await openCan(page, false)
  await page.evaluate(() => {
    const can = Reflect.get(window, 'openFilm') as Can & { way: { value: number; target: number }; cover: { value: number }; card: Mesh }
    const frames: { way: number; cover: number; isCardVisible: boolean; isReelVisible: boolean }[] = []
    const { onChange } = can
    can.onChange = () => {
      onChange()
      if (can.way.target === 0) frames.push({ way: can.way.value, cover: can.cover.value, isCardVisible: can.card.visible, isReelVisible: (can.reel as unknown as Mesh).visible })
    }
    Object.assign(window, { framesBack: frames })
  })
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => window.room.engine.pulled.awayId)).toBe(null)
  const frames = await page.evaluate(() => Reflect.get(window, 'framesBack') as { way: number; isCardVisible: boolean; isReelVisible: boolean }[])
  expect(frames.length).toBeGreaterThan(5)
  expect(frames.filter(({ isCardVisible, isReelVisible }) => isCardVisible || isReelVisible)).toEqual([])
})

for (const [width, height] of [[390, 844], [768, 1024], [1150, 650]] as const) {
  test(`the card passes above the leader, ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openCan(page, false)
    /** The smallest distance from the card to a point of the film behind it, in millimeters of the card, at each step of the opening. */
    const { least, count } = await page.evaluate(() => {
      const can = Reflect.get(window, 'openFilm') as Can & { cover: { jump: (value: number) => void }; place: () => void; group: Mesh; card: Mesh }
      let [least, count] = [Infinity, 0]
      for (let step = 50; step <= 100; step++) {
        can.cover.jump(step / 100)
        can.place()
        can.group.updateMatrixWorld(true)
        if (!can.leader.visible) continue
        const { attributes: { position }, index, drawRange } = can.leader.geometry
        const intoCard = can.card.matrixWorld.clone().invert()
        for (let at = 0; at < drawRange.count; at += 3) {
          const point = can.axis.clone().fromArray(position?.array ?? [], (index?.getX(at) ?? 0) * 3).applyMatrix4(intoCard)
          if (Math.abs(point.x) > 64 || Math.abs(point.y) > 91) continue
          least = Math.min(least, -point.z)
          count++
        }
      }
      return { least, count }
    })
    expect(count).toBeGreaterThan(100)
    expect(least).toBeGreaterThan(0.5)
  })
}
