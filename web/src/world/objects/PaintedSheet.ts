import { CanvasTexture, SRGBColorSpace } from 'three'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import { directionOf } from '../books/textFit.ts'
import { widthOfLabel, writeLabel } from '../letters.ts'
import type { Region } from '../PictureParts.ts'
import type { PictureRect } from './PartsMesh.ts'

/** The space between two parts of the picture, so the small versions of the picture mix no other color into them. All sizes are millimeters. */
export const GAP = 2
/** The picture has so many pixels for one pixel of the window, so the letters stay sharp near the eye. */
export const SHARPNESS = 2
/** By night, a paper of the room gets half of the light of a page, as the card of the bell. The shader reads this part from the opacity, see `isPaperOpaque`. */
export const CARD_ALPHA = 0.915

/** A part of the picture. `y` counts down from its upper edge. */
export interface Place {
  x: number
  y: number
  width: number
  height: number
}

/** One picture for the papers and the wood of a few things, so they are one drawing. All sizes are millimeters. */
export class PaintedSheet {
  readonly texture: CanvasTexture
  protected readonly context: CanvasRenderingContext2D | null
  private readonly size: { width: number; height: number }
  private readonly density: number
  private readonly changes = new Map<string, Region>()

  /** @param density pixels for one millimeter */
  constructor(density: number, width: number, height: number) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(width * density)
    canvas.height = Math.ceil(height * density)
    this.density = density
    this.size = { width: canvas.width / density, height: canvas.height / density }
    this.context = canvas.getContext('2d')
    this.context?.scale(density, density)
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 8
  }

  rectOf({ x, y, width, height }: Place): PictureRect {
    return [x / this.size.width, 1 - (y + height) / this.size.height, width / this.size.width, height / this.size.height]
  }

  /** @param draw gets the left upper corner of the paper as its origin. @param alpha how much light of a page the part gets, see `isPaperOpaque` */
  paint(place: Place, ground: string, draw: (context: CanvasRenderingContext2D) => void, alpha = 1) {
    const { context } = this
    if (!context) return
    const { x, y, width, height } = place
    const around = [x - GAP / 2, y - GAP / 2, width + GAP, height + GAP] as const
    context.save()
    context.beginPath()
    context.rect(...around)
    context.clip()
    context.clearRect(...around)
    context.fillStyle = ground
    context.fillRect(...around)
    context.save()
    context.translate(x, y)
    draw(context)
    context.restore()
    if (alpha < 1) {
      context.globalCompositeOperation = 'destination-out'
      context.globalAlpha = 1 - alpha
      context.fillRect(...around)
    }
    context.restore()
    this.change(place)
  }

  /** Another picture is on this place now. The graphics card doesn't have it yet, see `takeChanges`. */
  protected change({ x, y, width, height }: Place) {
    const { density, texture } = this
    const canvas = texture.image
    const start = (from: number) => Math.max(0, Math.floor((from - GAP / 2) * density))
    const [left, top] = [start(x), start(y)]
    const right = Math.min(canvas.width, Math.ceil((x + width + GAP / 2) * density))
    const bottom = Math.min(canvas.height, Math.ceil((y + height + GAP / 2) * density))
    this.changes.set(`${String(left)} ${String(top)}`, { left, top, width: right - left, height: bottom - top })
  }

  /** @returns the places that changed since the last call. The caller sends them to the graphics card, see `PictureParts.change` */
  takeChanges(): Region[] {
    const changes = [...this.changes.values()]
    this.changes.clear()
    return changes
  }

  /** One line of typed words. A long one gets smaller letters. */
  line(context: CanvasRenderingContext2D, text: string, size: number, { x, y, width }: { x: number; y: number; width: number }, ink: string = tokens['color.ink.print']) {
    const family = tokens['font.typewriter']
    const letters = { family: `"${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`, weight: 400 }
    context.direction = directionOf(text)
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillStyle = ink
    writeLabel(context, letters, size * Math.min(1, width / Math.max(1, widthOfLabel(letters, size, text))), text, x, y, width)
  }

  dispose() {
    this.texture.dispose()
  }
}
