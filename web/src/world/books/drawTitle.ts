import type { BookView } from 'art-library-client'
import { tokens } from '../../design/design.ts'
import { fontFamilies } from '../../design/fonts.ts'
import { printStart } from './bookForm.ts'
import { boardsBehind } from './bookStyle.ts'
import { colorsOfBook, rimEmoji } from './paintSpine.ts'
import { layOutSpine } from './spineLayout.ts'
import { surnames } from './text.ts'
import { breakLines, directionOf, remember, shareForWords, shorten } from './textFit.ts'
import { toCapitals } from '../../texts/Formats.ts'

/** A long word makes the title smaller, down to this part of its size. */
const LEAST_TITLE = 0.6
/** A longer word breaks at a syllable, so the title needs less to be smaller. */
const BROKEN_TITLE = 0.75

/** Draws the front of a book without a picture: a frame with the title and the author. The cloth isn't a part of it. */
export function drawTitle(context: CanvasRenderingContext2D, book: BookView, pixelWidth: number, pixelHeight: number) {
  const { widthMm: width, heightMm: height } = book
  const { font, isUppercase } = layOutSpine(book, tokens)
  const { ink } = colorsOfBook(book)
  context.scale(pixelWidth / width, pixelHeight / height)
  context.strokeStyle = ink
  context.fillStyle = ink
  // The frame is in the middle of the board that the reader sees, beside the round spine and the ribbon.
  const aside = printStart(boardsBehind(book), tokens['size.ribbon']) - 8
  for (const [inset, line] of [[8, 0.9], [10.4, 0.35]] as const) {
    context.lineWidth = line
    context.strokeRect(inset + aside, inset, width - 2 * inset - aside, height - 2 * inset)
  }
  const middle = (width + aside) / 2
  const room = width - 33 - aside
  const setFont = (text: string, size: number) => {
    context.font = `600 ${String(size)}px "${font}", ${fontFamilies[font]}`
    context.direction = directionOf(text)
    return remember((value) => context.measureText(value).width)
  }
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const title = isUppercase ? toCapitals(book.title) : book.title
  const usual = tokens['size.cover-title']
  const share = shareForWords(title, room, 0, setFont(title, usual))
  const size = usual * (share < LEAST_TITLE ? BROKEN_TITLE : share)
  const lines = breakLines(title, room, 5, setFont(title, size), true, true)
  lines.forEach((line, index) => {
    context.save()
    rimEmoji(context, line)
    context.fillText(line, middle, height * 0.3 + (index - (lines.length - 1) / 2) * size * 1.2)
    context.restore()
  })
  const author = surnames(book.authors)
  context.fillText(shorten(author, room, setFont(author, tokens['size.cover-author'])), middle, height * 0.8)
  context.setTransform(1, 0, 0, 1, 0, 0)
}
