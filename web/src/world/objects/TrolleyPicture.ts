import colors from '../../design/trolley.colors.json' with { type: 'json' }
import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'
import type { CardWords } from './DeliveryCard.ts'
import { CARD_PAPER, DELIVERY_CARD } from './deliveryCardPlan.ts'
import { drawFibers } from './fibers.ts'
import { CARD_ALPHA, GAP, PaintedSheet, type Place } from './PaintedSheet.ts'
import type { PictureRect } from './PartsMesh.ts'
import { DECK, RIVET_DOWN, RIVETS, SLIP } from './trolleyForm.ts'
import { TROLLEY } from './trolleyPlan.ts'

const { paint: PAINT, strokes: STROKES, ground: GROUND, bare: BARE, dull: DULL, polished: POLISHED, stencil: STENCIL, grip: GRIP } = colors
/** The plain colors of the picture. A piece without words shows the middle of one of them. */
const SWATCHES = { rubber: colors.rubber, brass: tokens['color.brass.base'], twine: tokens['color.twine'] } as const
export type Swatch = keyof typeof SWATCHES
const SWATCH_NAMES = Object.keys(SWATCHES) as Swatch[]
const SWATCH_MM = 6
/** Paint, wood, and rubber. The shader knows them by this opacity, and gives the light of paper only to the rest, see `isPaperOpaque`. */
const PAINT_ALPHA = 0.8
/** This part of the paint's opacity goes away where the steel is bare, so the opacity there is below `BARE_ALPHA`. */
const BARE_CUT = 0.35

/** The places of the picture, from its upper edge down: the paint of the deck, then the label with the colors and the metal, and below them the papers and the sheet of the back. */
const LOW = DECK.height + GAP
const DECK_PLACE: Place = { x: 0, y: 0, ...DECK }
const LABEL_PLACE: Place = { x: 0, y: LOW, width: TROLLEY.label.width, height: TROLLEY.label.height }
const swatchPlace = (name: Swatch): Place => ({ x: LABEL_PLACE.width + GAP + SWATCH_NAMES.indexOf(name) * (SWATCH_MM + GAP), y: LOW, width: SWATCH_MM, height: SWATCH_MM })
const STEEL_PLACE: Place = { x: LABEL_PLACE.width + GAP + SWATCH_NAMES.length * (SWATCH_MM + GAP), y: LOW, width: 200, height: LABEL_PLACE.height }
const GRIP_PLACE: Place = { x: STEEL_PLACE.x + STEEL_PLACE.width + GAP, y: LOW, width: 150, height: LABEL_PLACE.height }
const TOP = LOW + LABEL_PLACE.height + GAP
const SLIP_PLACE: Place = { x: 0, y: TOP, ...SLIP }
/** The slip with its words, below the plain one. In its slot, it is about two times as wide as in the picture, so its letters are larger here. */
const WORDS_SCALE = 1.3
const WORDS_PLACE: Place = { x: 0, y: TOP + SLIP.height + GAP, width: SLIP.width * WORDS_SCALE, height: SLIP.height * WORDS_SCALE }
/** The delivery card, beside the slip. */
const CARD_PLACE: Place = { x: SLIP.width + GAP, y: TOP, ...CARD_PAPER }
const SHEET = { width: TROLLEY.sheet.right - TROLLEY.sheet.left, height: TROLLEY.sheet.high }
const SHEET_X = CARD_PLACE.x + CARD_PLACE.width + GAP
/** The sheet of the back is a little smaller in the picture, so it has space beside the papers. */
const SHEET_SCALE = (DECK.width - SHEET_X) / SHEET.width
const SHEET_PLACE: Place = { x: SHEET_X, y: TOP, width: SHEET.width * SHEET_SCALE, height: SHEET.height * SHEET_SCALE }

/** A soft hill with the height 1. */
const hill = (x: number, middle: number, wide: number) => Math.exp(-(((x - middle) / wide) ** 2))
/** Uneven values from 0 to 1 along a line, without steps. */
const uneven = (x: number, step: number, seed: number) => {
  const [cell, part] = [Math.floor(x / step), x / step - Math.floor(x / step)]
  const share = part * part * (3 - 2 * part)
  return hash(cell, seed, 7) * (1 - share) + hash(cell + 1, seed, 7) * share
}

/** An edge where the paint is gone. */
interface Rub {
  from: number
  to: number
  y: number
  /** The paint goes away in this direction from the edge: 1 is down in the picture. */
  down: 1 | -1
  /** How far, in millimeters, at this place of the edge. */
  deep: (x: number) => number
  seed: number
}

/** The middles of the two bundles on the deck. The books slide over the front edge there. */
const BUNDLES = TROLLEY.spaces.map(({ left, width }) => left + width / 2)
const WIDTH = TROLLEY.width
/** The hands take the back here, see `polishAt`. */
const HANDS = [120, 312].map((x) => x - TROLLEY.sheet.left)
const most = (values: readonly number[]) => Math.max(...values)

const FRONT_TOP = DECK.height - TROLLEY.thick
const DECK_RUBS: readonly Rub[] = [
  { from: 0, to: WIDTH, y: FRONT_TOP, down: 1, seed: 3, deep: (x) => 0.5 + 6 * most(BUNDLES.map((middle) => hill(x, middle, 62))) + 4.5 * hill(x, 0, 9) + 6 * hill(x, WIDTH, 12) },
  { from: 0, to: WIDTH, y: FRONT_TOP, down: -1, seed: 4, deep: (x) => 0.3 + 4.2 * most(BUNDLES.map((middle) => hill(x, middle, 66))) + 3 * hill(x, WIDTH, 10) },
  // Door posts and boxes knock only on the corners below.
  { from: 0, to: WIDTH, y: DECK.height, down: -1, seed: 5, deep: (x) => 0.1 + 5 * hill(x, 0, 10) + 4 * hill(x, WIDTH, 14) + 1.6 * hill(x, 262, 20) },
  { from: WIDTH, to: DECK.width, y: FRONT_TOP, down: 1, seed: 6, deep: (x) => 0.3 + 4 * hill(x, WIDTH, 16) },
  { from: WIDTH, to: DECK.width, y: DECK.height, down: -1, seed: 8, deep: (x) => 0.1 + 4 * hill(x, WIDTH, 12) },
]
const SHEET_RUBS: readonly Rub[] = [{ from: 0, to: SHEET.width, y: 0, down: 1, seed: 11, deep: (x) => 0.8 + 9 * most(HANDS.map((middle) => hill(x, middle, 48))) }]

/** What the trolley, the delivery card, and the packing slip share: one picture, so the room needs only one more. */
export class TrolleyPicture extends PaintedSheet {
  private stencil: string | null = null

  /** @param density pixels for one millimeter */
  constructor(density: number) {
    super(density, DECK.width, Math.max(WORDS_PLACE.y + WORDS_PLACE.height, TOP + CARD_PLACE.height, TOP + SHEET_PLACE.height) + GAP)
    for (const name of SWATCH_NAMES) this.paint(swatchPlace(name), SWATCHES[name], () => undefined, PAINT_ALPHA)
    this.paint(SLIP_PLACE, tokens['color.paper.slip'], (context) => { drawFibers(context, SLIP.width, SLIP.height, 0) })
    this.writeSlip(null)
    this.paintSteel()
    this.paintGrip()
    this.paintSheet()
  }

  get deckRect(): PictureRect {
    return this.rectOf(DECK_PLACE)
  }

  get sheetRect(): PictureRect {
    return this.rectOf(SHEET_PLACE)
  }

  get steelRect(): PictureRect {
    return this.rectOf(STEEL_PLACE)
  }

  get gripRect(): PictureRect {
    return this.rectOf(GRIP_PLACE)
  }

  get labelRect(): PictureRect {
    return this.rectOf(LABEL_PLACE)
  }

  /** The middle of a color, so no edge of it comes onto a piece. */
  swatchRect(name: Swatch): PictureRect {
    const { x, y, width, height } = swatchPlace(name)
    return this.rectOf({ x: x + width / 2, y: y + height / 2, width: 0, height: 0 })
  }

  /** The slip with its words. @param share the upper part of the slip that the sheet shows */
  slipRect(share: number): PictureRect {
    return this.rectOf({ ...WORDS_PLACE, height: WORDS_PLACE.height * share })
  }

  /** The slip below the words of the page. */
  plainSlipRect(share: number): PictureRect {
    return this.rectOf({ ...SLIP_PLACE, height: SLIP_PLACE.height * share })
  }

  get cardRect(): PictureRect {
    return this.rectOf(CARD_PLACE)
  }

  /** The title of the delivery card, and the count in smaller letters. The words are on the front half, which is the lower part of the paper. */
  writeCard({ title, count }: CardWords) {
    const { width, height } = CARD_PLACE
    this.paint(CARD_PLACE, tokens['color.paper.slip'], (context) => {
      const foot = height - DELIVERY_CARD.height
      drawFibers(context, width, height, foot + 3)
      this.line(context, title, 17, { x: width / 2, y: foot + 16, width: width - 10 })
      this.line(context, count, 14, { x: width / 2, y: foot + 33, width: width - 10 })
    }, CARD_ALPHA)
  }

  /** The deck with the word of the porter, sprayed through a stencil onto its front. The books and the hands rubbed the paint off later, also from the word. */
  writeStencil(text: string) {
    if (text === this.stencil) return
    this.stencil = text
    const { width, height } = DECK
    this.paint(DECK_PLACE, PAINT, (context) => {
      this.brush(context, width, height, 41)
      const { left, width: wide, height: high } = TROLLEY.stencil
      context.globalAlpha = 0.86
      this.line(context, text, high * 0.8, { x: left + wide / 2, y: height - TROLLEY.thick / 2, width: wide }, STENCIL)
    }, PAINT_ALPHA)
    this.within(DECK_PLACE, 1, (context) => {
      for (const rub of DECK_RUBS) this.rub(context, rub)
      // Each book leaves a fine mark from the front to the back.
      for (let mark = 0; mark < 90; mark++) {
        const part = (salt: number) => hash(mark, salt, 61)
        const x = (BUNDLES[mark % 2] ?? 0) + (part(1) + part(2) - 1) * 90
        const near = part(3) ** 2 * 70
        this.scratch(context, [x, FRONT_TOP - near], [x + (part(4) - 0.5) * 2, FRONT_TOP - near - 4 - part(5) * 22], 0.15 + part(6) * 0.3, 0.2 + part(7) * 0.5)
      }
      this.knocks(context, { width, top: FRONT_TOP, height: TROLLEY.thick, count: 26, seed: 71 })
    })
  }

  /** The same paper as the plain slip, with this ink on it. @param words as wide as the slip */
  writeSlip(words: HTMLCanvasElement | null) {
    this.paint(WORDS_PLACE, tokens['color.paper.slip'], (context) => {
      context.scale(WORDS_SCALE, WORDS_SCALE)
      drawFibers(context, SLIP.width, SLIP.height, 0)
      if (words) context.drawImage(words, 0, 0, SLIP.width, (words.height / words.width) * SLIP.width)
    })
  }

  /** The words of the label, for example "20 books, 1 of 2". */
  writeLabel(text: string) {
    const { width, height } = LABEL_PLACE
    this.paint(LABEL_PLACE, tokens['color.paper.slip'], (context) => {
      drawFibers(context, width, height, 0)
      this.line(context, text, 13, { x: width / 2, y: height / 2 + 0.5, width: width - 10 })
    }, CARD_ALPHA)
  }

  /** The sheet of the back: old dirt at its foot, a little rust below each rivet, and bare steel where the hands take it. */
  private paintSheet() {
    const { width, height } = SHEET
    this.paint(SHEET_PLACE, PAINT, (context) => {
      context.scale(SHEET_SCALE, SHEET_SCALE)
      this.brush(context, width, height, 43)
      const dirt = context.createLinearGradient(0, height * 0.45, 0, height)
      dirt.addColorStop(0, 'transparent')
      dirt.addColorStop(1, STROKES)
      context.globalAlpha = 0.5
      context.fillStyle = dirt
      context.fillRect(0, 0, width, height)
      context.fillStyle = GROUND
      for (const [index, x] of RIVETS.entries()) {
        const long = 7 + hash(index, 1, 83) * 16
        const run = context.createLinearGradient(0, RIVET_DOWN, 0, RIVET_DOWN + long)
        run.addColorStop(0, GROUND)
        run.addColorStop(1, 'transparent')
        context.globalAlpha = 0.25 + 0.3 * hash(index, 2, 83)
        context.beginPath()
        context.arc(x, RIVET_DOWN, 3.5, 0, 2 * Math.PI)
        context.fill()
        context.fillStyle = run
        context.fillRect(x - 1.1, RIVET_DOWN, 2.2, long)
        context.fillStyle = GROUND
      }
    }, PAINT_ALPHA)
    this.within(SHEET_PLACE, SHEET_SCALE, (context) => {
      for (const rub of SHEET_RUBS) this.rub(context, rub)
      this.knocks(context, { width, top: 0, height: height * 0.6, count: 34, seed: 73 })
    })
  }

  /** From dull steel at the left to steel that hands polish at the right, with fine marks. */
  private paintSteel() {
    const { width, height } = STEEL_PLACE
    this.paint(STEEL_PLACE, DULL, (context) => {
      const steel = context.createLinearGradient(0, 0, width, 0)
      steel.addColorStop(0, DULL)
      steel.addColorStop(1, POLISHED)
      context.fillStyle = steel
      context.fillRect(-GAP, -GAP, width + 2 * GAP, height + 2 * GAP)
      for (let mark = 0; mark < 260; mark++) {
        const part = (salt: number) => hash(mark, salt, 91)
        context.globalAlpha = 0.02 + part(1) * 0.07
        context.fillStyle = part(2) > 0.5 ? BARE : STROKES
        context.fillRect(part(3) * width, part(4) * height, 4 + part(5) * 30, 0.12 + part(6) * 0.3)
      }
    }, PAINT_ALPHA * (1 - BARE_CUT))
  }

  /** The wood of the grip along its length. The varnish is left only at its ends. Between them, the hands made the ash dark. */
  private paintGrip() {
    const { width, height } = GRIP_PLACE
    this.paint(GRIP_PLACE, GRIP, (context) => {
      context.strokeStyle = GROUND
      for (let line = 0; line < 90; line++) {
        const part = (salt: number) => hash(line, salt, 97)
        context.globalAlpha = 0.15 + part(1) * 0.4
        context.lineWidth = 0.12 + part(2) * 0.45
        context.beginPath()
        context.moveTo(part(3) * width * 0.6, part(4) * height)
        context.lineTo(width * (0.5 + part(5) * 0.5), part(4) * height + (part(6) - 0.5) * 1.6)
        context.stroke()
      }
      const hand = context.createLinearGradient(0, 0, width, 0)
      for (const [at, color] of [[0, 'transparent'], [0.25, STROKES], [0.42, 'transparent'], [0.6, STROKES], [0.85, 'transparent']] as const) hand.addColorStop(at, color)
      context.globalAlpha = 0.3
      context.fillStyle = hand
      context.fillRect(0, -GAP, width, height + 2 * GAP)
      const varnish = context.createLinearGradient(0, 0, width, 0)
      for (const [at, color] of [[0, GROUND], [0.14, 'transparent'], [0.88, 'transparent'], [1, GROUND]] as const) varnish.addColorStop(at, color)
      context.globalAlpha = 0.6
      context.fillStyle = varnish
      context.fillRect(0, -GAP, width, height + 2 * GAP)
    }, PAINT_ALPHA)
  }

  /** Old enamel isn't one even color: the brush left its strokes, and the sun and the hands made it paler in some places. */
  private brush(context: CanvasRenderingContext2D, width: number, height: number, seed: number) {
    for (let cloud = 0; cloud < 60; cloud++) {
      const part = (salt: number) => hash(cloud, salt, seed)
      const [x, y, wide] = [part(1) * width, part(2) * height, 12 + part(3) * 46]
      const soft = context.createRadialGradient(x, y, 0, x, y, wide)
      soft.addColorStop(0, part(4) > 0.45 ? STROKES : BARE)
      soft.addColorStop(1, 'transparent')
      context.globalAlpha = part(4) > 0.45 ? 0.2 : 0.055
      context.fillStyle = soft
      context.fillRect(x - wide, y - wide, 2 * wide, 2 * wide)
    }
    for (let line = 0; line < height * 1.3; line++) {
      const part = (salt: number) => hash(line, salt, seed + 1)
      const [x, y, long] = [part(1) * width * 1.2 - width * 0.2, part(2) * height, width * (0.08 + part(3) * 0.3)]
      context.strokeStyle = part(4) > 0.35 ? STROKES : BARE
      context.globalAlpha = part(4) > 0.35 ? 0.05 + part(5) * 0.16 : 0.02 + part(5) * 0.05
      context.lineWidth = 0.15 + part(6) * 0.5
      context.beginPath()
      context.moveTo(x, y)
      context.bezierCurveTo(x + long / 3, y + part(7) - 0.5, x + (long * 2) / 3, y + part(8) - 0.5, x + long, y)
      context.stroke()
    }
  }

  /** Draws on a painted part. The origin is its left upper corner, and nothing goes over its edges. */
  private within(place: Place, scale: number, draw: (context: CanvasRenderingContext2D) => void) {
    const { context } = this
    const { x, y, width, height } = place
    if (!context) return
    context.save()
    context.beginPath()
    context.rect(x - GAP / 2, y - GAP / 2, width + GAP, height + GAP)
    context.clip()
    context.translate(x, y)
    context.scale(scale, scale)
    draw(context)
    context.restore()
    this.change(place)
  }

  /** Fills or strokes with a color. On bare steel, a part of the opacity goes away too. */
  private lay(context: CanvasRenderingContext2D, color: string, alpha: number, isBare: boolean, draw: () => void) {
    context.save()
    context.globalCompositeOperation = 'source-atop'
    context.globalAlpha = alpha
    context.fillStyle = context.strokeStyle = color
    draw()
    if (isBare) {
      context.globalCompositeOperation = 'destination-out'
      context.globalAlpha = BARE_CUT * alpha
      draw()
    }
    context.restore()
  }

  /** The paint is gone from an edge: a dark line where it ends, then the ground coat, and the bare steel at the edge itself. */
  private rub(context: CanvasRenderingContext2D, { from, to, y, down, deep, seed }: Rub) {
    const outline = (share: number, more: number) => {
      context.beginPath()
      context.moveTo(from, y - down * GAP)
      for (let x = from; x <= to; x += 0.4) {
        const rough = 0.12 + 1.15 * uneven(x, 17, seed) * (0.45 + 0.55 * uneven(x, 5.5, seed + 20)) + 0.12 * uneven(x, 1.3, seed + 40)
        context.lineTo(x, y + down * (deep(x) * share * rough + more))
      }
      context.lineTo(to, y - down * GAP)
      context.closePath()
    }
    for (const [color, share, more, alpha, isBare] of [[STROKES, 1.15, 0.3, 0.4, false], [GROUND, 1.15, 0, 0.75, false], [BARE, 0.92, -0.2, 0.95, true]] as const) {
      this.lay(context, color, alpha, isBare, () => {
        outline(share, more)
        context.fill()
      })
    }
  }

  private scratch(context: CanvasRenderingContext2D, [x, y]: readonly [number, number], [toX, toY]: readonly [number, number], wide: number, alpha: number) {
    this.lay(context, BARE, alpha, true, () => {
      context.lineWidth = wide
      context.beginPath()
      context.moveTo(x, y)
      context.lineTo(toX, toY)
      context.stroke()
    })
  }

  /** Small chips where a corner of a box hit the paint. */
  private knocks(context: CanvasRenderingContext2D, { width, top, height, count, seed }: { width: number; top: number; height: number; count: number; seed: number }) {
    for (let knock = 0; knock < count; knock++) {
      const part = (salt: number) => hash(knock, salt, seed)
      const [x, y, size] = [part(1) * width, top + part(2) * height, 0.35 + part(3) ** 4 * 2.4]
      const chip = (scale: number) => () => {
        context.beginPath()
        for (let corner = 0; corner < 7; corner++) {
          const [turn, far] = [(corner / 7) * 2 * Math.PI, size * scale * (0.6 + 0.8 * hash(knock, corner, seed + 1))]
          context.lineTo(x + Math.cos(turn) * far * 1.5, y + Math.sin(turn) * far)
        }
        context.closePath()
        context.fill()
      }
      this.lay(context, GROUND, 0.7, false, chip(1))
      if (size > 0.6) this.lay(context, BARE, 0.9, true, chip(0.75))
    }
  }
}
