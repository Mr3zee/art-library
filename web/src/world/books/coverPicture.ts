import type { BookView } from 'art-library-client'
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three'
import { drawCover } from './CoverShelf.ts'
import { drawTitle } from './drawTitle.ts'
import type { FrontFace } from './itemKind.ts'

/** The picture on the front of an item: its image, or a frame with the title and the author. */
export class CoverPicture {
  readonly texture: Texture
  readonly canvas = document.createElement('canvas')
  private readonly book: BookView
  private readonly drawTitle: FrontFace['drawTitle']
  private readonly drawOver: FrontFace['drawOver']
  /** The image that covers the title completely, or `null`. */
  image: HTMLImageElement | null = null

  /**
   * @param image the image, or `null` when it isn't there yet
   * @param face the size of the picture in millimeters, and its drawing without an image. Without it, the picture covers the front of the book.
   */
  constructor(book: BookView, pixelsPerMm: number, image: HTMLImageElement | null, face: Pick<FrontFace, 'width' | 'height' | 'drawTitle' | 'drawOver'> = { width: book.widthMm, height: book.heightMm, drawTitle }) {
    this.book = book
    this.drawTitle = face.drawTitle
    this.drawOver = face.drawOver
    this.canvas.width = Math.round(face.width * pixelsPerMm)
    this.canvas.height = Math.round(face.height * pixelsPerMm)
    this.texture = new CanvasTexture(this.canvas)
    this.texture.premultiplyAlpha = true
    this.texture.minFilter = LinearMipmapLinearFilter
    this.texture.magFilter = LinearFilter
    this.texture.anisotropy = 8
    if (image) this.paint(image)
    else this.paintTitle()
  }

  private paintTitle() {
    const context = this.canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.drawTitle(context, this.book, this.canvas.width, this.canvas.height)
    this.drawOver?.(context, this.canvas.width, this.canvas.height)
  }

  lettersChanged() {
    if (this.image) this.paint(this.image)
    else this.paintTitle()
    this.texture.needsUpdate = true
  }

  /** Draws the image in place of the title. */
  paint(image: HTMLImageElement) {
    const { canvas } = this
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, canvas.width, canvas.height)
    drawCover(context, image, canvas.width, canvas.height)
    this.drawOver?.(context, canvas.width, canvas.height)
    this.image = image
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
  }
}
