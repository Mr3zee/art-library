import type { Tokens } from './schema.ts'

export interface Wood {
  /** The size of the tile in CSS pixels. */
  width: number
  height: number
  /** The elements of an SVG image. */
  content: string
}

/** The oak of the furniture. The grain follows the length of a member, so there is one texture for each direction. */
export function createWoods(tokens: Tokens): Record<string, Wood> {
  return { oak: oak(tokens, false), 'oak-upright': oak(tokens, true), plaster: plaster(tokens) }
}

/**
 * From the back to the front: the tone of the boards, the growth rings (the contour lines of a stretched
 * noise), a knot, the rays, the fibers with their relief, and the open pores.
 */
function oak(tokens: Tokens, isUpright: boolean): Wood {
  const [width, height] = isUpright ? [340, 1500] : [1500, 340]
  const along = (length: number, across: number) =>
    isUpright ? `${String(across)} ${String(length)}` : `${String(length)} ${String(across)}`
  const figure = tokens['texture.oak.figure']
  const fiber = tokens['texture.oak.fiber']
  const strength = tokens['texture.oak.strength']
  const pores = tokens['texture.oak.pores']
  const { 'color.oak.base': base, 'color.oak.light': light, 'color.oak.dark': dark, 'color.oak.grain': grain } = tokens
  // Late wood has a sharp dark edge and a soft side, so the lines aren't symmetric.
  const rings = Array.from({ length: 60 }, (_, index) => [0, 0.12, 0.34, 0.9][index % 4] ?? 0)
  return {
    width,
    height,
    content: `
      ${noise('tone', along(figure * 0.1, figure * 0.7), 2, 23, toInk(light, 2.6, -0.82))}
      ${noise('stain', along(figure * 0.14, figure * 1.5), 3, 5, toInk(dark, strength * 2.4, -0.5 * strength * 2.4))}
      ${noise('rings', along(figure * 0.07, figure), 3, 7, `
        <feComponentTransfer><feFuncR type="table" tableValues="${rings.join(' ')}"/></feComponentTransfer>
        ${toInk(grain, strength * 0.5, 0)}`)}
      ${noise('rays', along(0.05, 0.2), 2, 61, toInk(light, 7 * tokens['texture.oak.rays'], -4.5 * tokens['texture.oak.rays']))}
      ${noise('fibers', along(0.005, fiber), 4, 11, toInk(grain, strength * 1.9, -0.45 * strength * 1.9))}
      ${noise('pores', along(0.03, fiber * 2.1), 2, 31, toInk(grain, 15 * pores, -9.6 * pores))}
      ${noise('gloss', along(0.004, fiber * 1.6), 2, 47, toInk(light, 3, -1.62))}
      ${knot(tokens, isUpright)}
      <rect width="100%" height="100%" fill="${base}"/>
      ${['tone', 'stain', 'rings'].map(layer).join('')}
      <use href="#knot"/>
      ${['rays', 'gloss', 'fibers', 'pores'].map(layer).join('')}`,
  }
}

/** One knot in each tile, with the rings that flow around it. Most pieces of the furniture don't show it. */
function knot(tokens: Tokens, isUpright: boolean): string {
  const [x, y] = isUpright ? [214, 1010] : [1010, 126]
  const size = tokens['texture.oak.knots']
  const rings = Array.from({ length: 13 }, (_, index) => {
    const reach = (4 + index * 3.1) * size
    const [rx, ry] = isUpright ? [reach * 0.72, reach * (1.5 + index * 0.32)] : [reach * (1.5 + index * 0.32), reach * 0.72]
    return `<ellipse cx="${String(x)}" cy="${String(y)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="none" stroke="${tokens['color.oak.grain']}" stroke-width="${(1.7 - index * 0.09).toFixed(2)}" opacity="${(0.62 - index * 0.045).toFixed(2)}"/>`
  })
  return `
    <filter id="warp" x="-20%" y="-20%" width="140%" height="140%">
      <feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="3" seed="3"/>
      <feDisplacementMap in="SourceGraphic" scale="7" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation=".45"/>
    </filter>
    <radialGradient id="heart"><stop offset="0" stop-color="${tokens['color.oak.grain']}"/><stop offset=".55" stop-color="${tokens['color.oak.dark']}" stop-opacity=".9"/><stop offset="1" stop-color="${tokens['color.oak.dark']}" stop-opacity="0"/></radialGradient>
    <g id="knot" filter="url(#warp)" opacity="${size > 0 ? '1' : '0'}">
      <ellipse cx="${String(x)}" cy="${String(y)}" rx="${String((isUpright ? 11 : 17) * size)}" ry="${String((isUpright ? 17 : 11) * size)}" fill="url(#heart)"/>
      ${rings.join('')}
    </g>`
}

/** The painted wall. It is gray, and CSS blends it over the color. */
function plaster(tokens: Tokens): Wood {
  const strength = tokens['texture.wall.strength']
  return {
    width: 700,
    height: 700,
    content: `
      ${noise('clouds', '.004 .005', 4, 19, toGray(strength * 2))}
      <filter id="trowel" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency=".035 .05" numOctaves="4" seed="29" stitchTiles="stitch"/>
        <feDiffuseLighting surfaceScale="${String(strength * 5)}" lighting-color="${tokens['color.leather.light']}"><feDistantLight azimuth="-48" elevation="52"/></feDiffuseLighting>
        <feColorMatrix values=".64 0 0 0 0 .64 0 0 0 0 .64 0 0 0 0 0 0 0 0 .55"/>
      </filter>
      ${layer('clouds')}${layer('trowel')}`,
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

function toGray(contrast: number): string {
  const row = `${String(contrast)} 0 0 0 ${String(0.5 - contrast / 2)}`
  return `<feColorMatrix values="${row} ${row} ${row} 0 0 0 0 1"/>`
}
