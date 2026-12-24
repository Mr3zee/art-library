import type { Browser } from '@playwright/test'

/**
 * The speed of the graphics card of the test computer now, and the stand-ins for slower cards.
 *
 * A card saves power when it has little to do, and other programs use it too. So the time of one frame of the room says little: the same frame needed 1.0 ms
 * and 1.8 ms on one day. This file measures a fixed drawing on a warm card instead, right before the room.
 */

/** The time of one layer of the drawing in milliseconds, on an Apple M4 Max with 40 cores at its full speed. */
export const FULL_SPEED_MS = 0.0195

/** How many times slower the cards are than an M4 Max at its full speed. "Performance budgets" in `docs/architecture.md` has the sources. */
export const CARDS = { 'from 2015': 30, 'Iris Xe': 7 } as const

/** Below this part of the full speed, other programs use the card, and the times say nothing about the room. */
const LEAST_SPEED = 0.6

export interface CardSpeed {
  /** The time of one layer in milliseconds. */
  layerMs: number
  /** The part of the full speed of an M4 Max. */
  share: number
  isBusy: boolean
}

export const speedOf = (layerMs: number): CardSpeed => ({ layerMs, share: FULL_SPEED_MS / layerMs, isBusy: FULL_SPEED_MS / layerMs < LEAST_SPEED })

/**
 * How often `slowGraphics` must draw each thing. One copy costs as much as one drawing of the room on a warm card, so a card at its full speed needs as many
 * copies as the stand-in is slower.
 */
export const copiesFor = (timesSlower: number, { share }: CardSpeed) => Math.max(1, Math.round(timesSlower * share))

/** Measures the card in an own page. It needs less than a second. */
export async function measureCard(browser: Browser): Promise<CardSpeed> {
  const page = await browser.newPage()
  try {
    return speedOf(await page.evaluate(drawLayers))
  } finally {
    await page.close()
  }
}

/** Draws layers of one million pixels. A pixel reads five textures and computes four lights, about as a pixel of a book. */
function drawLayers(): number {
  const SIZE = 1024
  const LAYERS = 200
  const WARM_MS = 400
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' })
  if (!gl) throw new Error('This browser has no WebGL.')
  const program = gl.createProgram()
  const sources = [
    [gl.VERTEX_SHADER, 'out vec2 uv; void main() { uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0; gl_Position = vec4(uv, 0.0, 1.0); }'],
    [gl.FRAGMENT_SHADER, `
      in vec2 uv;
      uniform sampler2D noise;
      out vec4 color;
      void main() {
        vec3 sum = vec3(0.0);
        vec3 normal = normalize(texture(noise, uv).xyz - 0.5);
        for (int i = 0; i < 4; i++) {
          vec3 light = normalize(vec3(float(i) - 1.5, 1.0, 2.0) + texture(noise, uv * float(i + 2)).xyz);
          float angle = max(dot(normal, light), 0.0);
          sum += angle * vec3(0.3, 0.2, 0.1) + pow(angle, 24.0) * 0.2;
        }
        color = vec4(sum, 0.5);
      }`],
  ] as const
  for (const [type, source] of sources) {
    const shader = gl.createShader(type)
    if (!shader) throw new Error('The browser lost its graphics card.')
    gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${source}`)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'The program has an error.')
  const target = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, target)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIZE, SIZE)
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0)
  gl.viewport(0, 0, SIZE, SIZE)
  // Each run has the same noise.
  const points = new Uint8Array(SIZE * SIZE * 4)
  let seed = 1
  for (let index = 0; index < points.length; index++) {
    seed = (seed * 16807) % 2147483647
    points[index] = seed & 255
  }
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, SIZE, SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, points)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.useProgram(program)
  // The mixing keeps the card from leaving out the covered layers.
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  const pixel = new Uint8Array(4)
  const time = () => {
    const start = performance.now()
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, LAYERS)
    // The answer comes only after all of it.
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    return (performance.now() - start) / LAYERS
  }
  const start = performance.now()
  while (performance.now() - start < WARM_MS) time()
  const times = Array.from({ length: 15 }, time).sort((a, b) => a - b)
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return times[Math.floor(times.length / 4)] ?? 0
}
