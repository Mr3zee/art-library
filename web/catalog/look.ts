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
 * Two shoots of the same thing differ: the compression works in blocks, and an edge can lie some hundredths of a pixel beside its old place. So a pixel is
 * another one only when a channel differs by more than `color`, and a picture is another one only when it has more than `pixels` of them. The pictures
 * are at the half of their size here, so a line of one pixel has become paler, and the noise of an edge too.
 */
export const TOLERANCE = { color: 16, pixels: 60 } as const
/** A motion can start one picture earlier or later, because the answer of the library comes in the real time. */
const STEPS_BESIDE = 1

export function isSamePicture(before: Pixels, after: Pixels, { color, pixels }: { color: number; pixels: number } = TOLERANCE): boolean {
  if (before.width !== after.width || before.height !== after.height) return false
  let count = 0
  for (let at = 0; at < after.data.length; at += 4) {
    for (let channel = at; channel < at + 3; channel++) {
      if (Math.abs((before.data[channel] ?? 0) - (after.data[channel] ?? 0)) <= color) continue
      if (++count > pixels) return false
      break
    }
  }
  return true
}

/** Two motions are the same when they take the same time, and when each picture of one has the same picture in the other one at almost the same time. */
export function isSameMotion(before: readonly Timed[], after: readonly Timed[], step: number, tolerance: { color: number; pixels: number } = TOLERANCE): boolean {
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
