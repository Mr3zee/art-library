import type { Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { isSameMotion, isSamePicture, type Found, type Part, type Pixels, type Timed } from './look.ts'
import type { Mask } from './mask.ts'
import type { Result } from './results.ts'
import type { Seen } from './review.ts'
import type { Ground } from './stand.ts'
import type { MaskFile, Recorded, Still } from './shots.ts'
import type { WorldElement } from './types.ts'

/** The pictures are compared at this part of their size, see `TOLERANCE`. */
const SHARE = { still: 1 / 2, motion: 1 / 4 }
/** The shortest time of a frame in a motion, in milliseconds. */
const STEP_MS = 50

/** The pictures of an element from one shoot. */
export interface Shoot { directory: string; result: Result }

/** The files that a comparison needs. */
export const filesOf = ({ stills, motions }: Result) => [...stills.flatMap(({ look, mask }) => [look, mask?.file]), ...motions.flatMap(({ sheet, mask }) => [sheet, mask?.file])].filter((file) => file !== undefined)

const seenStill = ({ state, view, light }: Still): Seen => ({ of: state, view, light })
const seenMotion = ({ motion, light }: Recorded): Seen => ({ of: motion, view: 'motion', light })
const keyOf = ({ of, view, light }: Seen) => JSON.stringify([of, view, light])

/** Reads the masks out of their file. */
function readMasks({ directory }: Shoot, mask: MaskFile | null): Mask[] {
  if (!mask) return []
  const { file, width, height } = mask
  const bytes = inflateRawSync(readFileSync(`${directory}/${file}`))
  const size = Math.ceil((width * height) / 8)
  return Array.from({ length: bytes.length / size / 2 }, (_, at) => ({ width, height, bits: bytes.subarray(at * 2 * size, (at * 2 + 1) * size), others: bytes.subarray((at * 2 + 1) * size, (at + 1) * 2 * size) }))
}

/** Reads a picture, or the frames of a motion: each one lies on the one before it. */
async function readPixels(desk: Page, file: string, { width, height }: { width: number; height: number }, share: number, frames: readonly { x: number; y: number; width: number; height: number; left: number; top: number }[]): Promise<Pixels[]> {
  const found = await desk.evaluate(async ({ url, size, wanted, frames }) => {
    const image = new Image()
    image.src = url
    await image.decode()
    const context = Object.assign(document.createElement('canvas'), wanted).getContext('2d', { willReadFrequently: true })
    const whole = Object.assign(document.createElement('canvas'), size).getContext('2d')
    if (!context || !whole) throw new Error('No canvas')
    context.imageSmoothingQuality = 'high'
    return frames.map(({ x, y, width, height, left, top }) => {
      whole.drawImage(image, left, top, width, height, x, y, width, height)
      context.drawImage(whole.canvas, 0, 0, wanted.width, wanted.height)
      const { data } = context.getImageData(0, 0, wanted.width, wanted.height)
      let text = ''
      for (let at = 0; at < data.length; at += 0x8000) text += String.fromCharCode(...data.subarray(at, at + 0x8000))
      return btoa(text)
    })
  }, { url: `data:image/webp;base64,${readFileSync(file).toString('base64')}`, size: { width, height }, wanted: { width: Math.ceil(width * share), height: Math.ceil(height * share) }, frames })
  return found.map((data) => ({ width: Math.ceil(width * share), height: Math.ceil(height * share), data: Buffer.from(data, 'base64') }))
}

async function readStill(desk: Page, shoot: Shoot, still: Still): Promise<Pixels> {
  const { width, height, look, mask } = still
  const [pixels] = await readPixels(desk, `${shoot.directory}/${look}`, still, SHARE.still, [{ x: 0, y: 0, width, height, left: 0, top: 0 }])
  if (!pixels) throw new Error(`${look} has no picture.`)
  const [own] = readMasks(shoot, mask)
  return own ? { ...pixels, mask: own } : pixels
}

async function readMotion(desk: Page, shoot: Shoot, motion: Recorded): Promise<Timed[]> {
  const pictures = await readPixels(desk, `${shoot.directory}/${motion.sheet}`, motion, SHARE.motion, motion.frames)
  const masks = readMasks(shoot, motion.mask)
  let time = 0
  return motion.frames.map(({ milliseconds }, index) => {
    const pixels = pictures[index] ?? { width: 0, height: 0, data: new Uint8Array() }
    const mask = masks[Math.min(masks.length - 1, Math.round(time / (motion.mask?.every ?? 1)))]
    time += milliseconds
    return { milliseconds, pixels: mask ? { ...pixels, mask } : pixels }
  })
}

/** What the reader judges in a picture: the element, the ground with its shadow, and the things around it. A thing in the air has only a gray wall far behind it. */
export function partOf({ ground, states, motions }: Pick<WorldElement, 'ground'> & Record<'states' | 'motions', readonly { name: string; ground?: Ground }[]>, { of, view }: Seen): Part {
  const shown = (view === 'motion' ? motions : states).find(({ name }) => name === of)
  return (shown?.ground ?? ground) === 'air' ? 'things' : 'whole'
}

/** Compares two shoots of an element, see `partOf`. */
export async function compareShoots(desk: Page, element: Parameters<typeof partOf>[0], before: Shoot, after: Shoot): Promise<Found> {
  const hasSameFile = (a: string, b: string) => [before, after].every(({ directory }, index) => existsSync(`${directory}/${[a, b][index] ?? ''}`)) && readFileSync(`${before.directory}/${a}`).equals(readFileSync(`${after.directory}/${b}`))
  const isSameStill = async (last: Still, now: Still, part: Part) => hasSameFile(last.look, now.look) || isSamePicture(await readStill(desk, before, last), await readStill(desk, after, now), undefined, part)
  const isSame = async (last: Recorded, now: Recorded, part: Part) => hasSameFile(last.sheet, now.sheet) || isSameMotion(await readMotion(desk, before, last), await readMotion(desk, after, now), STEP_MS, undefined, part)
  const found: Found = { changed: [], added: [], hasOtherView: false, isOnlyAround: true }
  const work = async <T extends { width: number; height: number }>(last: readonly T[], now: readonly T[], seen: (each: T) => Seen, isEqual: (last: T, now: T, part: Part) => Promise<boolean>) => {
    const old = new Map(last.map((each) => [keyOf(seen(each)), each]))
    const names = new Set(now.map((each) => keyOf(seen(each))))
    const gone = last.filter((each) => !names.has(keyOf(seen(each))))
    for (const each of now) {
      const own = old.get(keyOf(seen(each)))
      if (own) {
        if (await isEqual(own, each, partOf(element, seen(each)))) continue
        found.changed.push(seen(each))
        found.isOnlyAround &&= await isEqual(own, each, 'element')
        found.hasOtherView ||= own.width !== each.width || own.height !== each.height
        continue
      }
      // Only the catalog has a new view of an old state, for example a wall from the side.
      if (last.some((other) => seen(other).of === seen(each).of)) continue
      // A state with a new name isn't a new state.
      let isKnown = false
      for (const other of gone) isKnown ||= seen(other).view === seen(each).view && seen(other).light === seen(each).light && (await isEqual(other, each, 'element'))
      if (!isKnown) found.added.push(seen(each))
    }
  }
  await work(before.result.stills, after.result.stills, seenStill, isSameStill)
  await work(before.result.motions, after.result.motions, seenMotion, isSame)
  return found
}
