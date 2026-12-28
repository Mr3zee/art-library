import { CanvasTexture, SRGBColorSpace, type Texture } from 'three'
import { tokens } from '../../design/design.ts'
import figures from '../../design/figures.colors.json' with { type: 'json' }
import films from '../../design/films.colors.json' with { type: 'json' }
import books from '../../design/books.colors.json' with { type: 'json' }
import ways from '../../design/ways.colors.json' with { type: 'json' }
import { hash } from '../../design/noise.ts'
import { TextSheet, type PaperText } from '../objects/TextSheet.ts'
import { NAME_MM, SIGN, TAG } from './figurePlan.ts'

/** A part of the picture: the left lower corner and the size, from 0 to 1. A part without a size is one color. */
export type Part = readonly [left: number, low: number, width: number, height: number]

/** The plain paints of the figures and of the sign on the desk. */
const PAINTS = {
  lampShade: figures.lampShade, inside: figures.inside, drawer: figures.drawer, reel: figures.reel, pages: books.pages, bookName: books.cover, filmName: films.hand, arrow: ways.arrow,
  sage: films.sage, graphite: films.graphite, black: films.black, steel: films.chrome, ivory: films.ivory, orange: films.hand, film: films.stock, glass: films.glass, enamel: ways.enamel,
} as const
export type Paint = keyof typeof PAINTS

/** The picture in pixels. The upper row has the paints. Then come the spines of the books, the rims of the cans, and the words. */
const PICTURE = { width: 512, height: 768 }
const SWATCH = 24
const SPINE = { width: 20, height: 128, count: 24, top: 28 }
const RIM = { width: 24, height: 92, count: 20, top: 160 }
/** The words have so many pixels for one millimeter. */
const DENSITY = 8
/** The printed parts with their sizes in millimeters: the names of the rooms, the slip "Not open yet", and the word on the sign. `top` is in pixels. */
const PRINTS = {
  books: { ...NAME_MM, top: 268, size: 9.6, ground: tokens['color.paper.light'], isInkCentered: true },
  films: { ...NAME_MM, top: 368, size: 9.6, ground: tokens['color.paper.light'], isInkCentered: true },
  closed: { width: TAG.width, height: TAG.height, top: 468, size: 7.4, ground: tokens['color.paper.base'] },
  sign: { width: SIGN.word.width, height: SIGN.word.height, top: 564, size: 13.4, ground: 'white', isInkCentered: true, tape: { ground: ways.enamel, ink: ways.ink } },
} as const satisfies Record<string, Pick<PaperText, 'width' | 'height' | 'size' | 'isInkCentered' | 'tape'> & { top: number; ground: string }>
export type Print = keyof typeof PRINTS
export const PRINT_NAMES = Object.keys(PRINTS) as Print[]
export const [SPINES, RIMS] = [SPINE.count, RIM.count]

const partOf = (x: number, y: number, width: number, height: number): Part => [x / PICTURE.width, 1 - (y + height) / PICTURE.height, width / PICTURE.width, height / PICTURE.height]

export const paintPart = (paint: Paint): Part => partOf((Object.keys(PAINTS).indexOf(paint) + 0.5) * SWATCH, SWATCH / 2, 0, 0)
/** The cover of a book, without its gold. */
export const clothPart = (index: number): Part => partOf((index % SPINES) * SPINE.width + SPINE.width / 2, SPINE.top + 2, 0, 0)
/** Each cell has a border in its own color, so the cell beside it never shows through. */
export const spinePart = (index: number): Part => partOf((index % SPINES) * SPINE.width + 2, SPINE.top + 2, SPINE.width - 4, SPINE.height - 4)
export const rimPart = (index: number): Part => partOf((index % RIMS) * RIM.width + 2, RIM.top + 2, RIM.width - 4, RIM.height - 4)

export const printPart = (name: Print): Part => partOf(2, PRINTS[name].top + 2, PRINTS[name].width * DENSITY - 4, PRINTS[name].height * DENSITY - 4)

/** A line of letters that is too small to read, as short strokes. */
function paintWords(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, seed: number) {
  for (let at = y, index = 0; at < y + height; index++) {
    const long = 3 + hash(seed, index, 31) * 6
    context.fillRect(x, at, width, Math.min(long, y + height - at))
    at += long + 1.6
  }
}

/** A cloth spine with two gold lines at each end and a title that goes along it. */
function paintSpine(context: CanvasRenderingContext2D, index: number) {
  const [left, { width, height, top }] = [index * SPINE.width, SPINE]
  const cloth = figures.cloth[index % figures.cloth.length] ?? books.cover
  context.fillStyle = cloth
  context.fillRect(left, top, width, height)
  const isPale = hash(index, 1, 33) < 0.12 || cloth === figures.cloth[3] || cloth === figures.cloth[9]
  context.fillStyle = isPale ? tokens['color.ink.print'] : figures.gold
  for (const y of [10, 14, height - 18, height - 14]) context.fillRect(left, top + y, width, 1.5)
  paintWords(context, left + width / 2 - 3, top + 26, 6, 34 + hash(index, 2, 33) * 22, index)
  context.globalAlpha = 0.7
  paintWords(context, left + width / 2 - 1.5, top + 94, 3, 10, index + 50)
  context.globalAlpha = 1
}

/** The rim of a can: tin at its two ends, and a paper band with a title between them. */
function paintRim(context: CanvasRenderingContext2D, index: number) {
  const [left, { width, height, top }] = [index * RIM.width, RIM]
  context.fillStyle = films.tin.dark
  context.fillRect(left, top, width, height)
  const band = figures.tins[index % figures.tins.length] ?? films.band.paper
  context.fillStyle = band
  context.fillRect(left + 4, top, width - 8, height)
  const isPale = [0, 3, 4, 7].includes(index % figures.tins.length)
  context.fillStyle = isPale ? films.band.darkInk : films.band.paleInk
  paintWords(context, left + width / 2 - 3, top + 18, 6, 30 + hash(index, 3, 33) * 14, index + 90)
  context.fillRect(left + 4, top + 10, width - 8, 2)
  context.fillRect(left + 4, top + height - 12, width - 8, 2)
}

function paintPrint(context: CanvasRenderingContext2D, name: Print, text: string) {
  const { top, ground, ...paper } = PRINTS[name]
  const [width, height] = [paper.width * DENSITY, paper.height * DENSITY]
  const sheet = new TextSheet([{ ...paper, text, font: 'font.label', lines: 1 }], DENSITY)
  const canvas = sheet.texture.image as HTMLCanvasElement
  const [left, low, wide, high] = sheet.rectOf(0)
  context.fillStyle = ground
  context.fillRect(0, top, width, height)
  // The sheet is white with dark ink, so the paper keeps its color.
  context.globalCompositeOperation = 'multiply'
  context.drawImage(canvas, left * canvas.width, (1 - low - high) * canvas.height, wide * canvas.width, high * canvas.height, 0, top, width, height)
  context.globalCompositeOperation = 'source-over'
  sheet.texture.dispose()
}

/**
 * All colors and words of the figures and of the sign on the desk in one small picture, so all their painted parts have one material.
 */
export function paintFigures(words: Readonly<Record<Print, string>>): Texture {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: PICTURE.width, height: PICTURE.height })
  const context = canvas.getContext('2d')
  if (context) {
    Object.values(PAINTS).forEach((color, index) => {
      context.fillStyle = color
      context.fillRect(index * SWATCH, 0, SWATCH, SWATCH)
    })
    for (let index = 0; index < SPINES; index++) paintSpine(context, index)
    for (let index = 0; index < RIMS; index++) paintRim(context, index)
    for (const name of PRINT_NAMES) paintPrint(context, name, words[name])
  }
  const texture = new CanvasTexture(canvas)
  Object.assign(texture, { colorSpace: SRGBColorSpace, anisotropy: 4 })
  return texture
}
