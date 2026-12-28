import { isInMask, type Mask } from './mask.ts'
import type { Seen, Step } from './review.ts'
import type { Staged } from './staged.ts'

/** The colors of a picture, four bytes for each pixel, from the upper left. */
export interface Pixels {
  width: number
  height: number
  data: Uint8Array
  /** The pixels of the element itself and of the things around it. Without a mask, all pixels count. */
  mask?: Mask
}

/** A frame of a motion with its place in the time of the motion. */
export interface Timed {
  pixels: Pixels
  milliseconds: number
}

/** What the page keeps of the look of an element until its next build. */
export interface Look {
  /** The words "commit, time" of the shoot that gave the element its look. A review mark has them too. */
  stamp: string
  /** The words "commit, time" of the last shoot that a build looked at. */
  shot: string
  /** All stamps of the element, the oldest one first. */
  history: Step[]
}

/** What two shoots of an element have different. */
export interface Found {
  changed: Seen[]
  added: Seen[]
  /** A picture has another form, so the catalog shows another part of the element or its room. */
  hasOtherView: boolean
  /** Everything that changed is around the element: its ground, a shadow, or a thing that carries it. */
  isOnlyAround: boolean
}

/**
 * The pixels that a comparison looks at. `whole` is the complete picture. `things` leaves out the gray wall far behind the element, which has no shadow of it.
 * `element` has only the element itself.
 */
export type Part = 'whole' | 'things' | 'element'

/**
 * Two shoots of the same thing differ: the compression works in blocks, and an edge can lie a part of a pixel beside its old place. So a pixel is another
 * one only when a channel differs by more than `color` from the pixel at its place and from all colors directly around that place. A picture is another one
 * only when it has more than `pixels` of them. In two shoots of the same 50 elements, 395 of 396 still pictures had at most 20 of them, and one had 88.
 */
export const TOLERANCE = { color: 16, pixels: 100 } as const
/** The frames of a motion have a lower quality than the still pictures, so the compression changes their colors more. In two shoots, 102 of 104 motions had at most 43 other pixels, one had 86, and one was really another one. */
export const MOTION_TOLERANCE = { color: 24, pixels: 100 } as const
/** At its edge, a picture mixes with the ground of the sheet, so the outermost pixels don't count. */
const EDGE = 2
/** A motion can start one picture earlier or later, because the answer of the library comes in the real time. */
const STEPS_BESIDE = 1

/** If the color of a pixel is far from all colors at its place in the other picture. */
function isOther({ width, data }: Pixels, { data: other }: Pixels, x: number, y: number, color: number): boolean {
  const at = (y * width + x) * 4
  for (let channel = 0; channel < 3; channel++) {
    const value = data[at + channel] ?? 0
    if (Math.abs(value - (other[at + channel] ?? 0)) <= color) continue
    let [low, high] = [255, 0]
    for (let row = y - 1; row <= y + 1; row++) {
      for (let column = x - 1; column <= x + 1; column++) {
        const near = other[(row * width + column) * 4 + channel] ?? 0
        ;[low, high] = [Math.min(low, near), Math.max(high, near)]
      }
    }
    if (value < low - color || value > high + color) return true
  }
  return false
}

export function isSamePicture(before: Pixels, after: Pixels, { color, pixels }: { color: number; pixels: number } = TOLERANCE, part: Part = 'element'): boolean {
  if (before.width !== after.width || before.height !== after.height) return false
  // A thin line that is gone is far from its old ground only in the direction from the old picture to the new one, so both directions count.
  // The mask of both pictures counts, so a part of the element that is gone is another picture too. A part behind another thing isn't gone.
  const masks = part === 'whole' ? [] : [before, after].flatMap(({ mask }) => mask ?? [])
  const isIn = (plane: 'bits' | 'others', x: number, y: number) => masks.some((mask) => isInMask(mask, x, y, after, plane))
  const counts = (x: number, y: number) => masks.length === 0 || (part === 'things' ? isIn('bits', x, y) || isIn('others', x, y) : isIn('bits', x, y) && !isIn('others', x, y))
  let [gone, come] = [0, 0]
  for (let y = EDGE; y < after.height - EDGE; y++) {
    for (let x = EDGE; x < after.width - EDGE; x++) {
      if (!counts(x, y)) continue
      if (isOther(before, after, x, y, color)) gone++
      if (isOther(after, before, x, y, color)) come++
      if (gone > pixels || come > pixels) return false
    }
  }
  return true
}

/** Two motions are the same when they take the same time, and when each picture of one has the same picture in the other one at almost the same time. */
export function isSameMotion(before: readonly Timed[], after: readonly Timed[], step: number, tolerance: { color: number; pixels: number } = MOTION_TOLERANCE, part: Part = 'element'): boolean {
  const [old, now] = [before, after].map((frames) => frames.flatMap(({ pixels, milliseconds }) => Array.from({ length: Math.max(1, Math.round(milliseconds / step)) }, () => pixels)))
  if (!old || !now || Math.abs(old.length - now.length) > STEPS_BESIDE) return false
  const isIn = (all: readonly Pixels[], at: number, wanted: Pixels) => all.slice(Math.max(0, Math.min(all.length - 1, at) - STEPS_BESIDE), at + STEPS_BESIDE + 1).some((each) => each === wanted || isSamePicture(each, wanted, tolerance, part))
  return now.every((pixels, at) => isIn(old, at, pixels)) && old.every((pixels, at) => isIn(now, at, pixels))
}

const ONLY_AROUND = 'the element itself is as before, and its ground, its shadow, or a thing around it looks different'

/**
 * An element gets a new stamp only when it looks different or has something new, because the reader must look at it again then.
 *
 * @param shot the words "commit, time" of the shoot of now
 * @param build the words of the build of now
 * @param found the differences to the shoot of the last stamp. A picture that is gone is no difference.
 * @param staged the differences that come only from the catalog, see `staged.ts`
 */
export function nextLook(last: Look | undefined, shot: string, build: string, found: Found, staged: readonly Pick<Staged, 'since' | 'of' | 'why'>[]): Look {
  if (!last) return { stamp: shot, shot, history: [{ stamp: shot, build, changed: [], added: [] }] }
  if (last.shot === shot || found.changed.length + found.added.length === 0) return { ...last, shot }
  const own = staged.filter(({ since }) => since === last.stamp)
  const changed = found.changed.filter(({ of }) => !own.some((each) => each.of.includes(of)))
  const isLookOther = changed.length + found.added.length > 0
  const note = isLookOther ? (changed.length === 0 ? undefined : found.hasOtherView ? 'another view' : found.isOnlyAround ? ONLY_AROUND : undefined) : own.map(({ why }) => why).join('; ')
  return { stamp: shot, shot, history: [...last.history, { stamp: shot, build, changed, added: found.added, ...(note === undefined ? {} : { note }) }] }
}
