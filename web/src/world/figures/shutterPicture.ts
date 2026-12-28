import { CanvasTexture, SRGBColorSpace } from 'three'
import colors from '../../design/shutter.colors.json' with { type: 'json' }
import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'
import { FOLDS } from '../first/curtain.ts'
import type { ShutterLook } from '../first/looks.ts'

/** The same sizes as the shutter of the start, see `firstPicture.ts`, in CSS pixels. */
const SLAT = { height: 34, count: 11, wide: 1300, shifts: [0, 437, 871] }
/** The rail and the hem grow with a wide window. */
const PIECE = { share: 0.0006, rail: 88, hem: 46 }
/** The handle: its width, and its upper edge above the lower edge of the rail. */
const PULL = { width: 132, up: 43 }
/** More pixels show nothing more, because the wood is soft. */
const MOST_PIXELS = 4096

/** The file of the shutter of the start. */
const WOOD = new URL('../first/slats.webp', import.meta.url).href
/** The picture of the wood, or `null` while it isn't there. */
let boards: HTMLImageElement | null = null

/** Gets the wood before the first shutter needs it. Without it, the slats have only their form. */
export function loadWood() {
  if (boards) return
  const image = new Image()
  image.onload = () => { boards = image }
  image.src = WOOD
}

type Stop = readonly [at: number, color: string]

function fillWith(context: CanvasRenderingContext2D, gradient: CanvasGradient, stops: readonly Stop[], [x, y, width, height]: readonly [number, number, number, number]) {
  for (const [at, color] of stops) gradient.addColorStop(Math.min(1, Math.max(0, at)), color)
  context.fillStyle = gradient
  context.fillRect(x, y, width, height)
}

/** @param alpha two hexadecimal digits */
const dark = (alpha: string) => `${tokens['color.shadow']}${alpha}`

/** The form of one slat from its lower gap up, in pixels. */
const SLAT_FORM: readonly Stop[] = [
  [0, colors.gap], [2, colors.gap], [3, dark('e6')], [9, dark('99')], [18, dark('40')], [25, dark('14')],
  [30, colors.slatEdge[0] ?? ''], [32, colors.slatEdge[1] ?? ''], [33.2, dark('66')], [SLAT.height, colors.gap],
]

function paintSlats(context: CanvasRenderingContext2D, width: number, height: number, unit: number) {
  const rail = PIECE.rail * unit
  const bottom = height - rail
  const tall = SLAT.count * SLAT.height
  for (let row = 0; bottom - row * tall > 0; row++) {
    const top = bottom - (row + 1) * tall
    if (boards) for (let x = -(SLAT.shifts[row % SLAT.shifts.length] ?? 0); x < width; x += SLAT.wide) context.drawImage(boards, x, top, SLAT.wide, tall)
  }
  for (let low = bottom; low > 0; low -= SLAT.height) {
    const top = low - SLAT.height
    fillWith(context, context.createLinearGradient(0, low, 0, top), SLAT_FORM.map(([at, color]) => [at / SLAT.height, color]), [0, top, width, SLAT.height])
  }
  const [light, half, far] = colors.slatShade
  const [x, y] = [width * 0.62, bottom * 0.3]
  const shade = context.createRadialGradient(x, y, 0, x, y, Math.max(width, bottom))
  fillWith(context, shade, [[0, light ?? ''], [0.5, half ?? ''], [1, far ?? '']], [0, 0, width, bottom])
  // The rail.
  if (boards) context.drawImage(boards, 0, 0, boards.width, boards.height / 2, 0, bottom, Math.max(width, SLAT.wide), rail * 2)
  paintFibers(context, width, bottom, rail)
  const [edge, soft] = colors.railEdge
  fillWith(context, context.createLinearGradient(0, bottom, 0, height), [[0, colors.gap], [2 / rail, edge ?? ''], [6 / rail, soft ?? ''], [0.4, dark('22')], [0.92, dark('a6')], [1, colors.gap]], [0, bottom, width, rail])
  paintPull(context, width / 2, height, unit)
}

/** The fibers of the wood on the rail, which is larger than the slats, so its picture alone is too soft. */
function paintFibers(context: CanvasRenderingContext2D, width: number, bottom: number, rail: number) {
  context.save()
  context.fillStyle = colors.fiber
  for (let index = 0; index < width / 8; index++) {
    context.globalAlpha = 0.05 + 0.13 * hash(index, 3, 41)
    context.fillRect(hash(index, 1, 41) * width - 100, bottom + hash(index, 2, 41) * rail, 60 + 340 * hash(index, 4, 41), 1)
  }
  context.restore()
}

/** The brass handle on the rail, as on the shutter of the start. */
function paintPull(context: CanvasRenderingContext2D, middle: number, bottom: number, unit: number) {
  context.save()
  context.translate(middle - PULL.width / 2 * unit, bottom - PULL.up * unit)
  context.scale(unit, unit)
  const brass = context.createLinearGradient(0, 0, 0, 30)
  const at = [0, 0.16, 0.3, 0.4, 0.72, 1]
  colors.pull.forEach((color, index) => { brass.addColorStop(at[index] ?? 1, color) })
  context.fillStyle = brass
  context.shadowColor = colors.gap
  context.shadowBlur = 4 * unit
  context.shadowOffsetY = 3 * unit
  context.fillRect(1, 1, PULL.width - 2, 9)
  context.beginPath()
  context.moveTo(16, 4)
  context.quadraticCurveTo(66, -1, 116, 4)
  context.quadraticCurveTo(120, 18, 107, 27)
  context.quadraticCurveTo(66, 33, 25, 27)
  context.quadraticCurveTo(12, 18, 16, 4)
  context.fill()
  context.restore()
}

/** Each fold hangs in its own way, and some have a small fold in their front. It is the same chance as in the curtain of the start. */
export function velvetStops(index: number): Stop[] {
  const chance = (salt: number) => Math.abs(Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453) % 1
  const [left, round, right] = [17 + chance(2) * 10, 42 + chance(1) * 16, 73 + chance(3) * 9]
  const { valley, velvet: [a, b, c, d, e, f, g], crease: [deep, up] } = colors
  const middle: Stop[] = chance(4) > 0.45 ? [[round, deep ?? ''], [round + 6, up ?? '']] : [[round, d ?? '']]
  const stops: Stop[] = [[0, valley], [left * 0.4, a ?? ''], [left, b ?? ''], [left + 9, c ?? ''], ...middle, [right - 7, e ?? ''], [right, f ?? ''], [right + 13, g ?? ''], [100, valley]]
  return stops.map(([at, color]) => [at / 100, color])
}

function paintCurtain(context: CanvasRenderingContext2D, width: number, height: number, hem: number) {
  const fold = width / FOLDS
  for (let index = 0; index < FOLDS; index++) {
    const x = index * fold
    // The next fold covers the soft edge of this one.
    fillWith(context, context.createLinearGradient(x, 0, x + fold, 0), velvetStops(index), [x, 0, fold + 1, height])
  }
  const [clear, side, low] = colors.velvetShade
  const [middle, high] = [width / 2, height * 0.4]
  fillWith(context, context.createRadialGradient(middle, high, 0, middle, high, Math.max(width * 0.75, height * 0.9)), [[0.3, clear ?? ''], [1, side ?? '']], [0, 0, width, height])
  fillWith(context, context.createLinearGradient(0, 0, 0, height), [[0.55, clear ?? ''], [1, low ?? '']], [0, 0, width, height])
  const at = [0, 0.05, 0.12, 0.16, 0.2, 0.45, 0.8, 0.84, 0.9, 1]
  fillWith(context, context.createLinearGradient(0, height - hem, 0, height), colors.hem.map((color, index) => [at[index] ?? 1, color]), [0, height - hem, width, hem])
}

/** Without the light of the lamp, the eye sees little color, and the moon gives a cool light. */
function makeNight(context: CanvasRenderingContext2D, width: number, height: number, night: number) {
  context.save()
  for (const [mode, color] of [['saturation', colors.nightGray], ['multiply', colors.night]] as const) {
    context.globalCompositeOperation = mode
    context.globalAlpha = night
    context.fillStyle = color
    context.fillRect(0, 0, width, height)
  }
  context.restore()
}

/**
 * The shutter of a room as one picture: the oak slats of the books, or the velvet curtain of the films. It has no title and no sign of progress.
 *
 * @param width the size in CSS pixels
 * @param night from 0 in the light of the lamp to 1 in the light of the moon
 */
export function paintShutter(look: ShutterLook, width: number, height: number, night: number): CanvasTexture {
  const canvas = document.createElement('canvas')
  const density = Math.min(1, MOST_PIXELS / width)
  canvas.width = Math.ceil(width * density)
  canvas.height = Math.ceil(height * density)
  const context = canvas.getContext('2d')
  if (context) {
    context.scale(density, density)
    const unit = Math.max(1, width * PIECE.share)
    if (look === 'slats') paintSlats(context, width, height, unit)
    else paintCurtain(context, width, height, PIECE.hem * unit)
    if (night > 0) makeNight(context, width, height, night)
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}
