import type { Tokens } from './schema.ts'
import { createSurfaces, drawSurface } from './surfaces.ts'
import { createWoods, type Wood } from './wood.ts'

/** More pixels than this aren't visible, and they cost memory. */
const MAX_PIXEL_RATIO = 3

/** The scale of the open book in relation to the room. Its materials need more pixels. */
const LARGE = 2.2

/**
 * Draws the textures of the materials from the tokens, at the resolution of the screen. There are no image
 * files. Returns CSS images, by the name of the CSS variable. The names that end with `-large` are for the
 * open book.
 */
export async function renderTextures(tokens: Tokens): Promise<Record<string, string>> {
  const ratio = Math.min(MAX_PIXEL_RATIO, Math.max(1, window.devicePixelRatio))
  const woods = Object.entries(createWoods(tokens)).map(async ([name, wood]) => [name, await drawWood(wood, ratio)] as const)
  const surfaces = Object.entries(createSurfaces(tokens)).flatMap(([name, surface]) => {
    const isMask = name === 'wear'
    const draw = async (scale: number) => toImage(drawSurface(surface, scale, isMask), ratio, isMask)
    const variants = [draw(ratio).then((image) => [name, image] as const)]
    if (['cloth', 'leather'].includes(name)) {
      variants.push(draw(Math.min(ratio * LARGE, 4.4)).then((image) => [`${name}-large`, image] as const))
    }
    return variants
  })
  return Object.fromEntries(await Promise.all([...woods, ...surfaces]))
}

/** The browser computes the SVG filters of the wood. A bitmap keeps the result, because each repaint computes them again. */
async function drawWood({ width, height, content }: Wood, ratio: number): Promise<string> {
  const size = `width="${String(width * ratio)}" height="${String(height * ratio)}" viewBox="0 0 ${String(width)} ${String(height)}"`
  const source = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${size}>${content}</svg>`)}`
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width * ratio
    canvas.height = height * ratio
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await toImage(canvas, ratio, false)
  } catch {
    return `image-set(url("${source}") ${String(ratio)}x)`
  }
}

async function toImage(canvas: HTMLCanvasElement, ratio: number, hasOpacity: boolean): Promise<string> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, hasOpacity ? 'image/png' : 'image/jpeg', 0.94)
  })
  const url = blob ? URL.createObjectURL(blob) : canvas.toDataURL()
  return `image-set(url("${url}") ${String(ratio)}x)`
}
