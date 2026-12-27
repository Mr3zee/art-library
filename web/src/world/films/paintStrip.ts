import type { RatingView } from 'art-library-client'
import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { lettersSoFar, tokens } from '../../design/design.ts'
import { graphemes } from '../../texts/Formats.ts'
import { inkMiddle } from '../inkMiddle.ts'
import { quartersOf, ringFill, wholeOf } from '../ratingRing.ts'
import { familyOf } from './paintBand.ts'
import type { StripPrint, StripSeason } from './stripPunch.ts'
import { DIAL, partsOfRow, RATING_RADIUS, ringsOf, rowPlace, type StripPlan } from './stripPlan.ts'

/** The smallest letters have this height on the window. */
const LEAST_PX = 11.3

/** The lines and the mark of a row go this far beyond its words. */
const ROW_END_MM = 3

/** A rider beside the row of the season that is out: an arrow with a thickness. It sits on the leather bar, or it holds the edge of the paper. */
export const TIP = { width: 5, height: 9, depth: 1.6, bevel: 0.45, onPaper: 1.6 } as const

/** The place of a small card that says "a review is here". */
const ICON = { width: 9.4, height: 7 } as const

/** The soft shadow of the left arrow. The lamp hangs above, so it is below the arrow. @param middle the middle of the arrow */
function paintShadowOfTip(context: CanvasRenderingContext2D, middle: number) {
  context.fillStyle = colors.strip.hole
  context.globalAlpha = 0.075
  for (let step = 0; step < 6; step++) {
    const wide = TIP.bevel + step * 0.28
    context.beginPath()
    context.moveTo(0, middle + 0.9 - TIP.height / 2 - wide)
    context.lineTo(TIP.onPaper + TIP.width / 2 + wide * 1.4, middle + 0.9)
    context.lineTo(0, middle + 0.9 + TIP.height / 2 + wide)
    context.fill()
  }
  context.globalAlpha = 1
}

/** The picture of the strip: the head, and below it all rows. The strip shows a part of the rows. */
export class StripPicture {
  readonly texture: CanvasTexture
  readonly plan: StripPlan
  readonly canvas = document.createElement('canvas')
  private readonly pixels: number
  private readonly least: number
  private key = ''

  /** @param scale CSS pixels for one millimeter @param ratio pixels for one CSS pixel */
  constructor(plan: StripPlan, scale: number, ratio: number) {
    this.plan = plan
    this.pixels = scale * ratio
    this.least = LEAST_PX / scale
    this.canvas.width = Math.ceil(plan.width * this.pixels)
    this.canvas.height = Math.ceil((plan.head + plan.rowsHeight) * this.pixels)
    this.texture = new CanvasTexture(this.canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.minFilter = this.texture.magFilter = LinearFilter
    this.texture.generateMipmaps = false
  }

  /**
   * @param top the upper edge of the marked row, below the head. The mark goes with the arrows from one row to the next one.
   * @param hasTip the left arrow is on the paper, so the paper has its shadow
   * @returns `false` when the picture is the same
   */
  paint(print: StripPrint, top = rowPlace(this.plan, print.current).top, hasTip = false): boolean {
    const mark = Math.round(top * this.pixels) / this.pixels
    const key = JSON.stringify([print, mark, hasTip, lettersSoFar()])
    const context = this.canvas.getContext('2d')
    if (!context || key === this.key) return false
    this.key = key
    const { plan, pixels } = this
    context.setTransform(pixels, 0, 0, pixels, 0, 0)
    // The last pixels are only half covered by the paper, so a second print would make them darker.
    context.clearRect(0, 0, plan.width + 1, plan.head + plan.rowsHeight + 1)
    context.fillStyle = colors.strip.paper
    context.fillRect(0, 0, plan.width, plan.head + plan.rowsHeight)
    this.paintHead(context, print)
    if (!plan.isSingle && print.seasons.length > 0) {
      const { left, width, height } = rowPlace(plan, print.current)
      context.fillStyle = colors.strip.current
      context.globalAlpha = 0.62
      context.fillRect(left - ROW_END_MM, plan.head + mark + 0.4, width + 2 * ROW_END_MM, height - 0.8)
      context.globalAlpha = 1
      if (hasTip && plan.columns.length === 1) paintShadowOfTip(context, plan.head + mark + height / 2)
    }
    print.seasons.forEach((season, index) => {
      const place = rowPlace(plan, index)
      context.save()
      context.translate(place.left, plan.head + place.top)
      this.paintRow(context, season, place)
      context.restore()
    })
    this.texture.needsUpdate = true
    return true
  }

  private paintHead(context: CanvasRenderingContext2D, { title, subtitle, hasReview }: StripPrint) {
    const { plan: { width, head, columns }, least } = this
    const space = width - 2 * 24
    context.fillStyle = tokens['color.ink.print']
    writeFit(context, title, familyOf('font.print'), { x: width / 2, y: head * 0.33, size: Math.max(least, Math.min(15, width / 18)), least, width: space, weight: 600 })
    writeFit(context, subtitle, familyOf('font.typewriter'), { x: width / 2, y: head * 0.74, size: Math.max(least, 7.6), least, width: space })
    if (hasReview) paintIcon(context, width - 15, head * 0.44)
    context.fillStyle = colors.strip.margin
    // The line ends where the rows end.
    const [first, last] = [columns[0], columns.at(-1)]
    if (first && last) context.fillRect(first.left - ROW_END_MM, head - 0.5, last.left + last.width - first.left + 2 * ROW_END_MM, 0.5)
  }

  private paintRow(context: CanvasRenderingContext2D, season: StripSeason, { width, height }: { width: number; height: number }) {
    const { plan: { isSingle }, least } = this
    const parts = partsOfRow({ width, height }, this.plan)
    context.fillStyle = colors.strip.rule
    if (!isSingle) context.fillRect(-ROW_END_MM, height - 0.35, width + 2 * ROW_END_MM, 0.35)
    context.fillStyle = tokens['color.ink.print']
    writeFit(context, season.label, familyOf('font.typewriter'), { ...parts.number, size: Math.max(least, 10), least: least * 0.98, width: this.plan.numberWidth - 1 })
    context.save()
    context.translate(parts.rings.left, parts.rings.top)
    this.paintEpisodes(context, season, parts.rings, isSingle)
    context.restore()
    context.fillStyle = tokens['color.ink.print']
    if (parts.counter && season.counter) writeFit(context, season.counter, familyOf('font.typewriter'), { ...parts.counter, size: Math.max(least, 9), least, width: width - parts.counter.x, align: 'left' })
    const words = season.offer || season.date
    if (words) {
      context.save()
      if (season.written !== undefined) {
        context.beginPath()
        context.rect(parts.date.x - 1, 0, (parts.date.width + 2) * season.written, height)
        context.clip()
      }
      // The offer lies on the orange row, so it has the ink of the print.
      context.fillStyle = tokens[season.offer ? 'color.ink.print' : 'color.ink.pen']
      writeFit(context, words, familyOf('font.handwriting'), { ...parts.date, size: Math.max(least * 1.15, 10.5), least: season.offer ? least : least * 1.05, align: 'left' })
      context.restore()
    }
    if (season.hasReview && parts.icon) paintIcon(context, parts.icon.x, parts.icon.y)
    if (season.rating) paintRating(context, season.rating, parts.rating, least)
  }

  private paintEpisodes(context: CanvasRenderingContext2D, { count, seen, hasDial, counter }: StripSeason, area: { width: number; height: number }, isSingle: boolean) {
    const { least } = this
    if (hasDial) {
      const x = DIAL.middle
      const y = area.height / 2
      paintDial(context, x, y, count === null ? 0 : seen / Math.max(1, count))
      context.fillStyle = tokens['color.ink.print']
      writeFit(context, counter, familyOf('font.typewriter'), { x: x + DIAL.radius + 4, y, size: Math.max(least, 9), least, width: area.width - x - DIAL.radius - 6, align: 'left' })
      return
    }
    // Nobody knows the length of the season: the row has the rings that are punched, and one more.
    const { pitch, rings } = ringsOf(area, count ?? seen + 1, isSingle)
    const radius = pitch * 0.36
    rings.forEach(({ x, y }, index) => {
      const isSeen = index < seen
      const isNext = index === seen
      // A line is never thinner than one pixel of the window, because a pale ring disappears in the light of the lamp.
      context.lineWidth = Math.max((1.15 * least) / LEAST_PX, radius * (isNext ? 0.26 : 0.16))
      context.strokeStyle = isNext ? colors.strip.next : colors.strip.ring
      if (count === null && !isSeen) context.setLineDash([radius * 0.6, radius * 0.4])
      context.beginPath()
      context.arc(x, y, radius, 0, 2 * Math.PI)
      context.stroke()
      context.setLineDash([])
      if (isSeen) paintHole(context, x, y, radius * 0.92)
    })
  }

  dispose() {
    this.texture.dispose()
  }
}

/**
 * A round hole in the thick paper. The light comes from the upper right: the paper throws a shadow into the hole there, and its cut edge is bright on the
 * other side. The edge of the paper around the hole is pressed down a little by the punch.
 */
function paintHole(context: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  context.save()
  context.translate(x, y)
  const pressed = context.createRadialGradient(0, 0, radius, 0, 0, radius * 1.32)
  pressed.addColorStop(0, `${colors.strip.ring}73`)
  pressed.addColorStop(1, `${colors.strip.ring}00`)
  context.fillStyle = pressed
  context.beginPath()
  context.arc(0, 0, radius * 1.32, 0, 2 * Math.PI)
  context.fill()
  context.fillStyle = colors.strip.fold
  context.beginPath()
  context.arc(0, 0, radius, 0, 2 * Math.PI)
  context.fill()
  context.clip()
  const deep = context.createLinearGradient(radius, -radius, -radius, radius)
  deep.addColorStop(0, colors.strip.hole)
  deep.addColorStop(0.65, colors.strip.hole)
  deep.addColorStop(1, colors.strip.ring)
  context.fillStyle = deep
  context.beginPath()
  context.arc(radius * 0.1, -radius * 0.12, radius * 0.97, 0, 2 * Math.PI)
  context.fill()
  context.restore()
}

interface Written { x: number; y: number; size: number; least: number; width: number; weight?: number; align?: 'left' | 'center' }

/** Writes a line around its middle. A long one gets smaller, and then it ends with an ellipsis. */
export function writeFit(context: CanvasRenderingContext2D, text: string, family: string, { x, y, size, least, width, weight = 400, align = 'center' }: Written) {
  const measure = (value: string, px: number) => {
    context.font = `${String(weight)} ${String(px)}px ${family}`
    return context.measureText(value).width
  }
  // The canvas rounds the letters of a small font, so the measure uses a large one.
  const wide = measure(text, 100) / 100
  const fit = Math.max(least, Math.min(size, width / Math.max(wide, 0.01)))
  let shown = text
  if (wide * fit > width + 0.05) {
    const letters = graphemes(text)
    while (letters.length > 1 && (measure(`${letters.join('')}…`, 100) / 100) * fit > width) letters.pop()
    shown = `${letters.join('').trimEnd()}…`
  }
  context.save()
  context.translate(x, y)
  context.scale(fit / 100, fit / 100)
  measure(shown, 100)
  context.textAlign = align
  context.textBaseline = 'alphabetic'
  context.fillText(shown, 0, 32)
  context.restore()
}

/** A small card with two lines of a pen: a review is there. */
function paintIcon(context: CanvasRenderingContext2D, x: number, y: number) {
  const { width, height } = ICON
  context.lineWidth = 0.7
  context.strokeStyle = colors.strip.ring
  context.fillStyle = tokens['color.paper.light']
  context.beginPath()
  context.rect(x - width / 2, y - height / 2, width, height)
  context.fill()
  context.stroke()
  context.fillStyle = tokens['color.ink.pen']
  context.fillRect(x - width * 0.32, y - 1.3, width * 0.64, 0.7)
  context.fillRect(x - width * 0.32, y + 0.8, width * 0.42, 0.7)
}

/** The stamp of a rating: its number, and a ring that shows the quarters. */
export function paintRating(context: CanvasRenderingContext2D, rating: RatingView, { x, y }: { x: number; y: number }, least: number, radius = RATING_RADIUS) {
  context.save()
  context.translate(x, y)
  context.strokeStyle = tokens['color.ink.stamp']
  context.lineWidth = 0.5
  context.beginPath()
  context.arc(0, 0, radius, 0, 2 * Math.PI)
  context.stroke()
  context.lineWidth = 1.5
  context.stroke(new Path2D(ringFill(quartersOf(rating), radius)))
  context.fillStyle = tokens['color.ink.print']
  const text = String(wholeOf(rating))
  const family = familyOf('font.typewriter')
  const size = Math.max(least, radius * (text.length > 1 ? 1 : 1.2))
  const ink = inkMiddle(text, '600', family)
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  context.scale(size / 100, size / 100)
  context.font = `600 100px ${family}`
  context.fillText(text, -ink.x * 100, -ink.y * 100)
  context.restore()
}

/** A dial with marks around it. The orange part shows how much of the season is seen. */
function paintDial(context: CanvasRenderingContext2D, x: number, y: number, share: number) {
  const { radius } = DIAL
  const start = -Math.PI / 2
  context.lineWidth = 0.5
  context.strokeStyle = colors.strip.ring
  context.beginPath()
  context.arc(x, y, radius, 0, 2 * Math.PI)
  for (let mark = 0; mark < 12; mark++) {
    const angle = (mark / 12) * 2 * Math.PI
    context.moveTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius)
    context.lineTo(x + Math.cos(angle) * radius * 0.84, y + Math.sin(angle) * radius * 0.84)
  }
  context.stroke()
  context.fillStyle = colors.strip.hole
  context.beginPath()
  context.moveTo(x, y)
  context.arc(x, y, radius * 0.7, start, start + share * 2 * Math.PI)
  context.fill()
  context.strokeStyle = colors.strip.next
  context.lineWidth = 0.9
  context.beginPath()
  context.moveTo(x, y)
  context.lineTo(x + Math.cos(start + share * 2 * Math.PI) * radius * 0.95, y + Math.sin(start + share * 2 * Math.PI) * radius * 0.95)
  context.stroke()
}

