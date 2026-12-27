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

/** The place of a small card that says "a review is here". */
const ICON = { width: 9.4, height: 7 } as const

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

  /** @returns `false` when the picture is the same */
  paint(print: StripPrint): boolean {
    const key = JSON.stringify([print, lettersSoFar()])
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
    print.seasons.forEach((season, index) => {
      const place = rowPlace(plan, index)
      context.save()
      context.translate(place.left, plan.head + place.top)
      this.paintRow(context, season, place, index === print.current && !plan.isSingle)
      context.restore()
    })
    this.texture.needsUpdate = true
    return true
  }

  private paintHead(context: CanvasRenderingContext2D, { title, subtitle, hasReview }: StripPrint) {
    const { plan: { width, head }, least } = this
    const space = width - 2 * 24
    context.fillStyle = tokens['color.ink.print']
    writeFit(context, title, familyOf('font.print'), { x: width / 2, y: head * 0.33, size: Math.max(least, Math.min(15, width / 18)), least, width: space, weight: 600 })
    writeFit(context, subtitle, familyOf('font.typewriter'), { x: width / 2, y: head * 0.74, size: Math.max(least, 7.6), least, width: space })
    if (hasReview) paintIcon(context, width - 15, head * 0.44)
    context.fillStyle = colors.strip.margin
    context.fillRect(4, head - 0.5, width - 8, 0.5)
  }

  private paintRow(context: CanvasRenderingContext2D, season: StripSeason, { width, height }: { width: number; height: number }, isCurrent: boolean) {
    const { plan: { isSingle }, least } = this
    const parts = partsOfRow({ width, height }, this.plan)
    if (isCurrent) {
      context.fillStyle = colors.strip.current
      context.globalAlpha = 0.62
      context.fillRect(-3, 0.4, width + 6, height - 0.8)
      context.globalAlpha = 1
    }
    context.fillStyle = colors.strip.rule
    if (!isSingle) context.fillRect(0, height - 0.35, width, 0.35)
    context.fillStyle = tokens['color.ink.print']
    writeFit(context, season.label, familyOf('font.typewriter'), { ...parts.number, size: Math.max(least, 10), least: least * 0.98, width: this.plan.numberWidth - 1 })
    context.save()
    context.translate(parts.rings.left, parts.rings.top)
    this.paintEpisodes(context, season, parts.rings, isSingle)
    context.restore()
    context.fillStyle = tokens['color.ink.print']
    if (parts.counter && season.counter) writeFit(context, season.counter, familyOf('font.typewriter'), { ...parts.counter, size: Math.max(least, 9), least, width: width - parts.counter.x, align: 'left' })
    context.fillStyle = tokens['color.ink.pen']
    if (season.date) writeFit(context, season.date, familyOf('font.handwriting'), { ...parts.date, size: Math.max(least * 1.15, 10.5), least: least * 1.05, align: 'left' })
    if (season.offer) {
      context.fillStyle = colors.strip.next
      writeFit(context, season.offer, familyOf('font.handwriting'), { ...parts.date, size: Math.max(least * 1.15, 10.5), least, align: 'left' })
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

