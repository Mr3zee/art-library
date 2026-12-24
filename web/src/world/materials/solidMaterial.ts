import { BackSide, DoubleSide, type Color, MeshDepthMaterial, MeshStandardMaterial, type IUniform, type MeshStandardMaterialParameters, type Texture, type Vector4 } from 'three'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'
import { OWN_LIGHT } from './eye.ts'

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
  /** 1 shows the picture, and 0 leaves the text to the layer over the canvas. */
  uInkShare: IUniform<number>
  /** The left and lower edge and the size of the picture in pixels of the canvas. A width of 0: the picture is on the moving page. */
  uInkPlace: IUniform<Vector4>
  /** A page that is darker than this has a shadow on it, and its text gets darker too. */
  uInkTone: IUniform<number>
  /** The width of a page, and the height of the picture. */
  uInkSize: IUniform<[width: number, height: number]>
}

/** The pages in front of the reader have enough light to read, wherever they are, and they keep some of it when the lamp is off. */
export interface NightUniforms extends Record<string, IUniform> {
  /** From 0 with the lamp to 1 in the full light of the night. */
  uNight: IUniform<number>
  uNightPage: IUniform<Color>
  /** The brightness of a page in the light of the lamp, in parts of its color. It goes to 0 with the lamp. */
  uDayPage: IUniform<number>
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
  /** A paper that the user reads. */
  night?: NightUniforms
  /** The light of the desk falls on it, see `OWN_LIGHT`. */
  isOnDesk?: boolean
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

/** The part of the real light on a page with the lamp off. It keeps the shadows, and the rest is `light.night-page`. */
const LIT_AT_NIGHT = '0.15'

/**
 * The light of the lamp gets weaker with the distance, and the reader holds a page into the light. So a page that has less
 * light than `light.day-page` keeps only this part of the difference: its shadows stay visible, and its words stay readable.
 */
const LESS_BY_DAY = '0.15'

const lightOnPage = /* glsl */ `
  const vec3 PAGE_TONE = vec3(0.2126, 0.7152, 0.0722);
  float lit = max(0.001, dot(outgoingLight, PAGE_TONE) / max(0.001, dot(diffuseColor.rgb, PAGE_TONE)));
  vec3 byDay = outgoingLight * (lit < uDayPage ? mix(uDayPage, lit, ${LESS_BY_DAY}) / lit : 1.0);
  outgoingLight = mix(byDay, outgoingLight * ${LIT_AT_NIGHT} + diffuseColor.rgb * uNightPage, uNight);`

/**
 * The text comes after the light, with the colors of the screen, as the browser draws the layer over the canvas. So the
 * layer and the picture look the same. On a page at rest, each pixel of the picture is one pixel of the canvas.
 */
const inkOnPage = /* glsl */ `
  if (uInkShare > 0.0 && vInkUv.y > 0.0 && vInkUv.y < 1.0) {
    vec4 text = texture2D(uInk, uInkPlace.z > 0.0 ? (gl_FragCoord.xy - uInkPlace.xy) / uInkPlace.zw : vInkUv) * uInkShare;
    float shade = min(1.0, dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / uInkTone);
    gl_FragColor.rgb = text.rgb * shade + gl_FragColor.rgb * (1.0 - text.a);
  }`

/**
 * A material for the geometry of `SolidBuilder`, which has a brightness for each piece. The pieces are closed, so the
 * sides away from the lamp cast the shadow, and a lit side has no pattern of its own shadow. In a shelf, both sides
 * cast it. Otherwise light comes through the corners.
 */
export function createSolidMaterial(
  parameters: MeshStandardMaterialParameters,
  { detail, tile, shelf, hasRoots = false, wear = 0, ink, night, hasPictures = false, isOnDesk = false }: SolidOptions = {},
) {
  const material = new MeshStandardMaterial({ shadowSide: shelf ? DoubleSide : BackSide, ...parameters })
  if (night || isOnDesk) material.defines = { ...material.defines, [OWN_LIGHT]: '' }
  const uniforms = {
    ...(detail ? { uDetail: { value: detail } } : {}),
    uRepeat: { value: tile ? [GRAIN_TILE.length / tile.width, GRAIN_TILE.width / tile.height] : [1, 1] },
    uWear: { value: wear },
    ...shelf,
    ...ink,
    ...night,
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
        ${ink ? 'uniform sampler2D uInk; uniform float uInkShare; uniform vec4 uInkPlace; uniform float uInkTone; varying vec2 vInkUv;' : ''}
        ${night ? 'uniform float uNight; uniform vec3 uNightPage; uniform float uDayPage;' : ''}`,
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
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness${detail ? ' * detail.g' : ''};
        ${hasRoots ? 'roughnessFactor = min(1.0, roughnessFactor * (1.5 - 0.5 * sampledDiffuseColor.a) * (1.0 - 0.25 * worn));' : ''}`,
      )
    if (night) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `${lightOnPage}\n#include <opaque_fragment>`)
    if (ink) shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${inkOnPage}`)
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
  material.customProgramCacheKey = () => `solid-${[!!detail, !!shelf, hasRoots, !!ink, hasPictures, !!night].map(Number).join('')}`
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
