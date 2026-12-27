import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'
import { createPlainMaterial } from '../materials/solidMaterial.ts'

/** Polished black rubber, as penholders and the feet of bells have it: dark, with a sharp light. */
export const createEbonite = (isOnDesk: boolean) => createPlainMaterial({ color: tokens['color.rubber'], roughness: tokens['material.enamel.roughness'] }, isOnDesk)

/** Ink that is so deep that only its surface has a light. */
export const createInk = () => createPlainMaterial({ color: tokens['color.night-ink.pen'], roughness: tokens['material.bulb.roughness'] }, true)

const PORES = { size: 128, count: 170, least: 0.7, most: 2.1 } as const

/** The picture of cork: a pale bark with soft spots, small round pores with a soft edge, and some light flecks. */
function corkPicture(): DataTexture {
  const { size, count, least, most } = PORES
  const [light, dark] = [new Color(tokens['color.oak.light']), new Color(tokens['color.oak.dark'])]
  const share = new Float32Array(size * size)
  const spotAt = (x: number, y: number, step: number, seed: number) => {
    const cells = size / step
    const [column, row] = [Math.floor(x / step), Math.floor(y / step)]
    const [across, down] = [smooth((x / step) % 1), smooth((y / step) % 1)]
    const corner = (dx: number, dy: number) => hash((column + dx) % cells, (row + dy) % cells, seed)
    return (corner(0, 0) * (1 - across) + corner(1, 0) * across) * (1 - down) + (corner(0, 1) * (1 - across) + corner(1, 1) * across) * down
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) share[y * size + x] = 0.05 + spotAt(x, y, 16, 71) * 0.14 + spotAt(x, y, 4, 72) * 0.14 + hash(x, y, 73) * 0.06
  for (let pore = 0; pore < count; pore++) {
    const [x, y, turn] = [hash(pore, 1, 74) * size, hash(pore, 2, 74) * size, hash(pore, 3, 74) * Math.PI]
    const wide = least + (most - least) * hash(pore, 4, 74) ** 3
    // A pore is round, or a little longer in one direction.
    const long = wide * (1 + hash(pore, 6, 74) * 0.8)
    const deep = pore % 5 === 0 ? -0.12 : 0.3 + hash(pore, 5, 74) * 0.3
    const reach = Math.ceil(long + 1)
    for (let down = -reach; down <= reach; down++) for (let across = -reach; across <= reach; across++) {
      const [dx, dy] = [Math.floor(x) + across - x, Math.floor(y) + down - y]
      const away = Math.hypot((dx * Math.cos(turn) + dy * Math.sin(turn)) / long, (dy * Math.cos(turn) - dx * Math.sin(turn)) / wide)
      const inside = smooth(Math.max(0, Math.min(1, (1.35 - away) / 0.7)))
      if (inside === 0) continue
      const spot = ((Math.floor(y) + down + size) % size) * size + ((Math.floor(x) + across + size) % size)
      share[spot] = Math.max(0, Math.min(0.8, (share[spot] ?? 0) + deep * inside))
    }
  }
  const color = new Color()
  const data = new Uint8Array(size * size * 4)
  share.forEach((each, index) => {
    const { r, g, b } = color.copy(light).lerp(dark, each).convertLinearToSRGB()
    data.set([r * 255, g * 255, b * 255, 255], index * 4)
  })
  const texture = new DataTexture(data, size, size)
  Object.assign(texture, { colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, needsUpdate: true })
  return texture
}
const smooth = (value: number) => value * value * (3 - 2 * value)

export const createCork = () => createPlainMaterial({ map: corkPicture(), roughness: 1 }, true)

/** How much the glass covers: where the reader looks straight through it, and at its edges, where the way through the glass is long. */
const GLASS = { middle: 0.1, edge: 0.62 } as const

/** Clear glass with a cool gray. The ink and the desk show through it, and its lights are as strong as the ones of a solid thing. */
export function createGlass(): MeshStandardMaterial {
  const material = createPlainMaterial({ color: tokens['color.night-paper.rule'], roughness: tokens['material.enamel.clearcoat-roughness'], transparent: true, depthWrite: false }, true)
  const [compile, key] = [material.onBeforeCompile.bind(material), material.customProgramCacheKey.bind(material)]
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer)
    // `uv.x` is how thick the glass is, see `inkBottle.ts`.
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vThick;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvThick = uv.x;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vThick;').replace('#include <opaque_fragment>', `
      float across = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
      vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
      diffuseColor.a = clamp(mix(${String(GLASS.middle)}, ${String(GLASS.edge)}, across * across * across) + vThick + max(shine.r, max(shine.g, shine.b)), 0.0, 1.0);
      #include <opaque_fragment>`)
  }
  material.customProgramCacheKey = () => [key(), 'glass'].join('-')
  return material
}
