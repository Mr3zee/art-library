import type { BookView } from 'art-library-client'
import { hash } from '../../src/design/noise.ts'

/** Drawn posters in the usual size of a poster file. All of them are decoded, as after the download of a real one. */
const COUNT = 24
const WIDTH = 342
const HEIGHT = 513
let posters: HTMLCanvasElement[] = []

function paint(seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext('2d')
  if (!context) return canvas
  const value = (index: number) => hash(seed, index, 17)
  const hue = value(0) * 360
  const sky = context.createLinearGradient(0, 0, 0, HEIGHT)
  sky.addColorStop(0, `hsl(${String(hue)} 45% 22%)`)
  sky.addColorStop(1, `hsl(${String(hue + 40)} 55% 52%)`)
  context.fillStyle = sky
  context.fillRect(0, 0, WIDTH, HEIGHT)
  context.fillStyle = `hsl(${String(hue + 180)} 70% 62%)`
  context.beginPath()
  context.arc(WIDTH * (0.35 + 0.3 * value(1)), HEIGHT * 0.32, 60 + 50 * value(2), 0, Math.PI * 2)
  context.fill()
  context.fillStyle = `hsl(${String(hue + 200)} 35% 12%)`
  for (let index = 0; index < 9; index++) {
    const x = (index / 9) * WIDTH
    const height = HEIGHT * (0.25 + 0.3 * value(10 + index))
    context.fillRect(x, HEIGHT * 0.8 - height * 0.7, WIDTH / 9 + 1, HEIGHT)
  }
  return canvas
}

export function posterOf(book: BookView): HTMLCanvasElement | null {
  if (posters.length === 0) posters = Array.from({ length: COUNT }, (_, index) => paint(index + 1))
  return posters[book.variation % COUNT] ?? null
}
