import { Matrix4, Scene, Vector3 } from 'three'
import { tokens } from '../design/design.ts'
import { CURVE } from './books/caseGeometry.ts'
import { bindingOf } from './books/bookStyle.ts'
import { colorsOfBook, paintSpine } from './books/paintSpine.ts'
import { layOutSpine } from './books/spineLayout.ts'
import { channels } from '../design/contrast.ts'
import type { Engine } from './Engine.ts'

/** What the reader sees of the letters of one spine. */
export interface SpineLetters {
  title: string
  binding: string
  isGilded: boolean
  /** The pixels of the screen that are completely in the ink of a letter. */
  pixels: number
  /** The part of them that is clearly lighter or darker than the cloth around it. A letter with a cut has less than 1. */
  whole: number
}

/** The picture of a text has so many points for each millimeter. */
const DETAIL = 6
/** The cloth of a letter is at most so far away, in millimeters. */
const AROUND = 5
const BYTES = 4

/**
 * Compares the drawn spines with what `paintSpine` wrote on them.
 *
 * @param least the least contrast of a letter on its cloth, as a ratio of WCAG 2
 */
export function readLetters(engine: Engine, least: number): SpineLetters[] {
  const { renderer, rig, field, room } = engine
  const scene = field.group.parent?.parent
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!(scene instanceof Scene) || !context) return []
  renderer.render(scene, rig.camera)
  const gl = renderer.getContext()
  const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
  const screen = new Uint8Array(width * height * BYTES)
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, screen)
  const lightOf = (x: number, y: number) => {
    const at = (Math.round(y) * width + Math.round(x)) * BYTES
    return [0.2126, 0.7152, 0.0722].reduce((sum, share, channel) => sum + share * ((screen[at + channel] ?? 0) / 255) ** 2.2, 0)
  }
  const point = new Vector3()
  const transform = new Matrix4()
  return field.visible.flatMap(({ place, matrix, size, mode, hasText }): SpineLetters[] => {
    const { book } = place
    const top = (place.area === 'cart' ? engine.cart.top : room.opening.top) - place.board * room.row + engine.travels[place.area].position
    const [low, high] = place.area === 'cart' ? [engine.cart.bottom, engine.cart.top] : [room.opening.bottom, room.opening.top]
    // A part of a board at the edge of the opening isn't visible.
    if (mode !== 'shelf' || !hasText || top > high + 1 || top - room.row < low - 1) return []
    transform.fromArray(matrix)
    const curve = CURVE[bindingOf(book)]
    const radius = (0.25 + curve * curve) / (2 * curve)
    const toScreen = (x: number, y: number) => {
      const sin = (x / size[0] - 0.5) / radius
      point.set(x, size[1] - y, -radius * (1 - Math.sqrt(1 - sin * sin)) * size[0]).applyMatrix4(transform).project(rig.camera)
      return { x: ((point.x + 1) / 2) * width - 0.5, y: ((point.y + 1) / 2) * height - 0.5 }
    }
    context.canvas.width = Math.ceil(book.thicknessMm * DETAIL)
    context.canvas.height = Math.ceil(book.heightMm * DETAIL)
    context.scale(DETAIL, DETAIL)
    paintSpine(context, book)
    const { data } = context.getImageData(0, 0, context.canvas.width, context.canvas.height)
    const ink = channels(colorsOfBook(book).ink)
    const isInk = (x: number, y: number) => {
      const at = (Math.round(y * DETAIL) * context.canvas.width + Math.round(x * DETAIL)) * BYTES
      return (data[at + 3] ?? 0) > 250 && ink.every((channel, index) => Math.abs(channel - (data[at + index] ?? 0)) < 3)
    }
    const isCloth = (x: number, y: number) => {
      const at = (Math.round(y * DETAIL) * context.canvas.width + Math.round(x * DETAIL)) * BYTES
      return (data[at + 3] ?? 0) === 0 || ink.some((channel, index) => Math.abs(channel - (data[at + index] ?? 0)) > 60)
    }
    const layout = layOutSpine(book, tokens)
    // One pixel of the screen in millimeters.
    const pixel = 1 / Math.abs(toScreen(size[0] / 2, 1).y - toScreen(size[0] / 2, 2).y)
    // The small versions of the texture mix a pixel with its neighbors, so a pixel in the ink has ink around it.
    const near = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].map(([x = 0, y = 0]) => [x * pixel, y * pixel] as const)
    const side = book.thicknessMm * 0.12
    const points: { x: number; y: number; isInk: boolean; light: number }[] = []
    for (let y = layout.top; y < book.heightMm - layout.bottom; y += pixel) {
      for (let x = side; x < book.thicknessMm - side; x += pixel) {
        const isLetter = near.every(([a, b]) => isInk(x + a, y + b))
        if (!isLetter && !near.every(([a, b]) => isCloth(x + a, y + b))) continue
        const at = toScreen(x, y)
        points.push({ x, y, isInk: isLetter, light: lightOf(at.x, at.y) })
      }
    }
    const letters = points.filter((each) => each.isInk)
    const cloth = points.filter((each) => !each.isInk)
    const whole = letters.filter((letter) => {
      const around = cloth.filter(({ x, y }) => Math.hypot(x - letter.x, y - letter.y) < AROUND)
      const light = around.reduce((sum, each) => sum + each.light, 0) / around.length
      return around.length === 0 || (Math.max(light, letter.light) + 0.05) / (Math.min(light, letter.light) + 0.05) >= least
    })
    return [{ title: book.title, binding: book.binding, isGilded: colorsOfBook(book).ink === tokens['color.ink.gold'], pixels: letters.length, whole: letters.length === 0 ? 1 : whole.length / letters.length }]
  })
}
