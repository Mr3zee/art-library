import { CanvasTexture, SRGBColorSpace, type Texture } from 'three'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import { breakLines, directionOf } from '../books/textFit.ts'
import { inkMiddle } from '../inkMiddle.ts'
import { inkOfText, widthOfLabel, writeLabel, type Letters } from '../letters.ts'
import { drawFibers } from './fibers.ts'
import type { Region } from '../PictureParts.ts'
import { placeInRows } from './placeInRows.ts'

export interface PaperText {
  text: string
  /** The size of the paper in millimeters. */
  width: number
  height: number
  size: number
  font: 'font.label' | 'font.typewriter' | 'font.handwriting' | 'font.print'
  /** The typewriter has one weight. With 600, the browser paints its letters two times, and they lose their worn edges. Without a value, it is 600. */
  weight?: 400 | 600
  color?: 'color.ink.print' | 'color.ink.stamp' | 'color.ink.pen' | 'color.ink.pencil' | 'color.night-ink.print' | 'color.night-ink.pen'
  /** The colors of an embossed tape. Without them, the text is a print on paper. */
  tape?: { ground: string; ink: string } | null
  /** The largest number of lines. */
  lines: number
  /** The ink of a text with one line is in the middle of the paper. Without it, the line is, and the letters of some fonts stand high in their line. */
  isInkCentered?: boolean
  /** The free upper edge of the paper. */
  head?: number
  /** The free lower part of the paper. */
  foot?: number
  /** A colored line along the edge of the paper. */
  edge?: 'color.ink.stamp' | undefined
  /** The two upper corners of the paper are cut off by this length, as on a luggage tag. */
  cut?: number
  /** No words: the strands of a twine, then its color, and then a paper without words, see `patchOf`. */
  patches?: { twine: string; paper: string }
  /** The paper is near enough to show its fibers. So many millimeters at its upper edge have none, because a fold takes the color of this edge. */
  fibersBelow?: number
  /** Small words in pencil below the text, on lines of their own. */
  below?: { text: string; size: number; lines: number }
}

const GAP = 3
/** The parts of a paper with `patches`, from its left end to its right end: where each one starts, and its width. */
const PATCHES = { strands: [0, 0.7], color: [0.7, 0.15], paper: [0.85, 0.15] } as const
/** The strands side by side in the picture of a twine, see `buildTwine`. */
const STRANDS = 24
const MAX_SIDE = 4096

/** The texts of paper objects in one picture: the shelf labels, the tags of the duster, and the signs. */
export class TextSheet {
  readonly texture: Texture
  readonly canvas: HTMLCanvasElement
  private readonly rects: (readonly [number, number, number, number])[] = []
  private readonly places: readonly Region[]
  private readonly density: number
  private readonly papers: PaperText[]

  /**
   * @param density pixels for one millimeter
   * @param hasGround also the places beside the papers have the color of paper, for a thing whose blank sides show the corner of the picture. After
   *   papers of different heights, no paper is there. Without it, these places are clear: a paper with `isInkCentered` shows a row of them at its edge.
   */
  constructor(texts: readonly PaperText[], density: number, { hasGround = false } = {}) {
    const canvas = this.canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    const { places, width: across, height: down } = placeInRows(texts.map(({ width, height }) => ({ width: Math.ceil(width * density) + GAP, height: Math.ceil(height * density) + GAP })), MAX_SIDE)
    this.places = places
    this.density = density
    this.papers = [...texts]
    canvas.width = Math.max(1, across)
    canvas.height = Math.min(MAX_SIDE, Math.max(1, down))
    if (context && hasGround) {
      context.fillStyle = tokens['color.leather.light']
      context.fillRect(0, 0, canvas.width, canvas.height)
    }
    texts.forEach((text, index) => {
      const { left, top, width, height } = places[index] ?? { left: 0, top: 0, width: 0, height: 0 }
      const [x, y] = [left + GAP / 2, top + GAP / 2]
      if (context) paintAt(context, { left, top, width, height }, density, text)
      const aside = context && text.isInkCentered ? inkAside(context, { x, y, width: text.width * density, height: text.height * density }) : { x: 0, y: 0 }
      this.rects.push([(x + aside.x) / canvas.width, 1 - (y + aside.y + text.height * density) / canvas.height, (text.width * density) / canvas.width, (text.height * density) / canvas.height])
    })
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 4
  }

  /**
   * Paints another text on one paper of the same size. The graphics card doesn't have it yet, see `PictureParts.change`.
   *
   * @returns the place that changed
   */
  write(index: number, text: PaperText): Region | null {
    const [place, context] = [this.places[index], this.canvas.getContext('2d')]
    if (!place || !context) return null
    this.papers[index] = text
    paintAt(context, place, this.density, text)
    return place
  }

  /** All words on it. */
  get texts(): readonly string[] {
    return this.papers.flatMap(({ text, below }) => [text, below?.text ?? ''])
  }

  /** How many papers it has. */
  get count(): number {
    return this.rects.length
  }

  /** The left lower corner and the size of a paper in the picture, from 0 to 1. */
  rectOf(index: number) {
    return this.rects[index] ?? ([0, 0, 1, 1] as const)
  }
}

function paintAt(context: CanvasRenderingContext2D, { left, top, width, height }: Region, density: number, text: PaperText) {
  context.save()
  context.translate(left + GAP / 2, top + GAP / 2)
  // A paper paints a little over its edge. Without the clip, it covers the end of the paper beside it.
  context.beginPath()
  context.rect(-GAP / 2, -GAP / 2, width, height)
  context.clip()
  context.scale(density, density)
  paintPaper(context, text)
  context.restore()
}

/** A part of a paper with `patches`. */
export function patchOf([left, low, width, height]: readonly [number, number, number, number], name: keyof typeof PATCHES) {
  const [from, wide] = PATCHES[name]
  return [left + from * width, low, wide * width, height] as const
}

/** Two strands go around each other, so each one goes on at the other edge, one twist further. */
function paintPatches(context: CanvasRenderingContext2D, width: number, height: number, { twine, paper }: NonNullable<PaperText['patches']>) {
  const end = PATCHES.strands[1] * width
  const step = end / STRANDS
  context.fillStyle = twine
  context.fillRect(-GAP, -GAP, width + 2 * GAP, height + 2 * GAP)
  context.save()
  context.beginPath()
  context.rect(-GAP, -GAP, end + GAP, height + 2 * GAP)
  context.clip()
  for (let index = -3; index <= STRANDS + 1; index++) {
    const line = (share: number, color: string, strength: number, wide: number) => {
      context.strokeStyle = color
      context.globalAlpha = strength
      context.lineWidth = wide * step
      context.beginPath()
      context.moveTo((index + share) * step, height)
      context.lineTo((index + share + 2) * step, 0)
      context.stroke()
    }
    line(0, tokens['color.ink.print'], 0.62, 0.3)
    line(0.42, tokens['color.paper.light'], 0.34, 0.34)
    // Some fibers are lighter.
    line(0.62, tokens['color.paper.light'], 0.3, 0.07)
    line(0.24, tokens['color.ink.print'], 0.26, 0.07)
  }
  context.restore()
  context.fillStyle = paper
  context.fillRect(PATCHES.paper[0] * width, -GAP, width, height + 2 * GAP)
}

/** An edge of a letter with less ink than this part of the darkest ink isn't seen. */
const FAINT = 0.1

/**
 * How far the middle of the ink is beside the middle of its paper, in pixels. Browsers print letters only on complete pixels, so the ink is up to
 * half a pixel too high or too low. A label is small in the picture and large in the room, and the reader sees that. So the paper shows a part of
 * the picture that is this far beside its place.
 */
function inkAside(context: CanvasRenderingContext2D, paper: { x: number; y: number; width: number; height: number }) {
  const [left, top, columns, rows] = [Math.floor(paper.x), Math.floor(paper.y), Math.ceil(paper.width), Math.ceil(paper.height)]
  const { data } = context.getImageData(left, top, columns, rows)
  const [inColumns, inRows] = [new Float64Array(columns), new Float64Array(rows)]
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const at = (row * columns + column) * 4
      // The first pixel has the color of the paper.
      const ink = Math.hypot(...[0, 1, 2].map((part) => (data[at + part] ?? 0) - (data[part] ?? 0)))
      inColumns[column] = Math.max(inColumns[column] ?? 0, ink)
      inRows[row] = Math.max(inRows[row] ?? 0, ink)
    }
  }
  const strongest = Math.max(...inRows)
  if (strongest === 0) return { x: 0, y: 0 }
  // The edge of a letter covers only a part of its last pixel, and that part says where the edge is.
  const middleOf = (inks: Float64Array) => {
    const shares = [...inks].map((ink) => ink / strongest)
    const [first, last] = [shares.findIndex((share) => share > FAINT), shares.findLastIndex((share) => share > FAINT)]
    return (first + 1 - (shares[first] ?? 0) + last + (shares[last] ?? 0)) / 2
  }
  // Farther aside, the paper shows the one beside it.
  const near = (pixels: number) => Math.max(-GAP / 2, Math.min(GAP / 2, pixels))
  return { x: near(left + middleOf(inColumns) - paper.x - paper.width / 2), y: near(top + middleOf(inRows) - paper.y - paper.height / 2) }
}

const LINE = 1.16
/** The least ground between a letter and the edge of a tape, in millimeters. */
const TAPE_EDGE = 1
/** The free space at the two sides of a paper, in parts of the size of the text. */
const SIDES = 0.8
/** The line along the edge of a paper, in millimeters: its width, and its distance to the edge. */
const EDGE = { width: 1.1, inset: 1.2 }
/** Letters with this part of their size look the same on the paper. */
const SMALLER = 0.85

const familyOf = (font: PaperText['font']) => {
  const family = tokens[font]
  return `"${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`
}
const lettersOf = (font: PaperText['font'], weight: PaperText['weight'] = 600): Letters => ({ family: familyOf(font), weight, isThickened: font === 'font.typewriter' && weight > 400 })
const measureWith = (letters: Letters, size: number) => (words: string) => widthOfLabel(letters, size, words)

/** The size of a paper that is as small as its text allows, but not wider than `width`. */
export function fitPaper({ text, width, size, font, weight, lines, head = 0, below }: Omit<PaperText, 'height'>): { width: number; height: number } {
  const letters = lettersOf(font, weight)
  let [widest, height] = [0, head + size * SIDES]
  for (const part of [{ text, size, lines }, ...(below ? [below] : [])]) {
    const measure = measureWith(letters, part.size)
    const shown = breakLines(part.text, width - size * SIDES * 2, part.lines, measure)
    widest = Math.max(widest, ...shown.map(measure))
    height += shown.length * part.size * LINE
  }
  return { width: Math.min(width, widest + size * SIDES * 2 + 0.5), height }
}

/**
 * The width of a paper with one line and a fixed height. The paper grows when its letters would get much smaller.
 *
 * @param least the width for a short text. @param most the widest paper
 */
export function widthFor({ text, size, font, weight }: Pick<PaperText, 'text' | 'size' | 'font' | 'weight'>, least: number, most: number): number {
  return Math.min(most, Math.max(least, widthOfLabel(lettersOf(font, weight), size, text) * SMALLER + size * SIDES + 0.5))
}

/** A tape is hardly higher than its letters, so the line moves until no letter passes an edge. */
function onTape(line: string, letters: Letters, size: number, y: number, height: number): number {
  const { up, down } = inkOfText(letters, line, 'middle')
  const [above, below] = [up * size, down * size]
  const free = Math.max(0, (height - above - below) / 2)
  const least = Math.min(TAPE_EDGE, free)
  return Math.max(above + least, Math.min(height - below - least, y))
}

function paintPaper(context: CanvasRenderingContext2D, { text, width, height, size, font, weight, color = 'color.ink.print', tape, lines, head = 0, foot = 0, edge, cut = 0, fibersBelow, below, patches, isInkCentered = false }: PaperText) {
  if (patches) {
    paintPatches(context, width, height, patches)
    return
  }
  // The material has the color of the paper, so the picture is white behind the ink.
  context.fillStyle = tape?.ground ?? tokens['color.leather.light']
  context.fillRect(-GAP, -GAP, width + 2 * GAP, height + 2 * GAP)
  if (fibersBelow !== undefined && !tape) drawFibers(context, width, height, fibersBelow)
  if (edge) {
    const inset = EDGE.inset + EDGE.width / 2
    context.strokeStyle = tokens[edge]
    context.lineWidth = EDGE.width
    // The line keeps its distance to a cut corner.
    const corner = cut > 0 ? cut + inset * (Math.SQRT2 - 1) : inset
    context.beginPath()
    context.moveTo(corner, inset)
    context.lineTo(width - corner, inset)
    context.lineTo(width - inset, corner)
    context.lineTo(width - inset, height - inset)
    context.lineTo(inset, height - inset)
    context.lineTo(inset, corner)
    context.closePath()
    context.stroke()
  }
  context.fillStyle = tape?.ink ?? tokens[color]
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.direction = directionOf(text)
  const letters = lettersOf(font, weight)
  const room = width - size * (below ? 2 * SIDES : SIDES)
  const small: string[] = []
  if (below) {
    small.push(...breakLines(below.text, room, below.lines, measureWith(letters, below.size)))
  }
  // The lines stay off the colored line of the edge.
  const rim = edge ? EDGE.inset + EDGE.width : 0
  const free = height - head - foot - 2 * rim - small.length * (below?.size ?? 0) * LINE - (head > 0 ? size * SIDES : 0)
  // A long text gets smaller letters first. Then it gets an ellipsis.
  let used = size
  let shown: string[] = []
  for (; used > size * 0.66; used *= 0.94) {
    shown = breakLines(text, room, lines, measureWith(letters, used))
    if (!shown.some((line) => line.endsWith('…')) && shown.length * used * LINE <= free + 0.01) break
  }
  const [only = ''] = shown
  if (isInkCentered && shown.length === 1) {
    const ink = inkMiddle(only, String(weight ?? 600), familyOf(font))
    context.textBaseline = 'alphabetic'
    writeLabel(context, letters, used, only, width / 2 - ink.x * used, height / 2 - ink.y * used, width)
  } else shown.forEach((line, index) => {
    const middle = head + rim + free / 2 + (index - (shown.length - 1) / 2) * used * LINE + used * 0.05
    writeLabel(context, letters, used, line, width / 2, tape && lines === 1 ? onTape(line, letters, used, middle, height) : middle, width)
  })
  if (!below) return
  context.fillStyle = tokens['color.night-ink.pencil']
  small.forEach((line, index) => {
    writeLabel(context, letters, below.size, line, width / 2, head + free + (index + 0.55) * below.size * LINE, width)
  })
}
