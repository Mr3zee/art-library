import { BackSide, DoubleSide, MeshDepthMaterial, MeshStandardMaterial, type IUniform, type MeshStandardMaterialParameters, type Texture } from 'three'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'

/** The furniture that a piece scrolls in. */
export interface ShelfUniforms extends Record<string, IUniform> {
  /** The visible heights of the room. */
  uRange: IUniform<[bottom: number, top: number]>
  /** The height of a board with its books, and the thickness of the plank. */
  uRow: IUniform<[row: number, plank: number]>
}

interface SolidOptions {
  detail?: Texture
  tile?: { width: number; height: number }
  /** The pieces are in the opening of a shelf: the opening cuts them, and their light is weaker inside. */
  shelf?: ShelfUniforms
  /** The color texture has square roots, which keep the dark tones in 8 bits. */
  hasRoots?: boolean
}

const vertex = /* glsl */ `
  varying vec3 vInShelf;
  varying float vHeight;`

const clip = /* glsl */ `
  uniform vec2 uRange;
  varying float vHeight;`

const discardOutside = 'if (vHeight < uRange.x || vHeight > uRange.y) discard;'

/**
 * A material for the geometry of `SolidBuilder`, which has a brightness for each piece. The pieces are closed, so the
 * sides away from the lamp cast the shadow, and a lit side has no pattern of its own shadow. In a shelf, both sides
 * cast it. Otherwise light comes through the corners.
 */
export function createSolidMaterial(parameters: MeshStandardMaterialParameters, { detail, tile, shelf, hasRoots = false }: SolidOptions = {}) {
  const material = new MeshStandardMaterial({ shadowSide: shelf ? DoubleSide : BackSide, ...parameters })
  const uniforms = {
    ...(detail ? { uDetail: { value: detail } } : {}),
    uRepeat: { value: tile ? [GRAIN_TILE.length / tile.width, GRAIN_TILE.width / tile.height] : [1, 1] },
    ...shelf,
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float tint;\nuniform vec2 uRepeat;\nvarying float vTint;\n${detail ? 'varying vec2 vDetailUv;' : ''}\n${shelf ? vertex : ''}`)
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vTint = tint;
        #ifdef USE_NORMALMAP
          vNormalMapUv = uv * uRepeat;
        #endif
        ${detail ? 'vDetailUv = uv * uRepeat;' : ''}`,
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${shelf ? 'vInShelf = position; vHeight = (modelMatrix * vec4(position, 1.0)).y;' : ''}`)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying float vTint;\n${detail ? 'uniform sampler2D uDetail; varying vec2 vDetailUv;' : ''}\n${shelf ? `${clip}\nuniform vec2 uRow;\nvarying vec3 vInShelf;` : ''}`,
      )
      .replace('#include <map_fragment>', `${hasRoots ? 'vec4 sampledDiffuseColor = texture2D(map, vMapUv); diffuseColor.rgb *= sampledDiffuseColor.rgb * sampledDiffuseColor.rgb;' : '#include <map_fragment>'}
        ${detail ? 'vec4 detail = texture2D(uDetail, vDetailUv); diffuseColor.rgb *= 0.5 + detail.r;' : ''}
        diffuseColor.rgb *= vTint;`)
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness${detail ? ' * detail.g' : ''};
        ${hasRoots ? 'roughnessFactor = min(1.0, roughnessFactor * (1.5 - 0.5 * sampledDiffuseColor.a));' : ''}`,
      )
    if (!shelf) return
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', discardOutside)
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        float below = mod(-vInShelf.y, uRow.x);
        float inside = max(0.0, -vInShelf.z);
        float foot = uRow.x - uRow.y - below;
        float isInside = smoothstep(0.0, 6.0, inside);
        float occlusion = mix(0.1, 1.0, exp(-inside / 70.0));
        occlusion *= 1.0 - 0.5 * isInside * exp(-max(0.0, foot) / 14.0);
        occlusion *= 1.0 - 0.55 * isInside * exp(-below / 40.0);
        reflectedLight.indirectDiffuse *= occlusion;
        reflectedLight.indirectSpecular *= occlusion;
        reflectedLight.directDiffuse *= mix(1.0, occlusion, 0.3);`,
      )
  }
  material.customProgramCacheKey = () => `solid-${String(!!detail)}-${String(!!shelf)}-${String(hasRoots)}`
  return material
}

/** The cornice and the base hide the ends of the boards. The ends still cast a shadow, or light comes in over them. */
const HIDDEN_MM = '28.0'

export function createShelfShadow(shelf: ShelfUniforms): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ side: DoubleSide })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shelf)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vHeight;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeight = (modelMatrix * vec4(position, 1.0)).y;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${clip}`)
      .replace('#include <clipping_planes_fragment>', `if (vHeight < uRange.x - ${HIDDEN_MM} || vHeight > uRange.y + ${HIDDEN_MM}) discard;`)
  }
  material.customProgramCacheKey = () => 'shelf-shadow'
  return material
}
