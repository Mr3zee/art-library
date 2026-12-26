import type { BookView } from 'art-library-client'
import { CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import { ribbonColor } from '../books/bookStyle.ts'
import { ratingText } from '../books/text.ts'
import { FRAME, PICTURE, PRINT_LENGTH } from './film35.ts'
import { filmStatus } from './filmText.ts'

/** The numbers before the first picture. A real leader has no numbers 2 and 1: its last frames have only their thin border. */
const COUNTDOWN = [8, 7, 6, 5, 4, 3] as const
const EMPTY_FRAMES = 2
/** The colored head has at least this number of frames, and more for a long status. */
const HEAD_FRAMES = { least: 7, most: 13 }
/** Space before and after the words. */
const MARGIN = 0.36
/** A graphics card can take a picture that is this wide. */
const MOST_PIXELS = 4096
/** The picture has more pixels than the screen, so the numbers stay sharp in the bend. */
const SHARP = 1.5
/** The pictures of the film are darker than the poster, because no lamp is behind them. */
const DENSITY = 0.22
/** The letters of the status stay between the holes. */
const LETTERS = 0.46
/** The size of the letters of a number of the countdown. */
const NUMBER = 0.46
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
    context.fillStyle = colors.clearFilm
    context.fillRect(0, 0, PRINT_LENGTH, 1)
    const head = paintHead(context, film)
    paintMarks(context, head)
    COUNTDOWN.forEach((number, index) => { paintNumber(context, head + index, number) })
    for (let frame = 0; frame < EMPTY_FRAMES; frame++) paintBorder(context, head + COUNTDOWN.length + frame)
    for (let frame = head + COUNTDOWN.length + EMPTY_FRAMES; frame * FRAME < PRINT_LENGTH; frame++) paintPicture(context, frame, poster)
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

/**
 * Draws in one frame. The pictures of real film stand across it, and their upper side is to the free end. So the drawing has its own directions here: X goes
 * across the film, Y goes to the reel, and the origin is the middle of the frame. The frame is `PICTURE.across` wide and `PICTURE.along` high.
 */
function inFrame(context: CanvasRenderingContext2D, frame: number, draw: (width: number, height: number) => void) {
  const { along: height, across: width } = PICTURE
  context.save()
  context.translate((frame + 0.5) * FRAME, 0.5)
  context.rotate(-Math.PI / 2)
  context.beginPath()
  context.roundRect(-width / 2, -height / 2, width, height, 0.02)
  draw(width, height)
  context.restore()
}

/** The marks of the maker between the pictures and the holes: a short line for each frame. The edge of the film beside the holes stays clear. */
function paintMarks(context: CanvasRenderingContext2D, head: number) {
  context.fillStyle = colors.band.darkInk
  for (let frame = head; frame * FRAME < PRINT_LENGTH; frame++) context.fillRect((frame + 0.5) * FRAME - 0.05, 0.5 + PICTURE.across / 2 + 0.014, 0.1, 0.012)
}

function paintBorder(context: CanvasRenderingContext2D, frame: number) {
  inFrame(context, frame, () => {
    context.strokeStyle = colors.band.darkInk
    context.lineWidth = 0.011
    context.stroke()
  })
}

/** One frame of the countdown: pale film with two circles, a cross, and the number. */
function paintNumber(context: CanvasRenderingContext2D, frame: number, number: number) {
  inFrame(context, frame, (width, height) => {
    context.fillStyle = colors.band.paper
    context.fill()
    context.strokeStyle = context.fillStyle = colors.band.darkInk
    context.lineWidth = 0.009
    context.beginPath()
    context.moveTo(-width / 2, 0)
    context.lineTo(width / 2, 0)
    context.moveTo(0, -height / 2)
    context.lineTo(0, height / 2)
    for (const radius of [0.218, 0.196]) {
      context.moveTo(radius, 0)
      context.arc(0, 0, radius, 0, Math.PI * 2)
    }
    context.stroke()
    context.font = `600 ${String(NUMBER)}px ${familyOf(tokens['font.spine.condensed'])}`
    context.textAlign = 'center'
    context.fillText(String(number), 0, NUMBER * 0.36)
  })
}

/** One frame of the film. The camera goes slowly over the poster, so the next frame is a little different. */
function paintPicture(context: CanvasRenderingContext2D, frame: number, poster: CanvasImageSource & { width: number; height: number }) {
  inFrame(context, frame, (width, height) => {
    const cut = Math.min(poster.height, (poster.width * height) / width)
    const from = (poster.height - cut) * (0.25 + 0.3 * (0.5 + 0.5 * Math.sin(frame * 0.35)))
    context.clip()
    context.drawImage(poster, 0, from, poster.width, cut, -width / 2, -height / 2, width, height)
    context.globalAlpha = DENSITY
    context.fillStyle = colors.acetate
    context.fillRect(-width / 2, -height / 2, width, height)
  })
}
