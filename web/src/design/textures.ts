import type { Tokens } from './schema.ts'

/**
 * The textures of the materials, generated as SVG noise from the tokens. There are no image files.
 *
 * The wood textures have a color. The other textures are gray with a mean of 50%, so CSS blends them
 * with `soft-light` over the color of an object.
 */
interface Texture {
  width: number
  height: number
  content: string
}

export function createTextures(tokens: Tokens): Record<string, Texture> {
  return {
    oak: oak(tokens, false),
    'oak-upright': oak(tokens, true),
    cloth: cloth(tokens),
    leather: leather(tokens),
    paper: paper(tokens),
    plaster: plaster(tokens),
  }
}

/**
 * Draws the textures to bitmaps. A browser computes SVG noise again for each repaint, and a bitmap only
 * once. Returns CSS `url()` values.
 */
export async function renderTextures(tokens: Tokens): Promise<Record<string, string>> {
  const entries = Object.entries(createTextures(tokens)).map(
    async ([name, texture]) => [name, `url("${await render(texture)}")`] as const,
  )
  return Object.fromEntries(await Promise.all(entries))
}

async function render({ width, height, content }: Texture): Promise<string> {
  const size = `width="${String(width)}" height="${String(height)}"`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${size}>${content}</svg>`
  const source = `data:image/svg+xml,${encodeURIComponent(svg)}`
  try {
    const image = new Image(width, height)
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')?.drawImage(image, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve)
    })
    return blob ? URL.createObjectURL(blob) : source
  } catch {
    return source
  }
}

/**
 * The growth rings are the contour lines of a stretched noise. The fibers and the pores are thin
 * stretched noise over them.
 */
function oak(tokens: Tokens, isUpright: boolean): Texture {
  const [width, height] = isUpright ? [260, 1500] : [1500, 260]
  const along = (x: number, y: number) => (isUpright ? `${String(y)} ${String(x)}` : `${String(x)} ${String(y)}`)
  const figure = tokens['texture.oak.figure']
  const fiber = tokens['texture.oak.fiber']
  const strength = tokens['texture.oak.strength']
  const rings = Array.from({ length: 34 }, (_, index) => (index % 2 === 0 ? 0 : 0.55 + ((index * 7) % 5) / 11))
  const vector = isUpright ? 'x2="1" y2="0"' : 'x2="0" y2="1"'
  return {
    width,
    height,
    content: `
      <linearGradient id="tone" x1="0" y1="0" ${vector}>
        <stop offset="0" stop-color="${tokens['color.oak.base']}"/>
        <stop offset=".3" stop-color="${tokens['color.oak.light']}"/>
        <stop offset=".62" stop-color="${tokens['color.oak.base']}"/>
        <stop offset=".84" stop-color="${tokens['color.oak.light']}"/>
        <stop offset="1" stop-color="${tokens['color.oak.base']}"/>
      </linearGradient>
      ${noise('rings', along(figure * 0.09, figure), 2, 7, `
        <feComponentTransfer><feFuncR type="table" tableValues="${rings.join(' ')}"/></feComponentTransfer>
        ${toInk(tokens['color.oak.grain'], strength * 0.62, 0)}
        <feGaussianBlur stdDeviation="${isUpright ? '.5 1.6' : '1.6 .5'}"/>`)}
      ${noise('tone-noise', along(figure * 0.12, figure * 1.9), 2, 23, toInk(tokens['color.oak.dark'], strength * 2.2, -0.42 * strength * 2.2))}
      ${noise('fibers', along(0.004, fiber), 3, 11, toInk(tokens['color.oak.grain'], strength * 2, -0.44 * strength * 2))}
      ${noise('pores', along(0.022, fiber * 1.7), 2, 31, toInk(tokens['color.oak.grain'], 9 * tokens['texture.oak.pores'], -5.9 * tokens['texture.oak.pores']))}
      ${noise('gloss', along(0.003, fiber * 0.7), 2, 47, toInk(tokens['color.oak.light'], 2, -1.02))}
      <rect width="100%" height="100%" fill="url(#tone)"/>
      ${['tone-noise', 'rings', 'gloss', 'fibers', 'pores'].map(layer).join('')}`,
  }
}

function cloth(tokens: Tokens): Texture {
  const thread = 0.55 / tokens['texture.cloth.weave']
  const strength = tokens['texture.cloth.strength']
  return {
    width: 240,
    height: 240,
    content: `
      ${noise('warp', `${String(thread)} .05`, 2, 3, toGray(strength * 2.6))}
      ${noise('weft', `.05 ${String(thread)}`, 2, 5, toGray(strength * 2.6, 0.5))}
      ${layer('warp')}${layer('weft')}`,
  }
}

function leather(tokens: Tokens): Texture {
  const strength = tokens['texture.leather.strength']
  return {
    width: 300,
    height: 300,
    content: `
      <filter id="grain" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feTurbulence type="turbulence" baseFrequency="${String(tokens['texture.leather.grain'])}" numOctaves="3" seed="9" stitchTiles="stitch"/>
        <feDiffuseLighting surfaceScale="${String(strength * 3)}" lighting-color="${tokens['color.leather.light']}"><feDistantLight azimuth="235" elevation="42"/></feDiffuseLighting>
        <feColorMatrix values=".7 0 0 0 .03 0 .7 0 0 .03 0 0 .7 0 .03 0 0 0 0 1"/>
      </filter>${layer('grain')}`,
  }
}

function paper(tokens: Tokens): Texture {
  const strength = tokens['texture.paper.strength']
  return {
    width: 400,
    height: 400,
    content: `
      ${noise('pulp', '.7', 3, 13, toGray(strength * 1.6))}
      ${noise('stains', '.006 .009', 3, 17, toGray(strength * 2.4, 0.5))}
      ${layer('pulp')}${layer('stains')}`,
  }
}

function plaster(tokens: Tokens): Texture {
  const strength = tokens['texture.wall.strength']
  return {
    width: 700,
    height: 700,
    content: `
      ${noise('clouds', '.004 .005', 4, 19, toGray(strength * 2.4))}
      ${noise('grit', '.5', 2, 29, toGray(strength * 0.9, 0.5))}
      ${layer('clouds')}${layer('grit')}`,
  }
}

function noise(id: string, frequency: string, octaves: number, seed: number, effects: string): string {
  return `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="${String(octaves)}" seed="${String(seed)}" stitchTiles="stitch"/>
    ${effects}</filter>`
}

function layer(filter: string): string {
  return `<rect width="100%" height="100%" filter="url(#${filter})"/>`
}

/** The red channel of the noise becomes the opacity of one color. */
function toInk(color: string, gain: number, offset: number): string {
  const channel = (start: number) => String(parseInt(color.slice(start, start + 2), 16) / 255)
  return `<feColorMatrix values="0 0 0 0 ${channel(1)} 0 0 0 0 ${channel(3)} 0 0 0 0 ${channel(5)} ${String(gain)} 0 0 0 ${String(offset)}"/>`
}

function toGray(contrast: number, opacity = 1): string {
  const row = `${String(contrast)} 0 0 0 ${String(0.5 - contrast / 2)}`
  return `<feColorMatrix values="${row} ${row} ${row} 0 0 0 0 ${String(opacity)}"/>`
}
