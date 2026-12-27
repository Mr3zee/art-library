/** The colors of a picture, four bytes for each pixel, from the upper left. */
export interface Pixels {
  width: number
  height: number
  data: Uint8Array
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
}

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

/** If two pictures can show the same: one can be larger, because a sheet with many pictures makes them all smaller. All sizes are rounded, so the height can be 2 pixels beside. */
export function hasSameShape(a: { width: number; height: number }, b: { width: number; height: number }): boolean {
  const [small, large] = a.width < b.width ? [a, b] : [b, a]
  return Math.abs((large.height * small.width) / large.width - small.height) <= 2
}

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

export function isSamePicture(before: Pixels, after: Pixels, { color, pixels }: { color: number; pixels: number } = TOLERANCE): boolean {
  if (before.width !== after.width || before.height !== after.height) return false
  // A thin line that is gone is far from its old ground only in the direction from the old picture to the new one, so both directions count.
  let [gone, come] = [0, 0]
  for (let y = EDGE; y < after.height - EDGE; y++) {
    for (let x = EDGE; x < after.width - EDGE; x++) {
      if (isOther(before, after, x, y, color)) gone++
      if (isOther(after, before, x, y, color)) come++
      if (gone > pixels || come > pixels) return false
    }
  }
  return true
}

/** Two motions are the same when they take the same time, and when each picture of one has the same picture in the other one at almost the same time. */
export function isSameMotion(before: readonly Timed[], after: readonly Timed[], step: number, tolerance: { color: number; pixels: number } = MOTION_TOLERANCE): boolean {
  const [old, now] = [before, after].map((frames) => frames.flatMap(({ pixels, milliseconds }) => Array.from({ length: Math.max(1, Math.round(milliseconds / step)) }, () => pixels)))
  if (!old || !now || Math.abs(old.length - now.length) > STEPS_BESIDE) return false
  const isIn = (all: readonly Pixels[], at: number, wanted: Pixels) => all.slice(Math.max(0, Math.min(all.length - 1, at) - STEPS_BESIDE), at + STEPS_BESIDE + 1).some((each) => each === wanted || isSamePicture(each, wanted, tolerance))
  return now.every((pixels, at) => isIn(old, at, pixels)) && old.every((pixels, at) => isIn(now, at, pixels))
}

/**
 * The stamp of an element changes only when its look changes, because the reader must look at it again then.
 *
 * @param shot the words "commit, time" of the shoot of now
 * @param pictures the names of all pictures and motions of now
 * @param same the names of the ones that look as in the last build
 * @returns the stamp of the last build when each picture was there before and looks the same. A picture that is gone changes nothing.
 */
export function stampOf(last: Look | undefined, shot: string, pictures: readonly string[], same: ReadonlySet<string>): string {
  if (!last) return shot
  return last.shot === shot || pictures.every((name) => same.has(name)) ? last.stamp : shot
}
