import type { BookView, RatingView } from 'art-library-client'
import { colorsOfSpine, fade } from './spineColors.ts'
import { layOutSpine, type SpineLayout } from './spineLayout.ts'
import { tokens } from '../../design/design.ts'
import { fontFamilies } from '../../design/fonts.ts'
import { hash } from '../../design/noise.ts'
import { inkMiddle } from '../inkMiddle.ts'
import { quartersOf, ringFill, wholeOf } from '../ratingRing.ts'
import { BANDS } from './caseGeometry.ts'
import { breakLines, directionOf, remember, shorten } from './textFit.ts'
import { toCapitals } from '../../texts/Formats.ts'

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

/**
 * Most letters have this size, and the canvas scales them. Chromium builds a variable font again for each new size, also to measure one word:
 * up to 4 ms on a fast computer and 24 ms on a slow one, and the room has about 100 sizes for each typeface. The size is near to the sizes on the
 * spines, because macOS sets the letters of some fonts closer when they are large.
 */
const FONT_PX = 8
/** The widths of a scaled text can differ by this part: less than a pixel on the longest spine. */
const SAME_WIDTH = 0.0035
const SOME_SIZES = [3.3, 4.1, 4.5, 5.3, 6.7, 7.8, 9.1, 12.7]
/** The widths of an emoji go up to whole pixels at each size, so a scaled one would have another place. */
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u20E3]/u
let isScaling: boolean | null = null
/** The soft dark rim of an emoji. */
const RIM_MM = 0.7
/** The picture of a front has few pixels, and a thinner rim is not visible there. */
const LEAST_RIM_PX = 3

/**
 * By night, a yellow star has the tone of a yellow cloth. A thin dark rim keeps its form. The next texts have it too, until `restore`.
 *
 * @param unitsInMm how many units of the context are one millimeter
 */
export function rimEmoji(context: CanvasRenderingContext2D, text: string, unitsInMm = 1) {
  if (!EMOJI.test(text)) return
  const { a, b } = context.getTransform()
  context.shadowColor = fade(tokens['color.shadow'], 0.9)
  context.shadowBlur = Math.max(LEAST_RIM_PX, RIM_MM * unitsInMm * Math.hypot(a, b))
}

/** The size of the font for a text of this size. Firefox rounds the sizes, so its texts keep their own ones. There, a new size costs little. */
function fontSizeOf(context: CanvasRenderingContext2D, text: string, size: number): number {
  isScaling ??= SOME_SIZES.every((each) => {
    const widthAt = (px: number) => {
      context.font = `600 ${String(px)}px "${tokens['font.spine.old-style']}"`
      return context.measureText('Handgloves').width
    }
    return Math.abs(widthAt(each) / ((widthAt(FONT_PX) * each) / FONT_PX) - 1) < SAME_WIDTH
  })
  return isScaling && !EMOJI.test(text) ? FONT_PX : size
}

const LETTER_SPACING = 0.03
const LINE = 1.12

/** The lines of each spine. To find them is the most work of a spine, and a book that comes back into the view has the same ones. */
let known = new WeakMap<BookView, SpineLine[]>()

function linesOf(context: CanvasRenderingContext2D, book: BookView, layout: SpineLayout): SpineLine[] {
  let lines = known.get(book)
  if (!lines) known.set(book, (lines = placeLines(context, book, layout)))
  return lines
}

/** Finds the lines of a spine before it needs them. Returns `false` when it knows them already. */
export function planSpine(context: CanvasRenderingContext2D, book: BookView): boolean {
  if (known.has(book)) return false
  linesOf(context, book, layOutSpine(book, tokens))
  return true
}

/** A font arrived, so the letters have other widths. */
export function forgetLines() {
  known = new WeakMap()
  isScaling = null
}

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
  const lines = linesOf(context, book, layout)
  context.save()
  if (!layout.isHorizontal) {
    context.translate(book.thicknessMm / 2, 0)
    context.rotate(Math.PI / 2)
  }
  for (const { text, size, align, x, y } of lines) {
    const px = setFont(context, layout, text, size)
    context.textAlign = align
    context.save()
    context.translate(x, y)
    context.scale(size / px, size / px)
    rimEmoji(context, text, px / size)
    context.fillText(text, 0, 0)
    context.restore()
  }
  context.restore()
  const rating = book.shelfRating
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

/** One line of text on a spine. X and Y are its middle, in the direction in which the text runs. */
export interface SpineLine {
  text: string
  size: number
  align: 'left' | 'right' | 'center'
  x: number
  y: number
  width: number
}

/** Returns the size of the font. The canvas must scale the text from it to `size`. */
function setFont(context: CanvasRenderingContext2D, layout: SpineLayout, text: string, size: number): number {
  const px = fontSizeOf(context, text, size)
  context.font = `600 ${String(px)}px "${layout.font}", ${fontFamilies[layout.font]}`
  context.direction = directionOf(text)
  context.letterSpacing = layout.isUppercase ? `${String(px * LETTER_SPACING)}px` : '0px'
  return px
}

/** Returns a function for the width of a text with this size, for the parts of `text`. */
function measureWith(context: CanvasRenderingContext2D, layout: SpineLayout, text: string, size: number) {
  const px = setFont(context, layout, text, size)
  return remember((value) => (context.measureText(value).width * size) / px)
}

const cased = (layout: SpineLayout, text: string) => (layout.isUppercase ? toCapitals(text) : text)

/**
 * The title and the author of a spine. For a turned text, X goes from the head to the foot, and Y goes from the right
 * edge to the left one, from the middle of the spine.
 */
export function placeLines(context: CanvasRenderingContext2D, book: BookView, layout: SpineLayout): SpineLine[] {
  return layout.isHorizontal ? placeAcross(context, book, layout) : placeDown(context, book, layout)
}

const GAP = 7

/** One or two lines from the top to the bottom. The title and the author are at the two ends. */
function placeDown(context: CanvasRenderingContext2D, book: BookView, layout: SpineLayout): SpineLine[] {
  const { author } = layout
  const start = layout.top
  const end = book.heightMm - layout.bottom
  const lines: SpineLine[] = []
  let authorWidth = 0
  if (author) {
    const { size } = author
    const measure = measureWith(context, layout, author.text, size)
    const text = shorten(cased(layout, author.text), (end - start) * 0.42, measure)
    const width = measure(text)
    authorWidth = width + GAP
    lines.push({ text, size, align: book.authorFirst ? 'left' : 'right', x: book.authorFirst ? start : end, y: size * 0.04, width })
  }
  const { size } = layout.title
  const measure = measureWith(context, layout, book.title, size)
  const titles = breakLines(cased(layout, book.title), end - start - authorWidth, layout.title.lines, measure)
  titles.forEach((text, index) => {
    lines.push({
      text,
      size,
      // Without an author, a short title is in the middle. Otherwise it starts at its end of the spine.
      align: author ? (book.authorFirst ? 'right' : 'left') : 'center',
      x: author ? (book.authorFirst ? end : start) : (start + end) / 2,
      // The first line is at the right, because the text is turned.
      y: (index - (titles.length - 1) / 2) * size * LINE + size * 0.04,
      width: measure(text),
    })
  })
  return lines
}

/** A thick spine has the words of the title below each other. */
function placeAcross(context: CanvasRenderingContext2D, book: BookView, layout: SpineLayout): SpineLine[] {
  const { author } = layout
  const { size } = layout.title
  const room = book.thicknessMm * 0.84
  const x = book.thicknessMm / 2
  const top = layout.top + 5
  const bottom = book.heightMm - layout.bottom - 5
  const words = cased(layout, book.title).split(/\s+/)
  const first = book.authorFirst ? bottom - words.length * size * LINE : top
  const measure = measureWith(context, layout, book.title, size)
  const lines = words.map((word, index): SpineLine => {
    const text = shorten(word, room, measure)
    return { text, size, align: 'center', x, y: first + (index + 0.5) * size * LINE, width: measure(text) }
  })
  if (author) {
    const measureAuthor = measureWith(context, layout, author.text, author.size)
    const text = shorten(cased(layout, author.text), room, measureAuthor)
    lines.push({ text, size: author.size, align: 'center', x, y: book.authorFirst ? top + author.size / 2 : bottom - author.size / 2, width: measureAuthor(text) })
  }
  return lines
}

/** The size of the sticker with the rating, the height of its lower edge, and the largest size of its number. */
export interface Sticker {
  width: number
  height: number
  bottom: number
  text: number
  /** The radius of the corners of a paper sticker with a shadow. Without it, the label is a part of the print. */
  corner?: number
}

export function stickerOf({ thicknessMm }: Pick<BookView, 'thicknessMm'>): Sticker {
  const width = Math.min(13, thicknessMm - 0.9)
  return { width, height: Math.min(13, width * 1.3), bottom: 5.5, text: tokens['size.sticker-text'], corner: Math.min(1.1, width * 0.1) }
}

/** The paper label at the foot of the spine: the whole part of the rating, and a ring with the quarters (P-083). */
export function paintSticker(context: CanvasRenderingContext2D, book: BookView, rating: RatingView, sticker = stickerOf(book)) {
  const { width, height, bottom, corner } = sticker
  // On a thin spine, the strokes are thicker in parts of the sticker. Otherwise nobody sees them on a screen.
  const fill = Math.max(1, width * 0.12)
  const line = Math.max(0.22, width * 0.025)
  const radius = width / 2 - Math.max(0.2, width * 0.05) - fill / 2
  context.save()
  context.translate(book.thicknessMm / 2, book.heightMm - bottom - height / 2)
  context.rotate(((hash(book.variation, 5, 71) - 0.5) * 2.4 * Math.PI) / 180)
  context.fillStyle = tokens['color.paper.light']
  if (corner === undefined) context.fillRect(-width / 2, -height / 2, width, height)
  else paintLabel(context, width, height, corner)
  context.strokeStyle = tokens['color.ink.stamp']
  context.lineWidth = line
  context.beginPath()
  context.arc(0, 0, radius, 0, Math.PI * 2)
  context.stroke()
  context.lineWidth = fill
  context.stroke(new Path2D(ringFill(quartersOf(rating), radius)))
  context.fillStyle = tokens['color.ink.print']
  const text = String(wholeOf(rating))
  // The 10 has no quarters, so it has the complete space in the thin ring.
  const size = Math.min(sticker.text, text.length > 1 ? (2 * radius - line) * 0.76 : (2 * radius - fill) * 1.12)
  context.direction = 'ltr'
  // The title before it can have wide letters.
  context.letterSpacing = '0px'
  const ink = inkMiddle(text, '600', `"${tokens['font.typewriter']}"`)
  context.font = `600 ${String(size)}px "${tokens['font.typewriter']}"`
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  context.fillText(text, -ink.x * size, -ink.y * size)
  context.restore()
}

/** The paper of a sticker: round corners, a cut edge in the light, a soft shadow on the cloth, and one corner that is a little loose. */
function paintLabel(context: CanvasRenderingContext2D, width: number, height: number, corner: number) {
  const paper = new Path2D()
  paper.roundRect(-width / 2, -height / 2, width, height, corner)
  const loose = { x: -width / 2, y: height / 2 }
  // The light comes from the upper right, so the shadow is on the left and below. It is wider below the loose corner.
  for (const [grow, x, y, alpha] of [[0.5, -0.25, 0.3, 0.12], [0.25, -0.2, 0.25, 0.16], [0, -0.15, 0.2, 0.2]] as const) {
    context.fillStyle = fade(tokens['color.shadow'], alpha)
    context.beginPath()
    context.roundRect(-width / 2 - grow + x, -height / 2 - grow + y, width + 2 * grow, height + 2 * grow, corner + grow)
    context.fill()
    context.beginPath()
    context.ellipse(loose.x + corner * 1.6, loose.y - corner * 1.2, corner * 2.4 + grow, corner * 1.9 + grow, -0.7, 0, Math.PI * 2)
    context.fill()
  }
  context.fillStyle = tokens['color.paper.light']
  context.fill(paper)
  context.save()
  context.clip(paper)
  // The loose corner turns to the light, so the rest is a little darker, and its fold is a soft line.
  const reach = corner * 3.2
  const bend = context.createLinearGradient(loose.x, loose.y, loose.x + reach, loose.y - reach)
  for (const [at, alpha] of [[0, 0], [0.45, 0.02], [0.55, 0.13], [0.8, 0.04]] as const) bend.addColorStop(at, fade(tokens['color.shadow'], alpha))
  context.fillStyle = bend
  context.fillRect(-width / 2, -height / 2, width, height)
  // The cut edge: bright where the light comes from, and dark on the other side.
  context.lineWidth = 0.3
  context.strokeStyle = fade(tokens['color.shadow'], 0.3)
  context.stroke(paper)
  context.translate(-0.15, 0.15)
  context.strokeStyle = fade(tokens['color.paper.light'], 0.8)
  context.stroke(paper)
  context.restore()
}
