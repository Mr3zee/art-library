import type { Page } from '@playwright/test'
import type { Region } from './html.ts'

/** A rectangle of a picture that is different than in the picture before. A picture has one or more of them, one after the other. */
export interface Frame extends Region {
  /** The place of the rectangle on the sheet. */
  left: number
  top: number
  /** The time of the picture. It is 0 when the next rectangle is a part of the same picture. */
  milliseconds: number
}

/** All pictures of a motion in one usual WebP, so each browser can show one of them alone. */
export interface FrameSheet {
  file: Buffer
  frames: Frame[]
}

/** At this quality, the smallest title on a spine still reads as in the picture before the compression. A still part keeps the marks of its first picture, and at 0.5 they show. */
const QUALITY = 0.6
/** A smaller difference of a color comes from the compression, and nobody sees it. */
const SAME_COLOR = 3
/** The compression mixes a pixel with its neighbors, so each rectangle has some of its own surroundings around it. */
const MARGIN = 8
/** The compression works in squares of this size. */
const BLOCK = 16
/** One more rectangle has its own edge and numbers. They cost about as many bytes as so many pixels: 17 motions had the smallest files with this value. */
const COST_OF_ONE = 8192

type Size = Pick<Region, 'width' | 'height'>

/** The length on the sheet that a rectangle needs in one direction. */
const roomOf = (length: number) => Math.ceil((length + 2 * MARGIN) / BLOCK) * BLOCK
const costOf = ({ width, height }: Size) => roomOf(width) * roomOf(height) + COST_OF_ONE

function around(a: Region, b: Region): Region {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)]
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

/** Joins two rectangles to one around both, as long as this needs less room on the sheet. */
export function join(regions: readonly Region[]): Region[] {
  const all = [...regions]
  for (;;) {
    let best: { gain: number; first: number; second: number; both: Region } | null = null
    for (const [first, a] of all.entries()) {
      for (let second = first + 1; second < all.length; second++) {
        const b = all[second]
        if (!b) continue
        const both = around(a, b)
        const gain = costOf(a) + costOf(b) - costOf(both)
        if (gain > (best?.gain ?? 0)) best = { gain, first, second, both }
      }
    }
    if (!best) return all
    all[best.first] = best.both
    all.splice(best.second, 1)
  }
}

/** @returns the rectangles of each picture */
export function groupFrames<Each extends Pick<Frame, 'milliseconds'>>(frames: readonly Each[]): Each[][] {
  const pictures: Each[][] = []
  let isOpen = false
  for (const frame of frames) {
    if (isOpen) pictures.at(-1)?.push(frame)
    else pictures.push([frame])
    isOpen = frame.milliseconds === 0
  }
  return pictures
}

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

/** Puts rectangles on a sheet that is about as wide as high: from the left to the right, and row by row, the highest ones first. */
export function pack(sizes: readonly Size[]): { places: { left: number; top: number }[]; width: number; height: number } {
  const area = sizes.reduce((sum, { width, height }) => sum + roomOf(width) * roomOf(height), 0)
  const most = Math.max(...sizes.map(({ width }) => roomOf(width)), Math.ceil(Math.sqrt(area)))
  let [left, top, row, wide] = [0, 0, 0, 0]
  const places = sizes.map(() => ({ left: 0, top: 0 }))
  for (const [index, { width, height }] of [...sizes.entries()].sort(([, a], [, b]) => b.height - a.height)) {
    if (left + roomOf(width) > most) [left, top, row] = [0, top + row, 0]
    places[index] = { left: left + MARGIN, top: top + MARGIN }
    left += roomOf(width)
    row = Math.max(row, roomOf(height))
    wide = Math.max(wide, left)
  }
  return { places, width: wide, height: top + row }
}

/**
 * Makes the sheet of a motion. Most of a picture doesn't change, so this costs no quality, and the file is much smaller than with complete pictures.
 * Two things that move far from each other have two rectangles, so the still ground between them isn't in the file again.
 *
 * @param urls the pictures as addresses with their data
 * @param pause the time of the last picture, in milliseconds
 */
export async function drawFrames(desk: Page, urls: readonly string[], size: { width: number; height: number }, milliseconds: number, pause: number): Promise<FrameSheet> {
  const regions = await desk.evaluate(async ({ urls, size: { width, height }, limit, square }) => {
    const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('No canvas')
    context.imageSmoothingQuality = 'high'
    let shown: ImageData | null = null
    const found: { x: number; y: number; width: number; height: number }[][] = []
    for (const url of urls) {
      const image = new Image()
      image.src = url
      await image.decode()
      context.drawImage(image, 0, 0, width, height)
      const now: ImageData = context.getImageData(0, 0, width, height)
      if (!shown) {
        shown = now
        found.push([{ x: 0, y: 0, width, height }])
        continue
      }
      // The changed pixels of each square, and squares beside each other are one rectangle.
      const parts: { left: number; top: number; right: number; bottom: number }[] = []
      for (let row = 0; row < height; row += square) {
        let isBeside = false
        for (let column = 0; column < width; column += square) {
          let [left, top, right, bottom] = [width, height, 0, 0]
          for (let y = row; y < Math.min(height, row + square); y++) {
            for (let x = column; x < Math.min(width, column + square); x++) {
              const at = (y * width + x) * 4
              if ([0, 1, 2, 3].every((channel) => Math.abs((now.data[at + channel] ?? 0) - (shown?.data[at + channel] ?? 0)) <= limit)) continue
              ;[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)]
            }
          }
          const last = parts.at(-1)
          if (right === 0) isBeside = false
          else if (isBeside && last) Object.assign(last, { top: Math.min(last.top, top), right, bottom: Math.max(last.bottom, bottom) })
          else {
            parts.push({ left, top, right, bottom })
            isBeside = true
          }
        }
      }
      found.push(parts.map(({ left, top, right, bottom }) => ({ x: left, y: top, width: right - left, height: bottom - top })))
      for (const { left, top, right, bottom } of parts) for (let y = top; y < bottom; y++) shown.data.set(now.data.subarray((y * width + left) * 4, (y * width + right) * 4), (y * width + left) * 4)
    }
    return found
  }, { urls, size, limit: SAME_COLOR, square: BLOCK })
  const pictures: { url: string; milliseconds: number; parts: Omit<Frame, 'milliseconds'>[] }[] = []
  for (const [index, changed] of regions.entries()) {
    const last = pictures.at(-1)
    if (changed.length > 0) pictures.push({ url: urls[index] ?? '', milliseconds, parts: join(changed).map((region) => ({ ...region, left: 0, top: 0 })) })
    else if (last) last.milliseconds += milliseconds
  }
  const parts = pictures.flatMap((picture) => picture.parts)
  const sheet = pack(parts)
  for (const [index, part] of parts.entries()) Object.assign(part, sheet.places[index])
  const last = pictures.at(-1)
  if (last) last.milliseconds += pause - milliseconds
  const data = await desk.evaluate(async ({ pictures, size, sheet, margin, quality }) => {
    const context = Object.assign(document.createElement('canvas'), sheet).getContext('2d')
    const whole = Object.assign(document.createElement('canvas'), size).getContext('2d')
    if (!context || !whole) throw new Error('No canvas')
    whole.imageSmoothingQuality = 'high'
    Object.assign(context, { fillStyle: '#8d8b88' }).fillRect(0, 0, sheet.width, sheet.height)
    for (const { url, parts } of pictures) {
      const image = new Image()
      image.src = url
      await image.decode()
      whole.drawImage(image, 0, 0, size.width, size.height)
      for (const { x, y, width, height, left, top } of parts) {
        const [fromX, fromY] = [Math.max(0, x - margin), Math.max(0, y - margin)]
        const [wide, high] = [Math.min(size.width, x + width + margin) - fromX, Math.min(size.height, y + height + margin) - fromY]
        context.drawImage(whole.canvas, fromX, fromY, wide, high, left - (x - fromX), top - (y - fromY), wide, high)
      }
    }
    const url = context.canvas.toDataURL('image/webp', quality)
    if (!url.startsWith('data:image/webp')) throw new Error(`The browser makes no WebP of ${String(sheet.width)} x ${String(sheet.height)} pixels.`)
    return url.slice(url.indexOf(',') + 1)
  }, { pictures, size, sheet: { width: sheet.width, height: sheet.height }, margin: MARGIN, quality: QUALITY })
  return { file: Buffer.from(data, 'base64'), frames: pictures.flatMap(({ parts, milliseconds }) => parts.map((part, index) => ({ ...part, milliseconds: index === parts.length - 1 ? milliseconds : 0 }))) }
}
