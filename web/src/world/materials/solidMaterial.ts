import { BackSide, DoubleSide, type Color, MeshDepthMaterial, MeshStandardMaterial, type IUniform, type MeshStandardMaterialParameters, type Texture } from 'three'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'

/** The furniture that a piece scrolls in. */
export interface ShelfUniforms extends Record<string, IUniform> {
  /** The visible heights of the room. */
  uRange: IUniform<[bottom: number, top: number]>
  /** The height of a board with its books, and the thickness of the plank. */
  uRow: IUniform<[row: number, plank: number]>
}

/** The text on the pages of the open book. */
export interface InkUniforms extends Record<string, IUniform> {
  uInk: IUniform<Texture | null>
  uInkShare: IUniform<number>
  /** The color of the lamp. The picture takes it out, because the layer with the real text has no light on it. */
  uInkLight: IUniform<Color>
  /** The width of a page, and the height of the picture. */
  uInkSize: IUniform<[width: number, height: number]>
}

interface SolidOptions {
  detail?: Texture
  tile?: { width: number; height: number }
  /** The pieces are in the opening of a shelf: the opening cuts them, and their light is weaker inside. */
  shelf?: ShelfUniforms
  /** The color texture has square roots, which keep the dark tones in 8 bits. */
  hasRoots?: boolean
  /** Worn edges are pale and smooth, from 0 to 1. */
  wear?: number
  ink?: InkUniforms
  /** Each instance shows its own part of the color texture (`pictureRect`). The coordinates go from 0 to 1. */
  hasPictures?: boolean
}

const place = /* glsl */ `
  vec4 inShelf = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    inShelf = instanceMatrix * inShelf;
  #endif`

const clip = /* glsl */ `
  uniform vec2 uRange;
  varying float vHeight;`

const discardOutside = 'if (vHeight < uRange.x || vHeight > uRange.y) discard;'

/**
 * A material for the geometry of `SolidBuilder`, which has a brightness for each piece. The pieces are closed, so the
 * sides away from the lamp cast the shadow, and a lit side has no pattern of its own shadow. In a shelf, both sides
 * cast it. Otherwise light comes through the corners.
 */
export function createSolidMaterial(
  parameters: MeshStandardMaterialParameters,
  { detail, tile, shelf, hasRoots = false, wear = 0, ink, hasPictures = false }: SolidOptions = {},
) {
  const material = new MeshStandardMaterial({ shadowSide: shelf ? DoubleSide : BackSide, ...parameters })
  const uniforms = {
    ...(detail ? { uDetail: { value: detail } } : {}),
    uRepeat: { value: tile ? [GRAIN_TILE.length / tile.width, GRAIN_TILE.width / tile.height] : [1, 1] },
    uWear: { value: wear },
    ...shelf,
    ...ink,
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float tint;
        uniform vec2 uRepeat;
        varying float vTint;
        ${detail ? 'varying vec2 vDetailUv;' : ''}
        ${shelf ? 'varying vec3 vInShelf; varying float vHeight;' : ''}
        ${hasPictures ? 'attribute vec4 pictureRect;' : ''}
        ${ink ? 'attribute vec2 spread; uniform vec2 uInkSize; varying vec2 vInkUv;' : ''}`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vTint = tint;
        vec2 onPiece = uv * uRepeat;
        #ifdef USE_INSTANCING
          // Two pieces of one kind show different parts of the wood.
          onPiece += fract(instanceMatrix[3].xy * vec2(0.0137, 0.0071) + instanceMatrix[3].yx * vec2(0.0031, 0.0297));
        #endif
        #ifdef USE_MAP
          vMapUv = ${hasPictures ? 'pictureRect.xy + uv * pictureRect.zw' : 'onPiece'};
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = onPiece;
        #endif
        ${detail ? 'vDetailUv = onPiece;' : ''}
        ${ink ? 'vInkUv = vec2((spread.x + uInkSize.x) / (2.0 * uInkSize.x), 1.0 - spread.y / uInkSize.y);' : ''}`,
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${shelf ? `${place}\nvInShelf = inShelf.xyz; vHeight = (modelMatrix * inShelf).y;` : ''}`)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vTint;
        uniform float uWear;
        float worn = 0.0;
        ${detail ? 'uniform sampler2D uDetail; varying vec2 vDetailUv;' : ''}
        ${shelf ? `${clip}\nuniform vec2 uRow;\nvarying vec3 vInShelf;` : ''}
        ${ink ? 'uniform sampler2D uInk; uniform float uInkShare; uniform vec3 uInkLight; varying vec2 vInkUv;' : ''}`,
      )
      .replace(
        '#include <map_fragment>',
        `${hasRoots ? 'vec4 sampledDiffuseColor = texture2D(map, vMapUv); diffuseColor.rgb *= sampledDiffuseColor.rgb * sampledDiffuseColor.rgb;' : '#include <map_fragment>'}
        ${detail ? 'vec4 detail = texture2D(uDetail, vDetailUv); diffuseColor.rgb *= 0.5 + detail.r;' : ''}
        diffuseColor.rgb *= vTint;
        ${
          hasRoots
            ? /* glsl */ `
        // The normal turns only on the rounded edges. Hands rub the varnish off there.
        vec3 across = fwidth(vViewPosition);
        float curve = length(fwidth(vNormal)) / max(0.02, length(across));
        worn = smoothstep(0.06, 0.4, curve) * uWear * (0.35 + 0.65 * smoothstep(0.35, 0.75, sampledDiffuseColor.g * 1.4));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.02, worn);`
            : ''
        }
        ${
          ink
            ? /* glsl */ `
        if (uInkShare > 0.0 && vInkUv.y > 0.0 && vInkUv.y < 1.0) {
          vec4 text = texture2D(uInk, vInkUv) * uInkShare;
          vec3 color = text.a > 0.004 ? text.rgb / text.a : vec3(0.0);
          color = mix(color / 12.92, pow((color + 0.055) / 1.055, vec3(2.4)), step(0.04045, color));
          // The browser blends the edges of its letters without the curve of the screen. In linear light, they are thinner.
          float cover = 1.0 - pow(1.0 - text.a, 2.2);
          // The lamp makes the ink brighter and warmer than the text of the layer that takes its place.
          diffuseColor.rgb = mix(diffuseColor.rgb, color * 0.42 / uInkLight, cover);
        }`
            : ''
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness${detail ? ' * detail.g' : ''};
        ${hasRoots ? 'roughnessFactor = min(1.0, roughnessFactor * (1.5 - 0.5 * sampledDiffuseColor.a) * (1.0 - 0.25 * worn));' : ''}`,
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
        float isInside = smoothstep(2.0, 9.0, inside);
        float occlusion = mix(0.17, 1.0, exp(-inside / 80.0));
        occlusion *= 1.0 - 0.5 * isInside * exp(-max(0.0, foot) / 14.0);
        occlusion *= 1.0 - 0.55 * isInside * exp(-below / 40.0);
        reflectedLight.indirectDiffuse *= occlusion;
        reflectedLight.indirectSpecular *= occlusion;
        // Deep in the shelf, the lamp is a small spot between the boards, so its light is weak and has no sharp edge.
        reflectedLight.directDiffuse *= mix(0.16, 1.0, exp(-inside / 85.0));
        reflectedLight.directSpecular *= exp(-inside / 60.0);`,
      )
  }
  material.customProgramCacheKey = () => `solid-${[!!detail, !!shelf, hasRoots, !!ink, hasPictures].map(Number).join('')}`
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
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${place}\nvHeight = (modelMatrix * inShelf).y;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${clip}`)
      .replace('#include <clipping_planes_fragment>', `if (vHeight < uRange.x - ${HIDDEN_MM} || vHeight > uRange.y + ${HIDDEN_MM}) discard;`)
  }
  material.customProgramCacheKey = () => 'shelf-shadow'
  return material
}
