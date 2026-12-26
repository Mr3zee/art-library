import {
  Color,
  DoubleSide,
  MeshDepthMaterial,
  MeshPhysicalMaterial,
  ShaderChunk,
  type IUniform,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { Binding } from '../books/caseGeometry.ts'
import { CAN_KIND, canColor, canVertex } from '../films/canShader.ts'
import { CASE_KIND, caseColor, casePars, caseVertex } from '../films/travelCaseShader.ts'
import { setUniforms } from '../picture/reach.ts'
import { readCell } from './readCell.ts'
import { shareShadow } from './shadows.ts'
import { blank, shareSides } from './solidMaterial.ts'
import type { Surface } from './surfaces.ts'

/** The values that all book materials share. */
export interface BookUniforms extends Record<string, IUniform> {
  /** The texts of the spines. */
  uAtlas: IUniform<Texture | null>
  uAtlasTexel: IUniform<[number, number]>
  /** The visible heights of the bookcase (x, y) and of the cart (z, w). */
  uClip: IUniform<[number, number, number, number]>
  /** The bottom of the open drawer of the card catalog. A book in the drawer isn't visible below it. */
  uDrawer: IUniform<number>
  /** The height of the space between two boards. */
  uSpace: IUniform<number>
  /** The light around the book that has the focus. */
  uFocus: IUniform<Color>
}

const vertexPars = /* glsl */ `
  attribute vec4 anchor;
  attribute vec3 part;
  attribute vec3 bookSize;
  attribute vec4 traits;
  centroid varying float vHeight;
  centroid varying float vDepth;
  varying float vIsCut;
  varying float vArea;
  varying float vFocus;
  vec3 bookPoint() {
    return vec3(
      anchor.x * bookSize.x + position.x,
      anchor.y * bookSize.y + position.y,
      -anchor.z * bookSize.z - anchor.w * bookSize.x + position.z
    );
  }`

/**
 * The part of a book outside of the opening of its furniture isn't visible. A book that flies to a hidden board is in front
 * of the furniture, so it is cut where the reader sees the edge of the opening.
 *
 * At a smooth edge, the middle of a pixel can be outside of the triangle. On a side that the reader sees from its edge, the height there is
 * wrong by many centimeters, and the book shows as a line above the opening. `centroid` reads the height inside of the triangle.
 */
const clipPars = /* glsl */ `
  uniform vec4 uClip;
  uniform float uDrawer;
  centroid varying float vHeight;
  centroid varying float vDepth;
  varying float vIsCut;
  varying float vArea;
  varying float vFocus;
  void clipToFurniture() {
    vec2 range = vArea < 0.5 ? uClip.xy : vArea < 1.5 ? uClip.zw : vec2(vArea < 2.5 ? -1e6 : uDrawer, 1e6);
    float height = vHeight;
    #ifndef IS_SHADOW
      if (vIsCut > 0.5 && vDepth > 0.0) height = cameraPosition.y + (vHeight - cameraPosition.y) * cameraPosition.z / (cameraPosition.z - vDepth);
    #endif
    if (height < range.x || height > range.y) discard;
  }`

/** The raised bands and the headbands stand out of the size of the book. */
const SPARE_MM = '4.0'

const worldHeight = /* glsl */ `
  vec4 inRoom = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  vHeight = inRoom.y;
  vDepth = inRoom.z;
  vArea = mod(traits.w, 4.0);
  vFocus = step(3.5, mod(traits.w, 8.0));
  vIsCut = step(7.5, traits.w);`

/**
 * A book on a hidden board has no pixels, but each of them runs the whole shader before `clipToFurniture` drops it. So all
 * points of such a book go to one place outside of the picture. A book on its way to a hidden board (`vIsCut`) stays.
 */
const dropHidden = /* glsl */ `
  mat4 ofBook = modelMatrix * instanceMatrix;
  vec3 middle = vec3(0.5, 0.5, -0.5) * bookSize;
  float middleY = (ofBook * vec4(middle, 1.0)).y;
  float reach = dot(abs(vec3(ofBook[0].y, ofBook[1].y, ofBook[2].y)), 0.5 * bookSize) + ${SPARE_MM};
  // A ribbon hangs down from its origin, and it has no depth.
  if (bookSize.z <= 1.0) reach += bookSize.y;
  vec2 limits = vArea < 0.5 ? uClip.xy : vArea < 1.5 ? uClip.zw : vec2(-1e6, 1e6);
  if (vIsCut < 0.5 && (middleY + reach < limits.x || middleY - reach > limits.y)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`

function patchVertex(shader: WebGLProgramParametersWithUniforms, pars: string, start: string) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nuniform vec4 uClip;\n${vertexPars}\n${pars}`)
    .replace('#include <uv_vertex>', `#include <uv_vertex>\nvec3 inBook = bookPoint();\n${start}`)
    .replace('#include <begin_vertex>', `vec3 transformed = inBook;\n${worldHeight}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${dropHidden}`)
}

/** The shadow of a book has the same size and the same limits as the book. */
export function createBookShadow(uniforms: BookUniforms): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ side: DoubleSide })
  material.onBeforeCompile = (shader) => {
    shareShadow(shader)
    Object.assign(shader.uniforms, uniforms)
    patchVertex(shader, '', '')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define IS_SHADOW\n${clipPars}`)
      .replace('#include <clipping_planes_fragment>', 'clipToFurniture();')
  }
  material.customProgramCacheKey = () => 'book-shadow'
  return material
}

/** The light from the room is weak between two boards, deep in the shelf, and between two books. */
const shelfOcclusion = /* glsl */ `
  float occlusionInShelf(vec3 point, float space, float isSide) {
    float depth = max(0.0, -point.z);
    float foot = 1.0 - 0.6 * exp(-point.y / 5.0) - 0.25 * exp(-point.y / 26.0);
    float head = 1.0 - 0.6 * exp(-(space - point.y) / 34.0);
    float inside = exp(-depth / mix(75.0, 16.0, isSide));
    return clamp(foot * head * mix(0.12, 1.0, inside), 0.0, 1.0);
  }`

/**
 * A side that turns away from the reader shows its relief smaller than a pixel, and single threads in the light then look like loose dots on
 * a dark side. So its relief fades. The spines and an open cover look at the reader and keep it.
 */
const relief = /* glsl */ `
  float reliefShare(vec3 normal, vec3 toReader) {
    return clamp((abs(dot(normal, normalize(toReader))) - 0.2) / 0.75, 0.0, 1.0);
  }`

/** The kinds of parts. All of them have one shader, so the browser compiles only one, see `solidMaterial.ts`. */
const COVER = 0
const PAGES = 1
const RIBBON = 2

const partVertexPars = /* glsl */ `
  attribute vec4 atlasRect;
  attribute vec4 coverRect;
  attribute vec2 shares;
  uniform int uKind;
  uniform vec2 uTile;
  varying vec4 vCover;
  varying vec2 vShares;
  varying vec3 vInBook;
  varying vec3 vBookSize;
  varying vec4 vAtlas;
  varying vec4 vTraits;
  varying float vPart;
  varying float vAcross;
  varying float vFacing;
  varying vec4 vCan;`

const partVertex = /* glsl */ `
  vInBook = inBook;
  vBookSize = bookSize;
  vAtlas = atlasRect;
  vCover = coverRect;
  vShares = shares;
  vTraits = traits;
  vPart = part.x;
  vAcross = anchor.x;
  // An item that shows its front has the light of the room on its complete side.
  vec3 sideways = (modelMatrix * vec4(instanceMatrix[0].xyz, 0.0)).xyz;
  vFacing = max(0.0, sideways.z / length(sideways));
  vNormalMapUv = vec2(0.0);
  vCan = vec4(0.0);
  if (uKind == ${String(CAN_KIND)}) {
${canVertex}
  } else if (uKind == ${String(CASE_KIND)}) {
${caseVertex}
  } else if (uKind == ${String(COVER)}) {
    // On the spine, the texture goes along the curve.
    vec2 onSurface = part.x < 0.5 ? vec2(part.z * bookSize.x, inBook.y) : vec2(-inBook.z, inBook.y);
    vNormalMapUv = onSurface / uTile + vec2(fract(traits.x * 7.31), fract(traits.x * 3.17)) + part.x * 0.37;
  } else if (uKind == ${String(PAGES)}) {
    vec2 onEdge = abs(normal.y) > 0.5 ? vec2(inBook.x, inBook.z) : vec2(abs(normal.x) > 0.5 ? inBook.z : inBook.x, inBook.y);
    vNormalMapUv = onEdge / uTile + fract(traits.x * 5.77);
  } else {
    // The free end hangs down and swings, and the upper end is fixed in the book.
    float along = min(0.0, anchor.y);
    float bend = pow(-along, max(1.0, traits.x));
    inBook.x += traits.y * bend * min(bookSize.y, 60.0);
    inBook.z += (traits.z * along * along - 0.04 * bookSize.z * sin(along * 5.0)) * min(bookSize.y, 40.0);
  }`

const partFragmentPars = /* glsl */ `
  uniform int uKind;
  uniform sampler2D uAtlas;
  uniform vec2 uAtlasTexel;
  uniform sampler2D uDetail;
  uniform vec2 uFoil;
  uniform float uPrint;
  uniform float uInkRoughness;
  uniform vec3 uGold;
  uniform float uStamp;
  uniform float uTone;
  uniform float uWear;
  uniform float uSpace;
  uniform sampler2D uCover;
  uniform vec3 uFocus;
  uniform vec3 uBand[2];
  varying vec3 vInBook;
  varying vec3 vBookSize;
  varying vec4 vAtlas;
  varying vec4 vTraits;
  varying float vPart;
  varying vec4 vCover;
  varying vec2 vShares;
  varying float vAcross;
  varying float vFacing;
  varying vec4 vCan;
  ${readCell}
  ${casePars}
  vec3 toLinear(vec3 color) {
    return mix(color / 12.92, pow((color + 0.055) / 1.055, vec3(2.4)), step(0.04045, color));
  }`

/**
 * The places in the atlases, and the ways to the pixels beside, come before all branches: see `readCell`. `isAtEdge` also has the round ends of the
 * spine (`toEnd`): their triangles are smaller than a pixel, and the card finds wrong ways there too.
 */
const partColor = /* glsl */ `
  vec4 detail = texture2D(uDetail, vNormalMapUv);
  float rubbed = 0.0;
  // The part of the ink that is a letter, a line, or the label. The panel behind a title is only a tint of the cloth, with its threads.
  float letter = 0.0;
  float foil = 0.0;
  float print = 0.0;
  vec2 dent = vec2(0.0);
  // The part without the grain of the texture.
  float bare = 0.0;
  if (uKind == ${String(CAN_KIND)}) {
${canColor}
  } else if (uKind == ${String(CASE_KIND)}) {
${caseColor}
  } else if (uKind == ${String(COVER)}) {
    diffuseColor.rgb *= vColor.rgb;
    // The edges of a used book are pale and rough.
    float toEnd = min(vInBook.y, vBookSize.y - vInBook.y);
    float toSide = vPart < 0.5 ? min(vInBook.x, vBookSize.x - vInBook.x) : 99.0;
    rubbed = exp(-toEnd / 3.5) + 0.55 * exp(-toSide / 1.4);
    rubbed = smoothstep(0.62, 0.98, detail.b * 0.75 + rubbed * 0.5) * vTraits.y * uWear;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.75 + vec3(0.11, 0.095, 0.075), rubbed);
    diffuseColor.rgb *= 1.0 + (detail.r - 0.5) * uTone;
    float ink = 0.0;
    bool isAtEdge = fwidth(vPart) > 0.001 || toEnd < 1.5;
    vec2 at = vAtlas.xy + clamp(vec2(vInBook.x / vBookSize.x, 1.0 - vInBook.y / vBookSize.y), 0.0, 1.0) * vAtlas.zw;
    vec2 onCover = vCover.xy + clamp(vec2(-vInBook.z / vBookSize.z, 1.0 - vInBook.y / vBookSize.y), 0.0, 1.0) * vCover.zw;
    vec2 toRight = dFdx(at);
    vec2 toTop = dFdy(at);
    vec2 coverToRight = dFdx(onCover);
    vec2 coverToTop = dFdy(onCover);
    bool needsWays = prepareCell(uAtlas, vAtlas, isAtEdge, at, toRight, toTop);
    bool coverNeedsWays = prepareCell(uCover, vCover, isAtEdge, onCover, coverToRight, coverToTop);
    if (vPart < 0.5 && vShares.y > 0.0 && vNormal.z > -2.0) {
      vec4 text = readCell(uAtlas, at, toRight, toTop, needsWays);
      vec3 color = toLinear(text.a > 0.004 ? text.rgb / text.a : vec3(0.0));
      ink = text.a * vShares.y;
      letter = ink * smoothstep(0.32, 0.5, distance(sqrt(color), sqrt(vColor.rgb)));
      foil = ink * vTraits.z * (1.0 - smoothstep(0.02, 0.12, distance(color, uGold)));
      dent = vec2(
        readCell(uAtlas, at + vec2(uAtlasTexel.x, 0.0), toRight, toTop, needsWays).a - readCell(uAtlas, at - vec2(uAtlasTexel.x, 0.0), toRight, toTop, needsWays).a,
        readCell(uAtlas, at - vec2(0.0, uAtlasTexel.y), toRight, toTop, needsWays).a - readCell(uAtlas, at + vec2(0.0, uAtlasTexel.y), toRight, toTop, needsWays).a
      ) * uStamp * vShares.y;
      diffuseColor.rgb = mix(diffuseColor.rgb, color * (1.0 - 0.1 * (0.5 - detail.r)), ink);
    }
    if (((vPart > 0.5 && vPart < 1.5) || vPart > 500.0) && vShares.x > 0.0) {
      vec4 image = readCell(uCover, onCover, coverToRight, coverToTop, coverNeedsWays);
      print = image.a * min(1.0, vShares.x);
      vec3 color = toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0));
      foil = max(foil, print * vTraits.z * (1.0 - smoothstep(0.02, 0.12, distance(color, uGold))));
      diffuseColor.rgb = mix(diffuseColor.rgb, color, print);
    }
  } else if (uKind == ${String(PAGES)}) {
    diffuseColor.rgb *= 0.5 + detail.r;
    // The threads of the headband. When they are thinner than a pixel, the band has the color between both.
    float thread = vInBook.x / 1.9;
    float blur = fwidth(thread);
    float isDark = mix(clamp((0.25 - abs(fract(thread) - 0.75)) / max(blur, 0.001) + 0.5, 0.0, 1.0), 0.5, smoothstep(0.3, 0.7, blur));
    if (vInBook.z > -2.6) diffuseColor.rgb = mix(uBand[0], uBand[1], isDark);
    diffuseColor *= vColor;
  } else {
    diffuseColor.rgb *= 0.86 + 0.14 * sin(vAcross * 60.0) * smoothstep(0.3, 0.0, fwidth(vAcross * 9.0)) + 0.1 * step(0.08, vAcross) * step(vAcross, 0.92);
    diffuseColor *= vColor;
  }`

/** Only cloth has a sheen. Without this branch, each pixel of the other books computes it for nothing. */
const sheenOnlyOnCloth = ShaderChunk.lights_physical_pars_fragment.replace(
  /#ifdef USE_SHEEN\n(\s*(?:sheenSpecularDirect \+=|float sheenAlbedo)[\s\S]*?)#endif/g,
  '#ifdef USE_SHEEN\nif (max3(material.sheenColor) > 0.0) {\n$1}\n#endif',
)
if (sheenOnlyOnCloth.split('max3(material.sheenColor) > 0.0').length !== 4) throw new Error('three.js computes the sheen in another way: compare `sheenOnlyOnCloth` with its chunk `lights_physical_pars_fragment`.')

/** Gives a part of a book the shader of all parts. */
function sharePartShader(material: MeshPhysicalMaterial, kind: number, uniforms: BookUniforms, own: Record<string, IUniform>) {
  const all = {
    uKind: { value: kind },
    uDetail: { value: blank },
    uTile: { value: [1, 1] },
    uFoil: { value: [0, 0] },
    uPrint: { value: 0 },
    uInkRoughness: { value: 0 },
    uGold: { value: new Color() },
    uStamp: { value: 0 },
    uTone: { value: 0 },
    uWear: { value: 0 },
    uCover: { value: null },
    uBand: { value: [new Color(), new Color()] },
    ...uniforms,
    ...own,
  }
  material.normalMap ??= blank
  setUniforms(material, all)
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, all)
    shareSides(shader)
    Object.assign(shader, { sheen: true })
    patchVertex(shader, partVertexPars, partVertex)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${clipPars}\n${shelfOcclusion}\n${relief}\n${partFragmentPars}`)
      .replace('#include <clipping_planes_fragment>', 'clipToFurniture();')
      .replace('#include <lights_physical_pars_fragment>', sheenOnlyOnCloth)
      .replace('#include <map_fragment>', partColor)
      .replace('#include <color_fragment>', '')
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        float roughnessFactor = roughness;
        if (uKind == ${String(COVER)}) {
          roughnessFactor = mix(roughness * detail.g, 1.0, rubbed * 0.5);
          roughnessFactor = mix(roughnessFactor, uInkRoughness, letter);
          roughnessFactor = mix(roughnessFactor, uFoil.y, foil);
          roughnessFactor = mix(roughnessFactor, uPrint, print * (1.0 - foil));
        } else if (uKind >= ${String(CAN_KIND)}) roughnessFactor = mix(roughness, uFoil.y, foil) * mix(0.7 + 0.3 * detail.g, 1.0, bare);`,
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = foil * uFoil.x;')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        if (uKind != ${String(RIBBON)}) {
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          // The stamp presses the grain and the threads flat, so they don't cut the letters.
          mapN.xy *= 1.0 - max(foil * 0.8, min(1.0, letter * 1.6));
          mapN.xy *= 1.0 - 0.8 * print;
          mapN = mix(mapN, vec3(0.0, 0.0, 1.0), bare);
          mapN.xy *= reliefShare(normal, vViewPosition);
          mapN.xy += dent;
          normal = normalize(tbn * mapN);
        }`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `#include <lights_physical_fragment>
        // The fibers shine, and the ink on them doesn't.
        material.sheenColor *= 1.0 - letter;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        // The focus is a warm line of light around the spine.
        if (uKind == ${String(COVER)} && vFocus > 0.5) {
          float toEdge = min(min(vInBook.x, vBookSize.x - vInBook.x), min(vInBook.y, vBookSize.y - vInBook.y));
          // A front that the reader sees has the same line. Light on all of it would change the colors of the cover.
          float toFrontEdge = min(min(-vInBook.z, vBookSize.z + vInBook.z), min(vInBook.y, vBookSize.y - vInBook.y));
          float onSide = mix(0.12, vPart < 1.5 ? smoothstep(2.4, 1.2, toFrontEdge) : 0.0, smoothstep(0.1, 0.7, vFacing));
          totalEmissiveRadiance += uFocus * (vPart < 0.5 ? smoothstep(2.4, 1.2, toEdge) + 0.05 : onSide);
        } else if (uKind == ${String(CAN_KIND)} && vFocus > 0.5) {
          float toRim = 0.5 * vBookSize.y - length(vec2(vInBook.z + 0.5 * vBookSize.z, vInBook.y - 0.5 * vBookSize.y));
          float onLid = mix(0.12, vPart < 1.5 ? smoothstep(2.4, 1.2, toRim) : 0.0, smoothstep(0.1, 0.7, vFacing));
          totalEmissiveRadiance += uFocus * (vPart < 0.5 ? smoothstep(2.4, 1.2, min(vInBook.x, vBookSize.x - vInBook.x)) + 0.05 : onLid);
        } else if (uKind == ${String(CASE_KIND)} && vFocus > 0.5) {
          vec2 toFront = min(vInBook.xy, vBookSize.xy - vInBook.xy);
          vec2 toSide = min(vec2(-vInBook.z, vInBook.y), vec2(vBookSize.z + vInBook.z, vBookSize.y - vInBook.y));
          float line = vInBook.z > -4.0 ? smoothstep(3.4, 2.0, min(toFront.x, toFront.y)) + 0.05 : mix(0.12, smoothstep(3.4, 2.0, min(toSide.x, toSide.y)), smoothstep(0.1, 0.7, vFacing));
          totalEmissiveRadiance += uFocus * line;
        }`,
      )
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        if (uKind != ${String(RIBBON)}) {
          bool isCover = uKind == ${String(COVER)} || uKind >= ${String(CAN_KIND)};
          float occlusion = vArea > 1.5 ? 1.0 : occlusionInShelf(vec3(vInBook.xy, vInBook.z * (1.0 - vFacing)), uSpace, uKind == ${String(CASE_KIND)} ? step(vInBook.z, -4.0) : isCover ? step(0.5, vPart) : 0.35);
          // A mark has its own low corner, and not the one of its item.
          if (uKind == ${String(COVER)} && vPart > 500.0 && vArea < 1.5) occlusion = 0.8;
          // The curve of the spine turns into the gap between two books.
          if (uKind == ${String(COVER)} && vPart < 0.5) {
            float side = abs(vInBook.x / vBookSize.x * 2.0 - 1.0);
            occlusion *= 1.0 - 0.5 * smoothstep(0.62, 1.0, side);
          }
          reflectedLight.indirectDiffuse *= occlusion;
          reflectedLight.indirectSpecular *= occlusion;
          if (isCover) {
            reflectedLight.directDiffuse *= mix(1.0, occlusion, 0.35);
            reflectedLight.directSpecular *= mix(1.0, occlusion, 0.35);
            sheenSpecularIndirect *= occlusion;
          }
        }`,
      )
  }
  material.customProgramCacheKey = () => 'book'
}

/**
 * The material of a cover. The parts of each instance: `bookSize` in millimeters, `atlasRect` for the text of the
 * spine, and `traits` with the place in the texture, the wear, the foil, and the furniture (0 is the bookcase, 1 is
 * the cart, and 2 is free space; 4 more means that the book has the focus, and 8 more that it flies to a hidden board). `coverRect` is the
 * picture on the front cover, and `shares` has the front (0 is none, 1 is a drawn title, and 2 is a real picture) and the visible part of the text.
 *
 * The book in front of the reader has its own `cover`, but the same program, so opening a book compiles nothing.
 */
export function createCoverMaterial(
  binding: Binding,
  surface: Surface,
  uniforms: BookUniforms,
  tokens: Tokens,
  uCover: IUniform<Texture | null>,
): MeshPhysicalMaterial {
  const roughness = {
    CLOTH: tokens['material.cloth.roughness'],
    LEATHER: tokens['material.leather.roughness'],
    PAPER: tokens['material.jacket.roughness'],
  }[binding]
  const material = new MeshPhysicalMaterial({
    roughness,
    metalness: 0,
    normalMap: surface.normal,
    side: DoubleSide,
    shadowSide: DoubleSide,
    specularIntensity: binding === 'PAPER' ? tokens['material.jacket.shine'] : 1,
  })
  if (binding === 'CLOTH' && tokens['material.cloth.sheen'] > 0) {
    material.sheen = tokens['material.cloth.sheen']
    material.sheenRoughness = tokens['material.cloth.sheen-roughness']
    material.sheenColor = new Color(tokens['color.light'])
  }
  const own = {
    uDetail: { value: surface.detail },
    uTile: { value: [surface.tile.width, surface.tile.height] },
    uFoil: { value: [tokens['material.foil.metalness'], tokens['material.foil.roughness']] },
    uPrint: { value: tokens['material.cover.roughness'] },
    uInkRoughness: { value: tokens['material.spine-ink.roughness'] },
    uGold: { value: new Color(tokens['color.ink.gold']) },
    uStamp: { value: tokens['material.stamp-depth'] * (binding === 'PAPER' ? 0.1 : 1) },
    uTone: { value: binding === 'PAPER' ? 0.6 : 1 },
    uWear: { value: tokens['texture.wear.strength'] },
    uCover,
  }
  sharePartShader(material, COVER, uniforms, own)
  return material
}

/**
 * A film can of tin. The color of an instance is the color of the paper band. In `traits`, X is the variation, and Z is the color of the tape as one
 * number (`tapeNumber`), because all attributes are in use.
 */
export function createCanMaterial(surface: Surface, uniforms: BookUniforms, tins: { light: string; dark: string }, uCover: IUniform<Texture | null>): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({ roughness: 0.66, metalness: 0, normalMap: surface.normal, shadowSide: DoubleSide })
  sharePartShader(material, CAN_KIND, uniforms, {
    uDetail: { value: surface.detail },
    uTile: { value: [surface.tile.width, surface.tile.height] },
    uFoil: { value: [0.85, 0.42] },
    uBand: { value: [new Color(tins.light), new Color(tins.dark)] },
    uCover,
  })
  return material
}

/** The travel case of a series. The color of an instance is the color of the paper on its front, and `traits` has the same numbers as for a can. */
export function createTravelCaseMaterial(surface: Surface, uniforms: BookUniforms, colors: { leather: string; metal: string }, uCover: IUniform<Texture | null>): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({ roughness: 0.72, metalness: 0, normalMap: surface.normal, shadowSide: DoubleSide })
  sharePartShader(material, CASE_KIND, uniforms, {
    uDetail: { value: surface.detail },
    uTile: { value: [surface.tile.width, surface.tile.height] },
    uFoil: { value: [0.88, 0.27] },
    uBand: { value: [new Color(colors.leather), new Color(colors.metal)] },
    uCover,
  })
  return material
}

/** The cut edges of the pages, with a headband at the spine. */
export function createPagesMaterial(surface: Surface, uniforms: BookUniforms, tokens: Tokens): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({
    color: tokens['color.pages.base'],
    roughness: tokens['material.pages.roughness'],
    normalMap: surface.normal,
    shadowSide: DoubleSide,
  })
  const own = {
    uDetail: { value: surface.detail },
    uTile: { value: [surface.tile.width, surface.tile.height] },
    uBand: { value: [new Color(tokens['color.headband.light']), new Color(tokens['color.headband.dark'])] },
  }
  sharePartShader(material, PAGES, uniforms, own)
  return material
}

/**
 * The status ribbon. In `traits`, X is the stiffness, Y is the swing to the side, and Z is the swing to the front. A
 * ribbon has no depth, so Z of `bookSize` is its curl: 1 for a ribbon that hangs free, and 0 for one that lies on a page.
 */
export function createRibbonMaterial(uniforms: BookUniforms, tokens: Tokens): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({ roughness: tokens['material.ribbon.roughness'], side: DoubleSide })
  sharePartShader(material, RIBBON, uniforms, {})
  return material
}
