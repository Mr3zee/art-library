import { mkdirSync, writeFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'
import { doorOf, lockOf, ventsOf } from '../src/world/rooms/games/cabinet.ts'
import { CABINET, FROM_WALL, LOCK, VENT, VENTS } from '../src/world/rooms/games/measures.ts'
import type { Camera, createCabinetRoom } from './cabinet/cabinetRoom.ts'
import { holdObjects, open, rest, test } from './room.ts'

/**
 * The pictures of the red cabinet of the games room show steel and not plastic: "Material proof before the build" in `docs/media-rooms.md`. All places
 * are millimeters from the lower left front corner of the cabinet.
 *
 * With `PICTURES=<folder>`, each test writes its pictures there. With `CABINET_LOG=1`, it prints all values.
 */
type Point = readonly [x: number, y: number, z: number]
interface Line {
  points: readonly Point[]
  /** The brightest pixel so near a point counts, in pixels. Without it, the middle of nine pixels does. */
  brightest?: number
  /** Only the pixel at the point counts. A gap is not much wider than one. */
  isThin?: boolean
}

const VIEWS = {
  whole: { from: [-420, 680, 2700], at: [575, 300, -120], lens: 19 },
  front: { from: [595, 365, 2560], at: [595, 330, 0], lens: 18 },
  corner: { from: [-330, 760, 520], at: [80, 580, -30], lens: 16 },
  gap: { from: [560, 330, 560], at: [595, 225, 0], lens: 16 },
  vents: { from: [80, 470, 760], at: [185, 480, 0], lens: 14 },
  lock: { from: [500, 440, 420], at: [555, 412, 0], lens: 14 },
  side: { from: [-900, 700, 1900], at: [250, 420, -250], lens: 26 },
} as const satisfies Record<string, Camera>

const [LEFT, RIGHT] = [doorOf('left'), doorOf('right')]
const VENTS_OF_DOORS = [...ventsOf('left'), ...ventsOf('right')]
const GAP = 3
/** The faces of the doors, and the wall. */
const FACE = -4
const WALL = -FROM_WALL.cabinetFront
/** How much brighter or darker a place is than the one beside it. Each limit lies between the finished cabinet and the same cabinet without the property. */
const LIMITS = { even: 1.15, lid: 1.3, fold: { lamp: 1.2, night: 1.08 }, farFold: 1.02, window: 1.4, windowEdge: 8, gap: 0.45, bevel: 1.2, keySlot: 0.3, below: 0.6, leg: 0.88, wall: 0.92 }
const LIGHTS = ['lamp', 'night'] as const

async function openCabinet(page: Page) {
  await open(page, 0)
  await page.evaluate(async () => {
    const { engine, loadCabinet } = window.room
    if (!loadCabinet) throw new Error('This build has no cabinet.')
    const { createCabinetRoom } = await loadCabinet()
    const cabinet = createCabinetRoom(engine.description)
    Object.assign(window, { cabinet })
    await engine.enterRoom(cabinet.description)
  })
  await rest(page)
}

/** The brightness from 0 to 255 along lines on the cabinet, as the eye sees it. @param density the pixels for one CSS pixel */
const readLines = <Name extends string>(page: Page, view: Camera, lines: Record<Name, Line>, density = 2): Promise<Record<Name, number[]>> =>
  page.evaluate(({ view, lines, density }) => {
    const { engine } = window.room
    const cabinet = Reflect.get(window, 'cabinet') as ReturnType<typeof createCabinetRoom>
    engine.setQuality({ pixelRatio: density, shadowSize: 2048, shadowEvery: 1, lightEvery: 1 }, density)
    cabinet.showAlone(engine)
    const picture = cabinet.look(engine, view)
    const { drawingBufferWidth: width, drawingBufferHeight: height } = engine.renderer.getContext()
    const bytes = picture.read()
    const light = (x: number, y: number) => {
      const at = (y * width + x) * 4
      return (bytes[at] ?? 0) * 0.299 + (bytes[at + 1] ?? 0) * 0.587 + (bytes[at + 2] ?? 0) * 0.114
    }
    return Object.fromEntries(Object.entries(lines).map(([name, { points, brightest, isThin }]) => [name, points.map((point, index) => {
      const [x, y] = cabinet.pixelOf(engine, point, width, height)
      if (x < 4 || y < 4 || x > width - 5 || y > height - 5) throw new Error(`${name}: the point ${String(index)} isn't in the picture.`)
      const reach = brightest ?? (isThin ? 0 : 1)
      const near = Array.from({ length: (2 * reach + 1) ** 2 }, (_, cell) => light(x - reach + (cell % (2 * reach + 1)), y - reach + Math.floor(cell / (2 * reach + 1))))
      return brightest ? Math.max(...near) : near.reduce((sum, value) => sum + value, 0) / near.length
    })])) as Record<string, number[]>
  }, { view, lines: lines as Record<string, Line>, density })

const line = ([x1, y1, z1]: Point, [x2, y2, z2]: Point, count = 24, brightest?: number): Line => ({
  points: Array.from({ length: count }, (_, index) => {
    const share = count > 1 ? index / (count - 1) : 0
    return [x1 + (x2 - x1) * share, y1 + (y2 - y1) * share, z1 + (z2 - z1) * share] as const
  }),
  ...(brightest ? { brightest } : {}),
})
const thin = (line: Line): Line => ({ ...line, isThin: true })
const spot = (x: number, y: number, z: number): Line => line([x, y, z], [x, y, z], 1)
const flat = (x1: number, x2: number, y: number, count = 24) => line([x1, y, FACE], [x2, y, FACE], count)
/** The largest part of the first line in the second one, point by point. */
const largestShare = (of: readonly number[], from: readonly number[]) => Math.max(...of.map((value, index) => value / (from[index] ?? 0)))
const smallestShare = (of: readonly number[], from: readonly number[]) => Math.min(...of.map((value, index) => value / (from[index] ?? 0)))

/** Saves the pictures of all views for a person. */
async function takePictures(page: Page, folder: string, light: string) {
  mkdirSync(folder, { recursive: true })
  for (const [name, view] of Object.entries(VIEWS)) {
    await readLines(page, view, {})
    const url = await page.evaluate(() => {
      const { engine } = window.room
      const picture = engine.takePicture()
      const { drawingBufferWidth: width, drawingBufferHeight: height } = engine.renderer.getContext()
      const bytes = picture.read()
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const image = new ImageData(width, height)
      for (let row = 0; row < height; row++) image.data.set(bytes.subarray((height - 1 - row) * width * 4, (height - row) * width * 4), row * width * 4)
      for (let at = 3; at < image.data.length; at += 4) image.data[at] = 255
      canvas.getContext('2d')?.putImageData(image, 0, 0)
      return canvas.toDataURL('image/png')
    })
    writeFileSync(`${folder}/cabinet-${name}-${light}.png`, Buffer.from(url.split(',')[1] ?? '', 'base64'))
  }
}

test.use({ viewport: { width: 1150, height: 760 } })

for (const light of LIGHTS) test(`the red cabinet looks like painted steel: ${light}`, async ({ page }) => {
  await openCabinet(page)
  if (light === 'night') {
    await holdObjects(page, 'lamp')
    await page.evaluate(() => { window.room.engine.objects.lamp.setOn(false) })
    await expect.poll(() => page.evaluate(() => window.room.isLampOn)).toBe(false)
    await rest(page)
  }
  if (process.env['PICTURES']) await takePictures(page, process.env['PICTURES'], light)

  // The second density is the one of a computer without a graphics card.
  for (const density of [2, 1]) {
    const say = (what: string) => `${what}, ${String(density)} pixels for one CSS pixel`
    const front = await readLines(page, VIEWS.front, {
      leftRow: flat(LEFT.left + 20, LEFT.right - 20, LEFT.bottom + 67), leftColumn: line([170, LEFT.bottom + 55, FACE], [170, LEFT.top - 200, FACE]),
      rightRow: flat(RIGHT.left + 20, 850, RIGHT.bottom + 67), rightRowEnd: flat(1050, RIGHT.right - 20, RIGHT.bottom + 67), rightColumn: line([690, RIGHT.bottom + 55, FACE], [690, RIGHT.top - 20, FACE]),
      upperGap: thin(line([LEFT.left + 20, LEFT.top + GAP / 2, FACE - 2], [LEFT.right - 20, LEFT.top + GAP / 2, FACE - 2])), belowUpperGap: flat(LEFT.left + 20, LEFT.right - 20, LEFT.top - 12),
      lowerGap: thin(line([RIGHT.left + 20, RIGHT.bottom - GAP / 2, FACE - 2], [RIGHT.right - 20, RIGHT.bottom - GAP / 2, FACE - 2])), overLowerGap: flat(RIGHT.left + 20, RIGHT.right - 20, RIGHT.bottom + 12),
      sideGap: thin(line([LEFT.left - GAP / 2, LEFT.bottom + 20, FACE - 2], [LEFT.left - GAP / 2, LEFT.top - 20, FACE - 2])), besideGap: line([LEFT.left + 12, LEFT.bottom + 20, FACE], [LEFT.left + 12, LEFT.top - 20, FACE]),
      slots: { points: VENTS_OF_DOORS.map(({ x, y }) => [x + VENTS.width / 2, y - VENT.slot / 2, FACE] as const) }, besideSlots: { points: VENTS_OF_DOORS.map(({ x, y }) => [x - 12, y - VENT.slot / 2, FACE] as const) },
      window: flat(925, 950, 330, 2), besideWindow: flat(860, 880, 330, 2), windowEdge: flat(880, 925, 330, 46),
      wallLeft: line([-88, 120, WALL], [-75, 120, WALL], 4), wallBehind: line([400, 120, WALL], [800, 120, WALL]), wallRight: line([1260, 120, WALL], [1275, 120, WALL], 4),
    }, density)
    const near = await readLines(page, VIEWS.corner, {
      lidFold: line([4, CABINET.height - 0.4, -0.4], [150, CABINET.height - 0.4, -0.4], 80, 3), lidFace: line([4, CABINET.height - 13, 0], [150, CABINET.height - 13, 0], 80),
      doorFold: line([LEFT.left + 8, LEFT.top - 0.4, FACE - 0.4], [150, LEFT.top - 0.4, FACE - 0.4], 60, 3), doorFace: line([LEFT.left + 8, LEFT.top - 12, FACE], [150, LEFT.top - 12, FACE], 60),
      sideFold: line([LEFT.left + 0.4, 545, FACE - 0.4], [LEFT.left + 0.4, LEFT.top - 6, FACE - 0.4], 40, 3), sideFace: line([LEFT.left + 12, 545, FACE], [LEFT.left + 12, LEFT.top - 14, FACE], 40),
    }, density)
    const { x, y } = lockOf('left')
    const lock = await readLines(page, VIEWS.lock, {
      bevel: { points: Array.from({ length: 36 }, (_, step) => [x + (LOCK.radius - 2) * Math.cos((step * Math.PI) / 18), y + (LOCK.radius - 2) * Math.sin((step * Math.PI) / 18), FACE + 3.7] as const) },
      slotOfKey: spot(x, y, FACE + 3.4), face: spot(x - 5, y - 5, FACE + 3.4),
    }, density)
    const ground = await readLines(page, VIEWS.whole, {
      below: line([250, 0, -170], [950, 0, -170]), open: line([250, 0, 260], [950, 0, 260]),
      atLeg: spot(14, 0, 5), besideLeg: spot(60, 0, 160),
      farFold: line([LEFT.left + 0.4, LEFT.bottom + 12, FACE - 0.4], [LEFT.left + 0.4, LEFT.top - 12, FACE - 0.4], 150, 2), farFace: line([LEFT.left + 12, LEFT.bottom + 12, FACE], [LEFT.left + 12, LEFT.top - 12, FACE], 150),
    }, density)
    // From the side, a flat face looks at the bright parts of the room too, and it stays even.
    const side = await readLines(page, VIEWS.side, {
      door: flat(RIGHT.left + 15, 1080, RIGHT.bottom + 40), lid: line([30, CABINET.height, -60], [900, CABINET.height, -60]),
    }, density)
    if (process.env['CABINET_LOG']) console.log(light, density, JSON.stringify({ front, near, lock, ground, side }, (_, value: unknown) => typeof value === 'number' ? Math.round(value) : value))

    // At night, the edge of the moonlight crosses the left door. It is a real shadow.
    const doors = light === 'lamp' ? { left: [front.leftRow, front.leftColumn], right: [front.rightRow, front.rightRowEnd, front.rightColumn] } : { right: [front.rightRow, front.rightRowEnd, front.rightColumn] }
    for (const [side, lines] of Object.entries(doors)) expect.soft(Math.max(...lines.flat()) / Math.min(...lines.flat()), say(`the ${side} door is even`)).toBeLessThan(LIMITS.even)
    // With few pixels, the line on a vertical fold is thinner than a pixel, so its light changes along the line.
    const folds = [['the lid', near.lidFold, near.lidFace], ['the upper edge of the door', near.doorFold, near.doorFace], ...(density === 2 ? [['the side of the door', near.sideFold, near.sideFace] as const] : [])] as const
    for (const [name, fold, face] of folds) {
      expect.soft(smallestShare(fold, face), say(`the line of light on ${name} is unbroken`)).toBeGreaterThan(LIMITS.fold[light])
    }
    expect.soft(smallestShare(ground.farFold, ground.farFace), say('from far away, the line on the side of the door is unbroken')).toBeGreaterThan(LIMITS.farFold)
    expect.soft(Math.min(...front.window) / Math.max(...front.besideWindow), say('the coat shows the window')).toBeGreaterThan(LIMITS.window)
    const [dark, bright] = [Math.max(...front.besideWindow), Math.min(...front.window)]
    const soft = front.windowEdge.filter((value) => value > dark + (bright - dark) * 0.15 && value < dark + (bright - dark) * 0.85)
    expect.soft(soft.length, say('the millimeters of the edge of the window')).toBeLessThan(LIMITS.windowEdge)
    expect.soft(Math.max(...side.door) / Math.min(...side.door), say('the door is even from the side')).toBeLessThan(LIMITS.even)
    expect.soft(Math.max(...side.lid) / Math.min(...side.lid), say('the lid has no glow')).toBeLessThan(LIMITS.lid)
    for (const [name, gap, face] of [['upper', front.upperGap, front.belowUpperGap], ['lower', front.lowerGap, front.overLowerGap], ['side', front.sideGap, front.besideGap]] as const) {
      expect.soft(largestShare(gap, face), say(`the ${name} gap is dark`)).toBeLessThan(LIMITS.gap)
    }
    expect.soft(largestShare(front.slots, front.besideSlots), say('the slot of each vent is dark')).toBeLessThan(LIMITS.gap)
    const sorted = [...lock.bevel].sort((a, b) => a - b)
    expect.soft((sorted.at(-1) ?? 0) / (sorted[18] ?? 0), say('the bevel of the lock has its own highlight')).toBeGreaterThan(LIMITS.bevel)
    expect.soft(largestShare(lock.slotOfKey, lock.face), say('the slot of the key is dark')).toBeLessThan(LIMITS.keySlot)
    expect.soft(largestShare(ground.below, ground.open), say('the floor below the cabinet is dark')).toBeLessThan(LIMITS.below)
    expect.soft(largestShare(ground.atLeg, ground.besideLeg), say('the floor at a leg is darker')).toBeLessThan(LIMITS.leg)
    expect.soft(Math.max(...front.wallBehind) / Math.min(...front.wallLeft, ...front.wallRight), say('the cabinet makes a shadow on the wall')).toBeLessThan(LIMITS.wall)
  }
})
