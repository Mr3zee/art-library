import { createNoise, hash, wrap } from './noise.ts'
import type { Tokens } from './schema.ts'

/**
 * The materials with a relief, computed pixel by pixel: cloth, leather, paper, brass, and the edges of the
 * pages. A height map gets the light of the lamp, which comes from the upper right.
 *
 * The result is gray with a mean of 50%. CSS blends it with `soft-light` or `overlay` over a color.
 */
export interface Surface {
  /** The size of the tile in CSS pixels. */
  width: number
  height: number
  /** Returns the height or the brightness for a point in CSS pixels. */
  sample: (x: number, y: number) => number
  /** The strength of the relief. Without it, `sample` is the brightness. */
  relief?: number
}

/** The direction to the lamp. */
const LIGHT_X = 0.66
const LIGHT_Y = -0.75

/** One millimeter of a texture in CSS pixels, close to the scale of the room. */
const PX = 1.6

export function createSurfaces(tokens: Tokens): Record<string, Surface> {
  return {
    cloth: cloth(tokens),
    leather: leather(tokens),
    paper: paper(tokens),
    brass: brass(tokens),
    pages: pages(tokens),
    wear: wear(tokens),
  }
}

/** Linen over a board: each thread goes over and under, has its own tone, and is thicker in some places. */
function cloth(tokens: Tokens): Surface {
  const size = 176
  const count = Math.round(size / (tokens['texture.cloth.weave'] * PX) / 2) * 2
  const pitch = size / count
  const strength = tokens['texture.cloth.strength']
  const slub = tokens['texture.cloth.slub']
  const wobble = createNoise(3)
  const thickness = createNoise(5)
  return {
    width: size,
    height: size,
    sample: (x, y) => {
      const u = x / pitch + (wobble(y / 11, x / 40, 16, 4) - 0.5) * 0.5
      const v = y / pitch + (wobble(x / 11, y / 40 + 9, 16, 4) - 0.5) * 0.5
      const column = Math.floor(u)
      const line = Math.floor(v)
      const isWarpOnTop = (column + line) % 2 === 0
      const [across, along, thread] = isWarpOnTop ? [u - column, v - line, wrap(column, count)] : [v - line, u - column, wrap(line, count) + 1000]
      const swell = thickness(isWarpOnTop ? thread * 7.3 : x / 8, isWarpOnTop ? y / 8 : thread * 7.3, isWarpOnTop ? 7300 : 22, isWarpOnTop ? 22 : 7300)
      const round = Math.sin(across * Math.PI) * (0.55 + 0.45 * Math.sin(along * Math.PI))
      const tone = (hash(thread, 1, 7) - 0.5) * 0.5 + (swell - 0.5) * slub * 2
      // The side of a thread that faces the lamp is brighter.
      const lit = isWarpOnTop ? (across - 0.5) * LIGHT_X : (across - 0.5) * LIGHT_Y
      return 0.5 + strength * ((round - 0.52) * 0.9 + tone * 0.8 + lit * 0.55)
    },
  }
}

/** Goatskin: rounded cells with deep lines between them, and larger soft folds. */
function leather(tokens: Tokens): Surface {
  const size = 208
  const cells = Math.round(size / (tokens['texture.leather.grain'] * PX))
  const cell = size / cells
  const folds = createNoise(11)
  const fine = createNoise(13)
  return {
    width: size,
    height: size,
    relief: tokens['texture.leather.strength'] * 1.5,
    sample: (x, y) => {
      const u = x / cell + (folds(x / 26, y / 26, 8, 8) - 0.5) * 1.6
      const v = (y / cell) * 1 + (folds(x / 26 + 4, y / 26, 8, 8) - 0.5) * 1.6
      let nearest = 9
      let second = 9
      for (let row = Math.floor(v) - 1; row <= Math.floor(v) + 1; row++) {
        for (let column = Math.floor(u) - 1; column <= Math.floor(u) + 1; column++) {
          const a = wrap(column, cells)
          const b = wrap(row, cells)
          const distance = Math.hypot(column + 0.15 + hash(a, b, 17) * 0.7 - u, row + 0.15 + hash(a, b, 19) * 0.7 - v)
          if (distance < nearest) {
            second = nearest
            nearest = distance
          } else if (distance < second) second = distance
        }
      }
      const line = Math.min(1, (second - nearest) * 2.6)
      return (Math.sqrt(line) * 0.9 + (1 - nearest) * 0.35) * cell * 0.34 + folds(x / 52, y / 52, 4, 4) * 3 + fine(x * 1.1, y * 1.1, 229, 229) * 0.22
    },
  }
}

/** Paper: a cloudy pulp with single fibers in all directions. */
function paper(tokens: Tokens): Surface {
  const size = 256
  const pulp = createNoise(23)
  const fiber = createNoise(29)
  const strength = tokens['texture.paper.strength']
  return {
    width: size,
    height: size,
    sample: (x, y) => {
      const clouds = pulp(x / 42.667, y / 42.667, 6, 6) * 0.5 + pulp(x / 8, y / 8, 32, 32) * 0.3 + pulp(x * 1.5, y * 1.5, 384, 384) * 0.42
      const bend = pulp(x / 16, y / 16, 16, 16) * 3
      const first = ridge(fiber(x / 2 + bend, y / 16, 128, 16))
      const second = ridge(fiber(x / 16, y / 2 + bend, 16, 128))
      return 0.5 + strength * (clouds - 0.61 + (first + second) * 0.5)
    },
  }
}

/** Brushed brass: long scratches across the metal, and a few dull spots of patina. */
function brass(tokens: Tokens): Surface {
  const width = 320
  const height = 64
  const scratch = createNoise(31)
  const spots = createNoise(37)
  const strength = tokens['texture.brass.strength']
  return {
    width,
    height,
    sample: (x, y) => {
      const long = scratch(x / 64, y * 1.5, 5, 96) - 0.5
      const short = scratch(x / 16 + 3, y * 2, 20, 128) - 0.5
      const patina = Math.max(0, spots(x / 12.8, y / 12.8, 25, 5) - 0.7) * tokens['texture.brass.patina'] * 2.4
      return 0.5 + strength * (long * 0.75 + short * 0.5) - patina
    },
  }
}

/** The cut edges of the sheets: groups of pages with different tones and small gaps. */
function pages(tokens: Tokens): Surface {
  const width = 192
  const height = 96
  const sheet = createNoise(41)
  const strength = tokens['texture.pages.strength']
  return {
    width,
    height,
    sample: (x, y) => {
      const bend = (sheet(y / 24, 1, 4, 9) - 0.5) * 1.2
      const single = sheet(x * 1.7 + bend, y / 48, 326, 2)
      const group = sheet(x / 6 + bend * 0.2, y / 96, 32, 1)
      return 0.5 + strength * ((single - 0.5) * 0.9 + (group - 0.5) * 0.7 - Math.max(0, 0.16 - single) * 3)
    },
  }
}

/** Where a surface is rubbed: white shows the wear, black keeps the surface. */
function wear(tokens: Tokens): Surface {
  const size = 256
  const patches = createNoise(43)
  const strength = tokens['texture.wear.strength']
  return {
    width: size,
    height: size,
    sample: (x, y) => {
      const value = patches(x / 21.333, y / 21.333, 12, 12) * 0.45 + patches(x / 5.333, y / 5.333, 48, 48) * 0.33 + patches(x / 1.333, y / 1.333, 192, 192) * 0.22
      return Math.max(0, Math.min(1, (value - 0.62 + strength * 0.24) * 6))
    },
  }
}

/** A thin line where the noise crosses its middle. */
function ridge(value: number): number {
  return Math.max(0, 1 - Math.abs(value - 0.5) * 34) * 0.9
}

/**
 * Draws a surface. `scale` is the number of device pixels for one CSS pixel.
 *
 * @param isMask makes the brightness the opacity
 */
export function drawSurface(surface: Surface, scale: number, isMask: boolean): HTMLCanvasElement {
  const width = Math.round(surface.width * scale)
  const height = Math.round(surface.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return canvas
  const image = context.createImageData(width, height)
  const heights = new Float32Array(width * height)
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      heights[row * width + column] = surface.sample((column + 0.5) / scale, (row + 0.5) / scale)
    }
  }
  const { relief } = surface
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const index = row * width + column
      let value = heights[index] ?? 0.5
      if (relief !== undefined) {
        const right = heights[row * width + ((column + 1) % width)] ?? value
        const below = heights[((row + 1) % height) * width + column] ?? value
        // A slope that goes down to the lamp is bright.
        value = 0.5 + ((value - right) * LIGHT_X + (value - below) * LIGHT_Y) * scale * relief * 0.42
      }
      const byte = Math.max(0, Math.min(255, Math.round(value * 255)))
      image.data[index * 4] = isMask ? 255 : byte
      image.data[index * 4 + 1] = isMask ? 255 : byte
      image.data[index * 4 + 2] = isMask ? 255 : byte
      image.data[index * 4 + 3] = isMask ? byte : 255
    }
  }
  context.putImageData(image, 0, 0)
  return canvas
}
