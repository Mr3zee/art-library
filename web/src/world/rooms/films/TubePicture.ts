import { CanvasTexture, SRGBColorSpace } from 'three'
import colors from '../../../design/films.colors.json' with { type: 'json' }
import { tokens } from '../../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../../design/fonts.ts'
import { directionOf } from '../../books/textFit.ts'
import { hash } from '../../../design/noise.ts'
import { LAMP_CORNER } from './friendsSetForms.ts'
import { GLASS } from './friendsSetPlan.ts'
import type { TubeFrame } from './tube.ts'

const { tube } = colors
/** Pixels for one millimeter. The picture of a tube is soft, and its words are large. */
const DENSITY = 5
/** The glass is bulged, and its frame covers its edge. The words keep away from it. */
const WORDS = { width: GLASS.width * 0.74, size: 9, fits: [{ lines: 3, least: 5.4 }, { lines: 5, least: 3.6 }] } as const
const LINE_HEIGHT = 1.15
/** The lines of the beam. */
const SCAN_MM = 0.9
const GRAIN = { size: 128, pictures: 4 } as const

/** The picture on the glass of the set. It paints only when the picture changes. */
export class TubePicture {
  readonly texture: CanvasTexture
  private readonly context: CanvasRenderingContext2D | null
  private snow: HTMLCanvasElement | null = null
  private shown = ''

  constructor() {
    const canvas = document.createElement('canvas')
    canvas.width = GLASS.width * DENSITY
    canvas.height = GLASS.height * DENSITY
    this.context = canvas.getContext('2d')
    this.context?.scale(DENSITY, DENSITY)
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.paint({ picture: 'none', light: 0, width: 0, height: 0, grain: 0 }, '')
  }

  /** @param words the name of the friend in the room, or the reason in the snow */
  paint({ picture, light, width, height, grain }: TubeFrame, words: string) {
    const { context } = this
    const now = JSON.stringify([picture, width, height, grain, words, light > 0])
    if (!context || now === this.shown) return
    this.shown = now
    context.fillStyle = tube.glass
    context.fillRect(0, 0, GLASS.width, GLASS.height)
    context.save()
    context.translate(GLASS.width / 2, GLASS.height / 2)
    context.scale(width, height)
    context.translate(-GLASS.width / 2, -GLASS.height / 2)
    if (picture === 'line') {
      context.fillStyle = tube.beam
      context.beginPath()
      // A beam that gets short has round ends, and in the end it is a dot.
      context.roundRect(0, 0, GLASS.width, GLASS.height, [{ x: Math.min(GLASS.width / 2, 1 / width), y: GLASS.height / 2 }])
      context.fill()
    } else if (picture === 'room') this.paintRoom(context, words)
    else if (picture === 'snow') this.paintSnow(context, grain, words)
    context.restore()
    context.fillStyle = light > 0 ? colors.cartridge.lampOn : colors.cartridge.lampOff
    context.fillRect(0, 0, LAMP_CORNER, LAMP_CORNER)
    this.texture.needsUpdate = true
  }

  /** A blue room with a bookcase, a door, and a lamp. It is the same one for each friend. */
  private paintRoom(context: CanvasRenderingContext2D, name: string) {
    const { width, height } = GLASS
    const block = (color: string, x: number, y: number, wide: number, high: number) => {
      context.fillStyle = color
      context.fillRect(x, y, wide, high)
    }
    block(tube.wall, 0, 0, width, height)
    block(tube.floor, 0, height * 0.66, width, height)
    const light = context.createRadialGradient(width * 0.79, height * 0.2, 1, width * 0.79, height * 0.2, height * 0.42)
    light.addColorStop(0, tube.lamp)
    light.addColorStop(1, tube.noLamp)
    context.fillStyle = light
    context.fillRect(0, 0, width, height)
    block(tube.wood, 12, 15, 46, 30)
    for (const row of [0, 1]) {
      block(tube.inside, 13.5, 16.5 + row * 14, 43, 12.5)
      let x = 14
      for (let book = 0; x < 53; book++) {
        const [wide, high] = [1.8 + hash(book, row, 3) * 2.2, 8.4 + hash(book, row, 7) * 3]
        const cases = Object.values(colors.cartridge.cases)
        block(cases[Math.floor(hash(book, row, 11) * cases.length)] ?? tube.wood, x, 29 + row * 14 - high, wide, high)
        x += wide + 0.3
      }
      // The tube takes a part of the colors.
      block(tube.haze, 13.5, 16.5 + row * 14, 43, 12.5)
    }
    block(tube.wood, 63, 17, 13, 28)
    block(tube.door, 64.4, 18.4, 10.2, 26.6)
    this.scan(context)
    this.write(context, name, height * 0.82, tube.words, height * 0.25)
  }

  private paintSnow(context: CanvasRenderingContext2D, grain: number, reason: string) {
    const { width, height } = GLASS
    const snow = this.snow ??= paintGrain()
    const turn = grain % GRAIN.pictures
    context.imageSmoothingEnabled = false
    context.save()
    // One picture of the grain gives four: it stands on each of its sides.
    if (turn % 2 === 1) context.transform(-1, 0, 0, 1, width, 0)
    if (turn > 1) context.transform(1, 0, 0, -1, 0, height)
    context.drawImage(snow, 0, 0, width, width)
    context.restore()
    this.scan(context)
    if (!reason) return
    const lines = this.fit(context, reason)
    const high = lines.words.length * lines.size * LINE_HEIGHT + 5
    context.fillStyle = tube.band
    context.fillRect(0, height / 2 - high / 2, width, high)
    this.write(context, reason, height / 2, tube.words)
  }

  private scan(context: CanvasRenderingContext2D) {
    context.fillStyle = tube.scan
    for (let y = 0; y < GLASS.height; y += 2 * SCAN_MM) context.fillRect(0, y, GLASS.width, SCAN_MM)
  }

  private setFont(context: CanvasRenderingContext2D, size: number) {
    const family = tokens['font.label']
    context.font = `600 ${String(size)}px "${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`
  }

  /** The largest size with which the words fit. A long text gets more lines before its letters get small. A word that is too long alone makes all of them smaller. */
  private fit(context: CanvasRenderingContext2D, text: string, most: number = GLASS.height): { size: number; words: string[] } {
    this.setFont(context, 100)
    const widthOf = (part: string) => context.measureText(part).width / 100
    let words = [text]
    for (const { lines, least } of WORDS.fits) {
      for (let size: number = WORDS.size; size >= least; size -= 0.2) {
        words = ['']
        for (const word of text.split(/\s+/)) {
          const longer = `${words.at(-1) ?? ''} ${word}`.trim()
          if (words.at(-1) === '' || widthOf(longer) * size <= WORDS.width) words[words.length - 1] = longer
          else words.push(word)
        }
        if (words.length <= lines && words.length * size * LINE_HEIGHT <= most && words.every((line) => widthOf(line) * size <= WORDS.width)) return { size, words }
      }
    }
    return { size: Math.min(WORDS.width / Math.max(...words.map(widthOf)), most / words.length / LINE_HEIGHT), words }
  }

  /** @param most the height that is free for the words */
  private write(context: CanvasRenderingContext2D, text: string, middle: number, color: string, most?: number) {
    const { size, words } = this.fit(context, text, most)
    this.setFont(context, size)
    context.fillStyle = color
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.direction = directionOf(text)
    for (const [line, part] of words.entries()) context.fillText(part, GLASS.width / 2, middle + (line - (words.length - 1) / 2) * size * LINE_HEIGHT)
  }

  dispose() {
    this.texture.dispose()
  }
}

/** Gray grain: the same one each time, so a test sees the same picture. */
function paintGrain(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = GRAIN.size
  const context = canvas.getContext('2d')
  const picture = context?.createImageData(GRAIN.size, GRAIN.size)
  if (!context || !picture) return canvas
  for (let at = 0; at < GRAIN.size ** 2; at++) {
    const tone = 30 + 190 * hash(at % GRAIN.size, Math.floor(at / GRAIN.size), 17) ** 1.6
    picture.data.set([tone * 0.94, tone, tone * 1.04, 255], at * 4)
  }
  context.putImageData(picture, 0, 0)
  return canvas
}
