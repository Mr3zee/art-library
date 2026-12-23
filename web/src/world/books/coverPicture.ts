import type { BookView } from 'art-library-client'
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three'
import { drawCover } from './CoverShelf.ts'
import { drawTitle } from './drawTitle.ts'

/** The picture on the front cover: the image of the edition, or a frame with the title and the author. */
export class CoverPicture {
  readonly texture: Texture
  private readonly canvas = document.createElement('canvas')
  private readonly book: BookView
  /** The image that covers the title completely, or `null`. */
  image: HTMLImageElement | null = null

  /** @param image the image of the edition, or `null` when it isn't there yet */
  constructor(book: BookView, pixelsPerMm: number, image: HTMLImageElement | null) {
    this.book = book
    this.canvas.width = Math.round(book.widthMm * pixelsPerMm)
    this.canvas.height = Math.round(book.heightMm * pixelsPerMm)
    this.texture = new CanvasTexture(this.canvas)
    this.texture.premultiplyAlpha = true
    this.texture.minFilter = LinearMipmapLinearFilter
    this.texture.magFilter = LinearFilter
    this.texture.anisotropy = 8
    if (image) this.paint(image, 1)
    else this.paintTitle()
  }

  private paintTitle() {
    const context = this.canvas.getContext('2d')
    if (context) drawTitle(context, this.book, this.canvas.width, this.canvas.height)
  }

  /** Draws the image over the title. @param share from 0 for the title to 1 for the image */
  paint(image: HTMLImageElement, share: number) {
    const { canvas } = this
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, canvas.width, canvas.height)
    if (share < 1) this.paintTitle()
    context.globalAlpha = share
    drawCover(context, image, canvas.width, canvas.height)
    context.globalAlpha = 1
    if (share >= 1) this.image = image
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
  }
}
