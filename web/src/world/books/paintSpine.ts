import type { BookView } from 'art-library-client'
import { colorsOfSpine } from '../../book/spineColors.ts'
import { layOutSpine, type SpineLayout } from '../../book/spineLayout.ts'
import { tokens } from '../../design/design.ts'
import { fontFamilies } from '../../design/fonts.ts'
import { hash } from '../../design/noise.ts'
import { BANDS } from './caseGeometry.ts'
import { breakLines, directionOf, shorten } from './textFit.ts'

/** The colors of a book. A book without data in the catalog is plain. */
export function colorsOfBook(book: BookView) {
  return colorsOfSpine(
    book.isPlaceholder
      ? { spineColor: tokens['color.placeholder.cloth'], textColor: tokens['color.placeholder.text'], binding: book.binding }
      : book,
    tokens,
  )
}

export function isGilded(book: BookView): boolean {
  return !book.isPlaceholder && colorsOfBook(book).ink === tokens['color.ink.gold']
}

export function clearSpine(context: CanvasRenderingContext2D) {
  context.clearRect(0, 0, context.canvas.width, context.canvas.height)
}

const LETTER_SPACING = 0.03
const LINE = 1.12

/**
 * Draws all that is printed or stamped on a spine: the ornament, the title, the author, and the rating. One unit is
 * one millimeter, and the origin is the left upper corner. The browser shapes the text, so each script is correct.
 */
export function paintSpine(context: CanvasRenderingContext2D, book: BookView) {
  const layout = layOutSpine(book, tokens)
  const { ink, panel } = colorsOfBook(book)
  context.beginPath()
  context.rect(0, 0, book.thicknessMm, book.heightMm)
  context.clip()
  paintOrnament(context, book, layout, ink, panel)
  context.fillStyle = ink
  context.textBaseline = 'middle'
  if (layout.isHorizontal) paintAcross(context, book, layout)
  else paintDown(context, book, layout)
  const rating = book.reads[0]?.rating
  if (rating) paintSticker(context, book, rating)
}

function paintOrnament(context: CanvasRenderingContext2D, book: BookView, layout: SpineLayout, ink: string, panel: string) {
  const { thicknessMm: width, heightMm: height, ornament } = book
  const line = (y: number, thickness: number) => {
    context.fillRect(0, y - thickness / 2, width, thickness)
  }
  context.fillStyle = ink
  if (ornament === 'RULES') for (const y of [8, height - 8]) line(y, 0.7)
  if (ornament === 'DOUBLE_RULES') {
    for (const [y, inner] of [[7.4, 9.6], [height - 7.4, height - 9.6]] as const) {
      line(y, 1.3)
      line(inner, 0.5)
    }
  }
  if (ornament === 'RAISED_BANDS') {
    for (const band of BANDS) for (const side of [-5, 5]) line(height * (1 - band) + side, 0.45)
    for (const y of [4, height - 4]) line(y, 0.8)
  }
  if (ornament === 'PANEL') {
    const top = layout.top - 4
    const bottom = height - layout.bottom + 4
    context.fillStyle = panel
    context.fillRect(0, top, width, bottom - top)
    context.fillStyle = ink
    for (const y of [top, bottom]) line(y, 0.6)
  }
}

function setFont(context: CanvasRenderingContext2D, layout: SpineLayout, text: string, size: number) {
  context.font = `600 ${String(size)}px "${layout.font}", ${fontFamilies[layout.font]}`
  context.direction = directionOf(text)
  context.letterSpacing = layout.isUppercase ? `${String(size * LETTER_SPACING)}px` : '0px'
  return (value: string) => context.measureText(value).width
}

const cased = (layout: SpineLayout, text: string) => (layout.isUppercase ? text.toUpperCase() : text)

/** One line of text from the top to the bottom. The title and the author are at the two ends. */
function paintDown(context: CanvasRenderingContext2D, book: BookView, layout: SpineLayout) {
  const { author } = layout
  const start = layout.top
  const end = book.heightMm - layout.bottom
  context.save()
  context.translate(book.thicknessMm / 2, 0)
  context.rotate(Math.PI / 2)
  let authorWidth = 0
  if (author) {
    const text = cased(layout, author.text)
    const measure = setFont(context, layout, text, author.size)
    const shown = shorten(text, (end - start) * 0.42, measure)
    authorWidth = measure(shown) + GAP
    context.textAlign = book.authorFirst ? 'left' : 'right'
    context.fillText(shown, book.authorFirst ? start : end, author.size * 0.04)
  }
  const title = cased(layout, book.title)
  const measure = setFont(context, layout, title, layout.title.size)
  const length = end - start - authorWidth
  const lines = breakLines(title, length, layout.title.lines, measure)
  // Without an author, a short title is in the middle. Otherwise it starts at its end of the spine.
  context.textAlign = author ? (book.authorFirst ? 'right' : 'left') : 'center'
  const x = author ? (book.authorFirst ? end : start) : (start + end) / 2
  const height = layout.title.size * LINE
  lines.forEach((line, index) => {
    // The first line is at the right, because the text is turned.
    context.fillText(line, x, (index - (lines.length - 1) / 2) * height + layout.title.size * 0.04)
  })
  context.restore()
}

const GAP = 7

/** A thick spine has the words of the title below each other. */
function paintAcross(context: CanvasRenderingContext2D, book: BookView, layout: SpineLayout) {
  const { author, title } = layout
  const width = book.thicknessMm * 0.84
  const middle = book.thicknessMm / 2
  context.textAlign = 'center'
  const paintAuthor = (y: number) => {
    if (!author) return
    const text = cased(layout, author.text)
    const measure = setFont(context, layout, text, author.size)
    context.fillText(shorten(text, width, measure), middle, y)
  }
  const text = cased(layout, book.title)
  const measure = setFont(context, layout, text, title.size)
  const height = title.size * LINE
  const words = text.split(/\s+/)
  const top = layout.top + 5
  const bottom = book.heightMm - layout.bottom - 5
  const block = words.length * height
  const first = book.authorFirst ? bottom - block : top
  words.forEach((word, index) => {
    context.fillText(shorten(word, width, measure), middle, first + (index + 0.5) * height)
  })
  if (author) paintAuthor(book.authorFirst ? top + author.size / 2 : bottom - author.size / 2)
}

/** The paper label with the rating at the foot of the spine. */
function paintSticker(context: CanvasRenderingContext2D, book: BookView, rating: number) {
  const width = Math.min(13, book.thicknessMm - 1.6)
  const height = Math.min(13, width * 1.3)
  context.save()
  context.translate(book.thicknessMm / 2, book.heightMm - 5.5 - height / 2)
  context.rotate(((hash(book.variation, 5, 71) - 0.5) * 2.4 * Math.PI) / 180)
  context.fillStyle = tokens['color.paper.light']
  context.fillRect(-width / 2, -height / 2, width, height)
  context.strokeStyle = tokens['color.ink.stamp']
  context.lineWidth = 0.35
  context.strokeRect(-width / 2 + 0.9, -height / 2 + 0.9, width - 1.8, height - 1.8)
  context.fillStyle = tokens['color.ink.print']
  const size = Math.min(tokens['size.sticker-text'], width * (rating > 9 ? 0.62 : 0.86))
  context.font = `600 ${String(size)}px "${tokens['font.typewriter']}"`
  context.direction = 'ltr'
  context.letterSpacing = '0px'
  context.textAlign = 'center'
  context.fillText(String(rating), 0, size * 0.08)
  context.restore()
}
