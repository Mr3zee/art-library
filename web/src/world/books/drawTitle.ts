import type { BookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import { fontFamilies } from '../../design/fonts.ts'
import { colorsOfBook } from './paintSpine.ts'
import { layOutSpine } from './spineLayout.ts'
import { EMOJI, stampText } from './stampEmoji.ts'
import { surnames } from './text.ts'
import { breakLines, directionOf, remember, shorten } from './textFit.ts'

/** Draws the front of a book without a picture: a frame with the title and the author. The cloth isn't a part of it. */
export function drawTitle(context: CanvasRenderingContext2D, book: BookView, pixelWidth: number, pixelHeight: number) {
  const { widthMm: width, heightMm: height } = book
  const { font, isUppercase } = layOutSpine(book, tokens)
  const { ink } = colorsOfBook(book)
  context.scale(pixelWidth / width, pixelHeight / height)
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
    return remember((value) => context.measureText(value).width)
  }
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const title = isUppercase ? book.title.toUpperCase() : book.title
  const size = tokens['size.cover-title']
  /** The font of the line is set. */
  const print = (text: string, y: number, size: number) => {
    context.save()
    context.translate(middle, y)
    if (EMOJI.test(text)) stampText(context, text, size, context.measureText(text).width)
    else context.fillText(text, 0, 0)
    context.restore()
  }
  const lines = breakLines(title, room, 5, setFont(title, size))
  lines.forEach((line, index) => {
    print(line, height * 0.3 + (index - (lines.length - 1) / 2) * size * 1.2, size)
  })
  const author = surnames(book.authors)
  print(shorten(author, room, setFont(author, tokens['size.cover-author'])), height * 0.8, tokens['size.cover-author'])
  context.setTransform(1, 0, 0, 1, 0, 0)
}
