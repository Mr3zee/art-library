import type { BookView } from 'art-library-client'
import { CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import { ribbonColor } from '../books/bookStyle.ts'
import { ratingText } from '../books/text.ts'
import { filmStatus } from './filmText.ts'

/** The parts of the leader from its free end, in parts of its width. */
const HEAD = 6.4
const FRAME = 1.36
/** The numbers before the first picture. The numbers 2 and 1 are black on a real leader. */
const COUNTDOWN = [8, 7, 6, 5, 4, 3] as const
/** The holes at both edges. */
const HOLES = { step: 0.227, width: 0.11, height: 0.075, edge: 0.035 }
/** The letters of the status stay between the holes. */
const LETTERS = 0.46
/** Below this brightness, the ground is dark, and the letters are pale. */
const DARK_GROUND = 0.42

const familyOf = (name: string) => (isFontFamily(name) ? `"${name}", ${fontFamilies[name]}` : name)

/** The words on the leader: the status of the film. A film on the trolley has none, and its leader has no dye. */
const keyOf = (film: BookView) => JSON.stringify([filmStatus(film), film.ribbon?.color ?? film.ribbon?.status ?? null, film.shelfRating?.quarters ?? null])

/** The print on the leader: the status on its colored head, the countdown, and black film. */
export class LeaderPicture {
  readonly texture: CanvasTexture
  private readonly canvas = document.createElement('canvas')
  private readonly length: number
  private readonly size: number
  private key = ''

  /** @param length the length of the strip in parts of its width @param pixels the height of the picture */
  constructor(length: number, pixels: number) {
    this.length = length
    this.size = Math.ceil(pixels)
    this.canvas.width = Math.ceil(length * this.size)
    this.canvas.height = this.size
    this.texture = new CanvasTexture(this.canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.minFilter = LinearMipmapLinearFilter
    this.texture.magFilter = LinearFilter
    this.texture.anisotropy = 8
  }

  /** The leader in front of the reader has another status than this film. */
  isOther(film: BookView): boolean {
    return this.key !== keyOf(film)
  }

  paint(film: BookView) {
    const context = this.canvas.getContext('2d')
    if (!context) return
    this.key = keyOf(film)
    context.save()
    context.scale(this.size, this.size)
    context.fillStyle = colors.black
    context.fillRect(0, 0, this.length, 1)
    this.paintHead(context, film)
    COUNTDOWN.forEach((number, index) => { paintFrame(context, HEAD + index * FRAME, number) })
    // The light of the table comes through the holes.
    context.fillStyle = colors.band.paper
    for (let x = HOLES.step / 2; x < this.length; x += HOLES.step) {
      for (const y of [HOLES.edge, 1 - HOLES.edge - HOLES.height]) context.fillRect(x, y, HOLES.width, HOLES.height)
    }
    context.restore()
    this.texture.needsUpdate = true
  }

  private paintHead(context: CanvasRenderingContext2D, film: BookView) {
    const ground = ribbonColor(film, new Color()) ?? new Color(colors.undyed)
    const { r, g, b } = ground.clone().convertLinearToSRGB()
    context.fillStyle = `#${ground.getHexString()}`
    context.fillRect(0, 0, HEAD, 1)
    const ink = 0.3 * r + 0.59 * g + 0.11 * b < DARK_GROUND ? colors.band.paleInk : colors.band.darkInk
    context.fillStyle = context.strokeStyle = ink
    const words = [filmStatus(film), film.shelfRating && ratingText(film.shelfRating)].filter(Boolean).join('  ·  ')
    if (!words) return
    context.textBaseline = 'alphabetic'
    const room = HEAD - 0.7
    context.font = `600 ${String(LETTERS)}px ${familyOf(tokens['font.spine.condensed'])}`
    const share = Math.min(1, room / context.measureText(words).width)
    context.font = `600 ${String(LETTERS * share)}px ${familyOf(tokens['font.spine.condensed'])}`
    context.fillText(words, 0.35, 0.5 + LETTERS * share * 0.36)
  }

  dispose() {
    this.texture.dispose()
  }
}

/** One frame of the countdown: two circles, a cross, and the number. */
function paintFrame(context: CanvasRenderingContext2D, left: number, number: number) {
  const [margin, top] = [0.05, 0.15]
  const [width, height] = [FRAME - 2 * margin, 1 - 2 * top]
  const [x, y] = [left + FRAME / 2, 0.5]
  context.fillStyle = colors.band.paper
  context.fillRect(left + margin, top, width, height)
  context.strokeStyle = context.fillStyle = colors.band.darkInk
  context.lineWidth = 0.014
  context.beginPath()
  context.moveTo(left + margin, y)
  context.lineTo(left + FRAME - margin, y)
  context.moveTo(x, top)
  context.lineTo(x, 1 - top)
  for (const radius of [0.3, 0.25]) {
    context.moveTo(x + radius, y)
    context.arc(x, y, radius, 0, Math.PI * 2)
  }
  context.stroke()
  context.font = `600 0.42px ${familyOf(tokens['font.spine.condensed'])}`
  context.textAlign = 'center'
  context.fillText(String(number), x, y + 0.15)
  context.textAlign = 'start'
}
