import type { BookView } from 'art-library-client'
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three'
import { drawCover } from './CoverShelf.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import { drawTitle } from './drawTitle.ts'
import { textsOf } from './textFit.ts'

/** The picture on the front of the book in the hand: its image, or a frame with the title and the author. */
export class CoverPicture {
  readonly texture: Texture
  readonly canvas = document.createElement('canvas')
  private readonly book: BookView
  /** The image that covers the title completely, or `null`. */
  image: HTMLImageElement | null = null

  /** @param image the image, or `null` when it isn't there yet */
  constructor(book: BookView, pixelsPerMm: number, image: HTMLImageElement | null) {
    this.book = book
    this.canvas.width = Math.round(book.widthMm * pixelsPerMm)
    this.canvas.height = Math.round(book.heightMm * pixelsPerMm)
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
    drawTitle(context, this.book, this.canvas.width, this.canvas.height)
  }

  /** Only a drawn title has letters. */
  lettersChanged(hasNew: HasNewLetter) {
    if (this.image || !hasNew(...textsOf(this.book))) return
    this.paintTitle()
    this.texture.needsUpdate = true
  }

  /** Draws the image in place of the title. */
  paint(image: HTMLImageElement) {
    const { canvas } = this
    const context = canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, canvas.width, canvas.height)
    drawCover(context, image, canvas.width, canvas.height)
    this.image = image
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
  }
}
