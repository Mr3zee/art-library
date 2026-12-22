import type { BookView } from 'art-library-client'
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three'
import { layOutSpine } from '../../book/spineLayout.ts'
import { surnames } from '../../book/text.ts'
import { tokens } from '../../design/design.ts'
import { fontFamilies } from '../../design/fonts.ts'
import { colorsOfBook } from './paintSpine.ts'
import { breakLines, directionOf, shorten } from './textFit.ts'

const MAX_IMAGES = 12
/** Open Library sends an image of one pixel for a missing cover. */
const MIN_IMAGE_PX = 20
const images = new Map<string, Promise<HTMLImageElement | null>>()

/** Loads the image of a cover. A book under the pointer is probably the next one to open, so the scene calls it early. */
export function loadCover(url: string): Promise<HTMLImageElement | null> {
  const known = images.get(url)
  if (known) return known
  const image = new Image()
  // Without the permission of the server, the image can't be a texture. The book then has its cloth cover.
  image.crossOrigin = 'anonymous'
  image.src = url
  const loading = image.decode().then(
    () => (image.naturalWidth > MIN_IMAGE_PX ? image : null),
    () => null,
  )
  images.set(url, loading)
  if (images.size > MAX_IMAGES) images.delete(images.keys().next().value ?? '')
  return loading
}

/** The picture on the front cover: the image of the edition, or a frame with the title and the author. */
export class CoverPicture {
  readonly texture: Texture
  private readonly canvas = document.createElement('canvas')
  private readonly book: BookView

  constructor(book: BookView, pixelsPerMm: number) {
    this.book = book
    this.canvas.width = Math.round(book.widthMm * pixelsPerMm)
    this.canvas.height = Math.round(book.heightMm * pixelsPerMm)
    this.texture = new CanvasTexture(this.canvas)
    this.texture.premultiplyAlpha = true
    this.texture.minFilter = LinearMipmapLinearFilter
    this.texture.magFilter = LinearFilter
    this.texture.anisotropy = 8
    this.paintTitle()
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

  paintImage(image: HTMLImageElement) {
    const { canvas } = this
    const context = canvas.getContext('2d')
    if (!context) return
    // The image fills the cover. Its longer side loses a little at both ends.
    const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight)
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
  }
}
