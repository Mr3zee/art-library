import type { BookView } from 'art-library-client'
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three'
import { layOutSpine } from './spineLayout.ts'
import { surnames } from './text.ts'
import { tokens } from '../../design/design.ts'
import { fontFamilies } from '../../design/fonts.ts'
import { drawCover } from './CoverShelf.ts'
import { colorsOfBook } from './paintSpine.ts'
import { breakLines, directionOf, shorten } from './textFit.ts'

/** The picture on the front cover: the image of the edition, or a frame with the title and the author. */
export class CoverPicture {
  readonly texture: Texture
  private readonly canvas = document.createElement('canvas')
  private readonly book: BookView
  private isComplete = false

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
    const { book, canvas } = this
    const context = canvas.getContext('2d')
    if (!context) return
    const { widthMm: width, heightMm: height } = book
    const { font, isUppercase } = layOutSpine(book, tokens)
    const { ink } = colorsOfBook(book)
    context.scale(canvas.width / width, canvas.height / height)
    context.strokeStyle = ink
    context.fillStyle = ink
    for (const [inset, line] of [[8, 0.9], [10.4, 0.35]] as const) {
      context.lineWidth = line
      context.strokeRect(inset + 5, inset, width - 2 * inset - 5, height - 2 * inset)
    }
    const middle = (width + 5) / 2
    const room = width - 38
    const setFont = (text: string, size: number) => {
      context.font = `600 ${String(size)}px "${font}", ${fontFamilies[font]}`
      context.direction = directionOf(text)
      return (value: string) => context.measureText(value).width
    }
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const title = isUppercase ? book.title.toUpperCase() : book.title
    const size = tokens['size.cover-title']
    const lines = breakLines(title, room, 5, setFont(title, size))
    lines.forEach((line, index) => {
      context.fillText(line, middle, height * 0.3 + (index - (lines.length - 1) / 2) * size * 1.2)
    })
    const author = surnames(book.authors)
    context.fillText(shorten(author, room, setFont(author, tokens['size.cover-author'])), middle, height * 0.8)
    context.setTransform(1, 0, 0, 1, 0, 0)
  }

  /** The image can still come. */
  get isMissing(): boolean {
    return !this.isComplete && !!this.book.coverUrl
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
    this.isComplete = share >= 1
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
  }
}
