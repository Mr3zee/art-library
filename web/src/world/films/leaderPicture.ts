import type { BookView } from 'art-library-client'
import { CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import { ribbonColor } from '../books/bookStyle.ts'
import { ratingText } from '../books/text.ts'
import { FRAME, PICTURE, PRINT_LENGTH } from './film35.ts'
import { filmStatus } from './filmText.ts'

/** The numbers before the first picture. The numbers 2 and 1 are black on a real leader. */
const COUNTDOWN = [8, 7, 6, 5, 4, 3] as const
const BLACK_FRAMES = 2
/** The colored head has at least this number of frames, and more for a long status. */
const HEAD_FRAMES = { least: 7, most: 13 }
/** Space before and after the words. */
const MARGIN = 0.36
/** A graphics card can take a picture that is this wide. */
const MOST_PIXELS = 4096
/** The picture has more pixels than the screen, so the numbers stay sharp in the bend. */
const SHARP = 1.5
/** The pictures of the film are darker than the poster, because no lamp is behind them. */
const DENSITY = 0.42
/** The letters of the status stay between the holes. */
const LETTERS = 0.46
/** Below this brightness, the ground is dark, and the letters are pale. */
const DARK_GROUND = 0.42

const familyOf = (name: string) => (isFontFamily(name) ? `"${name}", ${fontFamilies[name]}` : name)

/** The words on the leader: the status of the film. A film on the trolley has none, and its leader has no dye. */
const keyOf = (film: BookView) => JSON.stringify([filmStatus(film), film.ribbon?.color ?? film.ribbon?.status ?? null, film.shelfRating?.quarters ?? null])

/** The print on the leader: the status on its colored head, the countdown, and the first pictures of the film. */
export class LeaderPicture {
  readonly texture: CanvasTexture
  private readonly canvas = document.createElement('canvas')
  private readonly size: number
  private key = ''

  /** @param pixels the width of the film on the screen */
  constructor(pixels: number) {
    this.size = Math.floor(Math.min(MOST_PIXELS / PRINT_LENGTH, pixels * SHARP))
    this.canvas.width = PRINT_LENGTH * this.size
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

  /** @param poster the picture on the lid. The frames of the film show parts of it. */
  paint(film: BookView, poster: CanvasImageSource & { width: number; height: number }) {
    const context = this.canvas.getContext('2d')
    if (!context) return
    this.key = keyOf(film)
    context.save()
    context.scale(this.size, this.size)
    context.fillStyle = colors.acetate
    context.fillRect(0, 0, PRINT_LENGTH, 1)
    const head = paintHead(context, film)
    COUNTDOWN.forEach((number, index) => { paintNumber(context, head + index, number) })
    for (let frame = head + COUNTDOWN.length + BLACK_FRAMES; frame * FRAME < PRINT_LENGTH; frame++) paintPicture(context, frame, poster)
    context.restore()
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
  }
}

/** Paints the colored head with its words, and returns its number of frames. */
function paintHead(context: CanvasRenderingContext2D, film: BookView): number {
  const ground = ribbonColor(film, new Color()) ?? new Color(colors.undyed)
  const { r, g, b } = ground.clone().convertLinearToSRGB()
  const words = [filmStatus(film), film.shelfRating && ratingText(film.shelfRating)].filter(Boolean).join('  ·  ')
  const font = (size: number) => { context.font = `600 ${String(size)}px ${familyOf(tokens['font.spine.condensed'])}` }
  font(LETTERS)
  const wide = context.measureText(words).width
  const frames = Math.min(HEAD_FRAMES.most, Math.max(HEAD_FRAMES.least, Math.ceil((wide + 2 * MARGIN) / FRAME)))
  context.fillStyle = `#${ground.getHexString()}`
  context.fillRect(0, 0, frames * FRAME, 1)
  if (words) {
    context.fillStyle = 0.3 * r + 0.59 * g + 0.11 * b < DARK_GROUND ? colors.band.paleInk : colors.band.darkInk
    const share = Math.min(1, (frames * FRAME - 2 * MARGIN) / wide)
    font(LETTERS * share)
    context.fillText(words, MARGIN, 0.5 + LETTERS * share * 0.36)
  }
  return frames
}

/** The place of a picture between the holes, with its round corners. */
function framePlace(frame: number) {
  return { left: (frame + 0.5) * FRAME - PICTURE.along / 2, top: 0.5 - PICTURE.across / 2, width: PICTURE.along, height: PICTURE.across }
}

/** One frame of the countdown: clear film with two circles, a cross, and the number. */
function paintNumber(context: CanvasRenderingContext2D, frame: number, number: number) {
  const { left, top, width, height } = framePlace(frame)
  const [x, y] = [left + width / 2, top + height / 2]
  context.fillStyle = colors.band.paper
  context.beginPath()
  context.roundRect(left, top, width, height, 0.02)
  context.fill()
  context.strokeStyle = context.fillStyle = colors.band.darkInk
  context.lineWidth = 0.009
  context.beginPath()
  context.moveTo(left, y)
  context.lineTo(left + width, y)
  context.moveTo(x, top)
  context.lineTo(x, top + height)
  for (const radius of [0.205, 0.175]) {
    context.moveTo(x + radius, y)
    context.arc(x, y, radius, 0, Math.PI * 2)
  }
  context.stroke()
  context.font = `600 0.38px ${familyOf(tokens['font.spine.condensed'])}`
  context.textAlign = 'center'
  context.fillText(String(number), x, y + 0.137)
  context.textAlign = 'start'
}

/** One frame of the film. The camera goes slowly over the poster, so the next frame is a little different. */
function paintPicture(context: CanvasRenderingContext2D, frame: number, poster: CanvasImageSource & { width: number; height: number }) {
  const { left, top, width, height } = framePlace(frame)
  const cut = poster.height * 0.5
  const from = poster.height * (0.1 + 0.3 * (0.5 + 0.5 * Math.sin(frame * 0.35)))
  const across = Math.min(poster.width, (cut * width) / height)
  context.save()
  context.beginPath()
  context.roundRect(left, top, width, height, 0.02)
  context.clip()
  context.drawImage(poster, (poster.width - across) / 2, from, across, cut, left, top, width, height)
  context.globalAlpha = DENSITY
  context.fillStyle = colors.acetate
  context.fillRect(left, top, width, height)
  context.restore()
}
