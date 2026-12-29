import type { BookView } from 'art-library-client'
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three'
import { textsOf } from '../books/textFit.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import { POSTER } from './canForm.ts'

/** A rectangle of a picture. All numbers are shares of the picture, and `top` counts from its upper edge. */
export interface PicturePart {
  left: number
  top: number
  width: number
  height: number
}

/** The largest part of a picture that has this shape, in the middle of it. Both numbers are a width divided by a height. */
export function middlePart(picture: number, shape: number): PicturePart {
  const [width, height] = [Math.min(1, shape / picture), Math.min(1, picture / shape)]
  return { left: (1 - width) / 2, top: (1 - height) / 2, width, height }
}

/** The place of a part in the texture, for `Single.setPicture`. The first line of the canvas is the upper end of the texture. */
export const rectOfPart = ({ left, top, width, height }: PicturePart): readonly [number, number, number, number] => [left, 1 - top, width, -height]

/** Draws the printed label of an item without a picture. */
type DrawLabel = (context: CanvasRenderingContext2D, item: BookView, width: number, height: number) => void

/**
 * The part of the picture for the front of a case. The shader of the case cuts a picture of 2:3 to the shape of its paper and takes more of the upper part
 * (`caseColor`). So this part is so much larger than the chosen one that the cut leaves exactly the chosen one.
 *
 * @param shape the width of the paper divided by its height
 */
export function beforeCut({ left, top, width, height }: PicturePart, shape: number): PicturePart {
  const [across, down] = [Math.min(1, shape * 1.5), Math.min(1, 1 / (shape * 1.5))]
  const [wide, high] = [width / across, height / down]
  return { left: left + (width - wide) / 2, top: top - (1 - down) * 0.3 * high, width: wide, height: high }
}

/** The place in the texture for the front of a case. */
export const rectOnFront = (part: PicturePart, shape: number) => rectOfPart(beforeCut(part, shape))

const LABEL = POSTER.width / POSTER.height
/** The most pixels of the texture. One frame can send 4.2 MB of pictures to the graphics card, and a pixel has four bytes. */
const MOST_PIXELS = 1_000_000

/**
 * The size of the texture: the shown part has as many pixels as its place needs, and the image isn't larger than it is.
 *
 * @param glassHeight the pixels of the whole picture on the light table, or 0 without the table
 */
export function posterSize(image: { width: number; height: number }, part: PicturePart, labelHeight: number, glassHeight = 0): { width: number; height: number } {
  const ratio = image.width / image.height
  const height = Math.min(image.height, Math.max(labelHeight / part.height, glassHeight), Math.sqrt(MOST_PIXELS / ratio))
  return { width: Math.max(1, Math.round(height * ratio)), height: Math.max(1, Math.round(height)) }
}

/**
 * The picture of the film or of the series in front of the reader. The texture has the whole picture, and the lid, the rims of the cans, the front of the
 * case, and the glass of the light table show their parts of it. So the window of the table moves without a new texture. Without an image, it has the
 * printed label.
 */
export class PosterPicture {
  readonly texture: Texture
  readonly canvas = document.createElement('canvas')
  /** The image, or `null` while it is only a label. */
  image: HTMLImageElement | null = null
  private readonly item: BookView
  private readonly labelHeight: number
  private readonly drawLabel: DrawLabel
  private chosen: PicturePart | null = null
  private glassHeight = 0

  /** @param pixels for one millimeter of the label @param part the part on the lid, or `null` for the middle */
  constructor(item: BookView, pixels: number, image: HTMLImageElement | null, drawLabel: DrawLabel, part: PicturePart | null = null) {
    this.drawLabel = drawLabel
    this.chosen = part
    this.item = item
    this.labelHeight = POSTER.height * pixels
    this.texture = new CanvasTexture(this.canvas)
    this.texture.premultiplyAlpha = true
    this.texture.minFilter = LinearMipmapLinearFilter
    this.texture.magFilter = LinearFilter
    this.texture.anisotropy = 8
    if (image) this.paint(image)
    else this.paintLabel()
  }

  /** The width of the picture divided by its height. */
  get ratio(): number {
    return this.image ? this.image.naturalWidth / this.image.naturalHeight : LABEL
  }

  /** The part on the lid. */
  get part(): PicturePart {
    return (this.image && this.chosen) ?? middlePart(this.ratio, LABEL)
  }

  /** @param part the part on the lid, or `null` for the middle. It changes no pixel. */
  choose(part: PicturePart | null) {
    this.chosen = part
  }

  /** The light table shows the whole picture much larger than the lid does. It keeps these pixels until the item is back. */
  sharpen(glassHeight: number) {
    if (glassHeight <= this.glassHeight) return
    this.glassHeight = glassHeight
    if (this.image) this.paint(this.image)
  }

  /** An item without a picture has its label again. */
  removeImage() {
    this.image = null
    this.paintLabel()
  }

  /** Draws the image in place of the label. */
  paint(image: HTMLImageElement) {
    this.image = image
    const { width, height } = posterSize({ width: image.naturalWidth, height: image.naturalHeight }, this.part, this.labelHeight, this.glassHeight)
    this.setSize(width, height)
    const context = this.canvas.getContext('2d')
    if (!context) return
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, width, height)
  }

  private paintLabel() {
    this.setSize(Math.round(this.labelHeight * LABEL), Math.round(this.labelHeight))
    const context = this.canvas.getContext('2d')
    if (context) this.drawLabel(context, this.item, this.canvas.width, this.canvas.height)
  }

  /** Another size empties the canvas, and the graphics card needs a new texture for it. */
  private setSize(width: number, height: number) {
    if (this.texture.version > 0 && (width !== this.canvas.width || height !== this.canvas.height)) this.texture.dispose()
    this.canvas.width = width
    this.canvas.height = height
    this.texture.needsUpdate = true
  }

  /** @returns `false` when it shows an image, or when no word of the label has one of these letters */
  lettersChanged(hasNew: HasNewLetter): boolean {
    if (this.image || !hasNew(...textsOf(this.item))) return false
    this.paintLabel()
    return true
  }

  dispose() {
    this.texture.dispose()
  }
}
