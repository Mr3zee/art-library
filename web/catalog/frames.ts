import type { Page } from '@playwright/test'
import type { Region } from './html.ts'

/** One picture of a motion. It has only the rectangle that is different than in the picture before. */
export interface Frame extends Region {
  /** The place of the rectangle on the sheet. */
  left: number
  top: number
  milliseconds: number
}

/** All pictures of a motion in one usual WebP, so each browser can show one of them alone. */
export interface FrameSheet {
  file: Buffer
  frames: Frame[]
}

/** At this quality, the smallest title on a spine still reads as in the picture before the compression. A higher one makes the page larger than its limit. */
const QUALITY = 0.5
/** A smaller difference of a color comes from the compression, and nobody sees it. */
const SAME_COLOR = 3
/** The compression mixes a pixel with the next three at an edge of its squares, so each rectangle has some of its own surroundings around it. */
const MARGIN = 4
/** The compression works in squares of this size. */
const BLOCK = 16
/** The compression leaves marks beside a sharp edge. When the edge moves on, the next picture must cover them, so its rectangle is larger by this on each side. */
const MARKS = 16

/**
 * Chooses the pictures for the steps of a motion, at equal times from its start to its last picture.
 *
 * @param times the time of each picture, in milliseconds
 * @returns the index of the picture for each step. A picture that stays for long can have more than one step.
 */
export function chooseSteps(times: readonly number[], count: number): number[] {
  const starts = times.map((_, index) => times.slice(0, index).reduce((sum, time) => sum + time, 0))
  const last = starts.at(-1) ?? 0
  return Array.from({ length: count }, (_, step) => starts.findLastIndex((start) => start <= (last * step) / Math.max(1, count - 1)))
}

/** Puts rectangles on a sheet that is about as wide as high: from the left to the right, and row by row. */
export function pack(sizes: readonly Pick<Region, 'width' | 'height'>[]): { places: { left: number; top: number }[]; width: number; height: number } {
  const roomOf = (length: number) => Math.ceil((length + 2 * MARGIN) / BLOCK) * BLOCK
  const area = sizes.reduce((sum, { width, height }) => sum + roomOf(width) * roomOf(height), 0)
  const most = Math.max(...sizes.map(({ width }) => roomOf(width)), Math.ceil(Math.sqrt(area)))
  let [left, top, row, wide] = [0, 0, 0, 0]
  const places = sizes.map(({ width, height }) => {
    if (left + roomOf(width) > most) [left, top, row] = [0, top + row, 0]
    const place = { left: left + MARGIN, top: top + MARGIN }
    left += roomOf(width)
    row = Math.max(row, roomOf(height))
    wide = Math.max(wide, left)
    return place
  })
  return { places, width: wide, height: top + row }
}

/**
 * Makes the sheet of a motion. Most of a picture doesn't change, so this costs no quality, and the file is much smaller than with complete pictures.
 *
 * @param urls the pictures as addresses with their data
 * @param pause the time of the last picture, in milliseconds
 */
export async function drawFrames(desk: Page, urls: readonly string[], size: { width: number; height: number }, milliseconds: number, pause: number): Promise<FrameSheet> {
  const regions = await desk.evaluate(async ({ urls, size: { width, height }, limit, marks }) => {
    const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('No canvas')
    context.imageSmoothingQuality = 'high'
    let shown: ImageData | null = null
    const found: ({ x: number; y: number; width: number; height: number } | null)[] = []
    for (const url of urls) {
      const image = new Image()
      image.src = url
      await image.decode()
      context.drawImage(image, 0, 0, width, height)
      const now: ImageData = context.getImageData(0, 0, width, height)
      let [left, top, right, bottom] = shown ? [width, height, 0, 0] : [0, 0, width, height]
      for (let at = 0; shown && at < now.data.length; at++) {
        if (Math.abs((now.data[at] ?? 0) - (shown.data[at] ?? 0)) <= limit) continue
        const [x, y] = [(at >> 2) % width, Math.floor((at >> 2) / width)]
        ;[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)]
      }
      if (right > left) [left, top, right, bottom] = [Math.max(0, left - marks), Math.max(0, top - marks), Math.min(width, right + marks), Math.min(height, bottom + marks)]
      found.push(right > left ? { x: left, y: top, width: right - left, height: bottom - top } : null)
      if (!shown) shown = now
      else for (let y = top; y < bottom; y++) shown.data.set(now.data.subarray((y * width + left) * 4, (y * width + right) * 4), (y * width + left) * 4)
    }
    return found
  }, { urls, size, limit: SAME_COLOR, marks: MARKS })
  const frames: (Frame & { url: string })[] = []
  for (const [index, region] of regions.entries()) {
    const last = frames.at(-1)
    if (region) frames.push({ ...region, left: 0, top: 0, milliseconds, url: urls[index] ?? '' })
    else if (last) last.milliseconds += milliseconds
  }
  const sheet = pack(frames)
  for (const [index, frame] of frames.entries()) Object.assign(frame, sheet.places[index])
  const last = frames.at(-1)
  if (last) last.milliseconds += pause - milliseconds
  const data = await desk.evaluate(async ({ frames, size, sheet, margin, quality }) => {
    const context = Object.assign(document.createElement('canvas'), sheet).getContext('2d')
    const whole = Object.assign(document.createElement('canvas'), size).getContext('2d')
    if (!context || !whole) throw new Error('No canvas')
    whole.imageSmoothingQuality = 'high'
    Object.assign(context, { fillStyle: '#8d8b88' }).fillRect(0, 0, sheet.width, sheet.height)
    for (const { url, x, y, width, height, left, top } of frames) {
      const image = new Image()
      image.src = url
      await image.decode()
      whole.drawImage(image, 0, 0, size.width, size.height)
      const [fromX, fromY] = [Math.max(0, x - margin), Math.max(0, y - margin)]
      const [wide, high] = [Math.min(size.width, x + width + margin) - fromX, Math.min(size.height, y + height + margin) - fromY]
      context.drawImage(whole.canvas, fromX, fromY, wide, high, left - (x - fromX), top - (y - fromY), wide, high)
    }
    const url = context.canvas.toDataURL('image/webp', quality)
    if (!url.startsWith('data:image/webp')) throw new Error(`The browser makes no WebP of ${String(sheet.width)} x ${String(sheet.height)} pixels.`)
    return url.slice(url.indexOf(',') + 1)
  }, { frames, size, sheet: { width: sheet.width, height: sheet.height }, margin: MARGIN, quality: QUALITY })
  return { file: Buffer.from(data, 'base64'), frames: frames.map(({ x, y, width, height, left, top, milliseconds }) => ({ x, y, width, height, left, top, milliseconds })) }
}
