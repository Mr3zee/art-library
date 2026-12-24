import type { BookView } from 'art-library-client'
import { colorsOfBook as colorsOfCloth, paintSticker } from '../../src/world/books/paintSpine.ts'
import { breakLines, remember } from '../../src/world/books/textFit.ts'
import { OPTIONS } from './options.ts'
import { posterOf } from './posters.ts'

export * from '../../src/world/books/paintSpine.ts'

/** The bands have quiet, dark colors, so many of them beside each other stay calm. */
export function colorsOfBook(book: BookView) {
  const { cloth } = colorsOfCloth(book)
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => Number.parseInt(cloth.slice(at, at + 2), 16))
  if (book.variation % 7 < 2) return { cloth: '#eadcba', ink: '#2a1c12', panel: '#eadcba' }
  const share = Math.min(1, 78 / Math.max(1, 0.3 * r + 0.59 * g + 0.11 * b))
  const dark = `#${[r, g, b].map((each) => Math.round(each * share).toString(16).padStart(2, '0')).join('')}`
  return { cloth: dark, ink: '#f7edd8', panel: dark }
}

export const isGilded = () => false

interface Band { lines: string[]; size: number }
let bands = new WeakMap<BookView, Band>()
const POSTER_MM = 50
const TITLE = { from: -25, to: 41 }
/** All texts have one size of the font, and the canvas makes them smaller. A new size of a variable font costs Chromium up to 4 ms (round three). */
const FONT_PX = 100
const FONT = `700 ${String(FONT_PX)}px "Josefin Sans Variable", Futura, sans-serif`

function bandOf(context: CanvasRenderingContext2D, book: BookView): Band {
  const known = bands.get(book)
  if (known) return known
  context.save()
  context.font = FONT
  context.letterSpacing = '0px'
  const size = book.thicknessMm * (book.title.length > 15 ? 0.36 : 0.46)
  const measure = remember((text) => (context.measureText(text).width / FONT_PX) * size)
  const band = { size, lines: breakLines(book.title.toUpperCase(), TITLE.to - TITLE.from, book.title.length > 15 ? 2 : 1, measure) }
  context.restore()
  bands.set(book, band)
  return band
}

export function planSpine(context: CanvasRenderingContext2D, book: BookView): boolean {
  if (bands.has(book)) return false
  bandOf(context, book)
  return true
}

export function forgetLines() {
  bands = new WeakMap()
}

/** The band of a standing can. Its upper end is the upper end of the cell. One unit is one millimeter. */
export function paintSpine(context: CanvasRenderingContext2D, book: BookView) {
  const { thicknessMm: width, heightMm: height } = book
  const middle = height / 2
  const { cloth, ink } = colorsOfBook(book)
  context.beginPath()
  context.rect(0, 0, width, height)
  context.clip()
  context.fillStyle = cloth
  context.fillRect(0, 0, width, height)
  const poster = OPTIONS.posters ? posterOf(book) : null
  const top = middle - 80
  if (poster) {
    const share = 0.55
    const partHeight = poster.height * share
    const partWidth = Math.min(poster.width, (partHeight * width) / POSTER_MM)
    context.drawImage(poster, (poster.width - partWidth) / 2, poster.height * 0.12, partWidth, partHeight, 0, top, width, POSTER_MM)
    const fade = context.createLinearGradient(0, top + POSTER_MM * 0.7, 0, top + POSTER_MM)
    fade.addColorStop(0, `${cloth}00`)
    fade.addColorStop(1, cloth)
    context.fillStyle = fade
    context.fillRect(0, top + POSTER_MM * 0.7, width, POSTER_MM * 0.31)
  }
  const { lines, size } = bandOf(context, book)
  context.fillStyle = ink
  context.font = FONT
  context.letterSpacing = '0px'
  context.textBaseline = 'middle'
  context.textAlign = 'left'
  const scale = size / FONT_PX
  lines.forEach((line, index) => {
    context.save()
    context.translate(width / 2 - (index - (lines.length - 1) / 2) * size * 1.05, middle + TITLE.from)
    context.rotate(Math.PI / 2)
    context.scale(scale, scale)
    context.fillText(line, 0, 6)
    context.restore()
  })
  context.fillRect(width * 0.2, middle + 43.4, width * 0.6, 0.35)
  if (book.publishDate) {
    context.save()
    context.translate(width / 2, middle + 48.5)
    context.scale(0.052, 0.052)
    context.textAlign = 'center'
    context.fillText(book.publishDate.slice(0, 4), 0, 0)
    context.restore()
  }
  if (book.shelfRating) {
    context.save()
    context.translate(0, -18)
    paintSticker(context, book, book.shelfRating)
    context.restore()
  }
}
