import { CanvasTexture, SRGBColorSpace, type Texture } from 'three'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import { breakLines, directionOf } from '../books/textFit.ts'

export interface PaperText {
  text: string
  /** The size of the paper in millimeters. */
  width: number
  height: number
  size: number
  font: 'font.label' | 'font.typewriter' | 'font.handwriting' | 'font.print'
  color?: 'color.ink.print' | 'color.ink.stamp' | 'color.ink.pen' | 'color.ink.pencil'
  /** The largest number of lines. */
  lines: number
}

const GAP = 3
const MAX_SIDE = 4096

/** The texts of paper objects in one picture: the shelf labels, the tags of the duster, and the signs. */
export class TextSheet {
  readonly texture: Texture
  private readonly rects: (readonly [number, number, number, number])[] = []

  /** @param density pixels for one millimeter */
  constructor(texts: readonly PaperText[], density: number) {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    // The papers stand in columns, because most of them have the same size.
    const width = Math.max(1, ...texts.map((text) => Math.ceil(text.width * density) + GAP))
    const height = Math.max(1, ...texts.map((text) => Math.ceil(text.height * density) + GAP))
    const columns = Math.max(1, Math.min(texts.length, Math.floor(MAX_SIDE / width)))
    const rows = Math.max(1, Math.ceil(texts.length / columns))
    canvas.width = columns * width
    canvas.height = Math.min(MAX_SIDE, rows * height)
    texts.forEach((text, index) => {
      const x = (index % columns) * width + GAP / 2
      const y = Math.floor(index / columns) * height + GAP / 2
      if (context) {
        context.save()
        context.translate(x, y)
        context.scale(density, density)
        paintPaper(context, text)
        context.restore()
      }
      this.rects.push([x / canvas.width, 1 - (y + text.height * density) / canvas.height, (text.width * density) / canvas.width, (text.height * density) / canvas.height])
    })
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 4
  }

  /** The left lower corner and the size of a paper in the picture, from 0 to 1. */
  rectOf(index: number) {
    return this.rects[index] ?? ([0, 0, 1, 1] as const)
  }
}

const LINE = 1.16

function paintPaper(context: CanvasRenderingContext2D, { text, width, height, size, font, color = 'color.ink.print', lines }: PaperText) {
  // The material has the color of the paper, so the picture is white behind the ink.
  context.fillStyle = tokens['color.leather.light']
  context.fillRect(-GAP, -GAP, width + 2 * GAP, height + 2 * GAP)
  const family = tokens[font]
  const fallback = isFontFamily(family) ? fontFamilies[family] : 'serif'
  context.fillStyle = tokens[color]
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.direction = directionOf(text)
  const measure = (part: string) => context.measureText(part).width
  const room = width - size * 0.8
  // A long text gets smaller letters first. Then it gets an ellipsis.
  let used = size
  let shown: string[] = []
  for (; used > size * 0.66; used *= 0.94) {
    context.font = `600 ${String(used)}px "${family}", ${fallback}`
    shown = breakLines(text, room, lines, measure)
    if (!shown.some((line) => line.endsWith('…')) && shown.length * used * LINE <= height) break
  }
  shown.forEach((line, index) => {
    context.fillText(line, width / 2, height / 2 + (index - (shown.length - 1) / 2) * used * LINE + used * 0.05)
  })
}
