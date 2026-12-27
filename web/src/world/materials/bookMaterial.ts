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
import { tokens } from '../../design/design.ts'
import type { Tokens } from '../../design/schema.ts'
import { CURVE, FAN_MM, JOINT_MM, SILK, type Binding } from '../books/caseGeometry.ts'
import { FRONT_MARKS } from '../books/bookForm.ts'
import { CAN_KIND, canColor, canPars, canVertex } from '../films/canShader.ts'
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
 * A ribbon hangs down from its origin, and it has no depth.
 *
 * The comments of all shaders here are outside of them, because their text goes to each browser.
 */
const dropHidden = /* glsl */ `
  mat4 ofBook = modelMatrix * instanceMatrix;
  vec3 middle = vec3(0.5, 0.5, -0.5) * bookSize;
  float middleY = (ofBook * vec4(middle, 1.0)).y;
  float reach = dot(abs(vec3(ofBook[0].y, ofBook[1].y, ofBook[2].y)), 0.5 * bookSize) + ${SPARE_MM};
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

const glsl = (value: number) => value.toFixed(2)

/** The kinds of parts. All of them have one shader, so the browser compiles only one, see `solidMaterial.ts`. */
const COVER = 0
const PAGES = 1
const RIBBON = 2

/**
 * A ribbon of silk. Its upper end is fixed, and the free part hangs to the floor in each position of the book: the matrix of the book gives the
 * direction. On a lying book, the ribbon lies on the spine and bends down. It ends over its own book: `room` is the space below it. `downInBook` is the way
 * down in the book, and `silkBend` is the angle of the free end from the way to the foot of the book.
 */
const silkVertexPars = /* glsl */ `
  vec3 downInBook() {
    vec3 down = -vec3(instanceMatrix[0].y, instanceMatrix[1].y, instanceMatrix[2].y);
    float size = length(down);
    return size > 1e-4 ? down / size : vec3(0.0, -1.0, 0.0);
  }
  float silkBend(vec3 down, float room, float drop) {
    float most = min(1.5708, 2.0 * room / max(drop, 1.0));
    return clamp(atan(down.x, max(1e-4, -down.y)), -most, most);
  }`

const partVertexPars = /* glsl */ `
  attribute vec4 atlasRect;
  attribute vec4 coverRect;
  attribute vec4 shares;
  uniform int uKind;
  uniform vec2 uTile;
  varying vec4 vCover;
  varying vec4 vShares;
  varying vec3 vInBook;
  varying vec3 vBookSize;
  varying vec4 vAtlas;
  varying vec4 vTraits;
  varying float vPart;
  varying float vAcross;
  varying float vFacing;
  varying vec4 vCan;
  ${silkVertexPars}`

/** The part of the lamp's light that comes back from the things around a book in the hand. */
const BOUNCE = 0.3

/** The widest ribbon on a spine. A thin spine has one of half its thickness. */
const RIBBON_MM = tokens['size.ribbon']

/**
 * The places of a part in its textures, and the form of a ribbon.
 *
 * - `vFacing`: an item that shows its front has the light of the room on its complete side. Below 0, a book lies on its side: its foot isn't on the board,
 *   so the dark corner there goes away.
 * - Cover: on the spine, the texture goes along the curve. The shadow of the ribbon on the spine bends with the ribbon.
 * - Pages: the ones of a paperback are cut straight, and they have glue and no headband.
 * - Ribbon of silk: `vCan` has 1, the way to its cut end, its length, and its number for the threads. The silk is soft: it goes a little from the spine
 *   and back. When the head comes to the reader, it hangs straight down in front of the spine.
 * - Other ribbons: the free end hangs down and swings, and the upper end is fixed in the book.
 */
const partVertex = /* glsl */ `
  vInBook = inBook;
  vBookSize = bookSize;
  vAtlas = atlasRect;
  vCover = coverRect;
  vShares = shares;
  vTraits = traits;
  vPart = part.x;
  vAcross = anchor.x;
  vec3 sideways = (modelMatrix * vec4(instanceMatrix[0].xyz, 0.0)).xyz;
  vFacing = max(0.0, sideways.z / length(sideways));
  if (uKind != ${String(CAN_KIND)}) vFacing -= smoothstep(0.35, 0.95, sideways.y / max(1e-4, length(sideways)));
  vNormalMapUv = vec2(0.0);
  vCan = vec4(0.0);
  if (uKind == ${String(CAN_KIND)}) {
${canVertex}
  } else if (uKind == ${String(CASE_KIND)}) {
${caseVertex}
  } else if (uKind == ${String(COVER)}) {
    vec2 onSurface = part.x < 0.5 ? vec2(part.z * bookSize.x, inBook.y) : vec2(-inBook.z, inBook.y);
    vNormalMapUv = onSurface / uTile + vec2(fract(traits.x * 7.31), fract(traits.x * 3.17)) + part.x * 0.37;
    if (shares.w > 0.0) vCan.x = silkBend(downInBook(), mod(shares.z, 100.0), shares.w);
  } else if (uKind == ${String(PAGES)}) {
    if (traits.y > 0.5 && traits.z < 0.5) {
      inBook.y = clamp(inBook.y, 0.0, bookSize.y);
      inBook.z = min(-anchor.z * bookSize.z, 0.0);
    }
    vec2 onEdge = abs(normal.y) > 0.5 ? vec2(inBook.x, inBook.z) : vec2(abs(normal.x) > 0.5 ? inBook.z : inBook.x, inBook.y);
    vNormalMapUv = onEdge / uTile + fract(traits.x * 5.77);
  } else if (part.y > 1.5) {
    float free = part.z;
    float drop = bookSize.y;
    vCan = vec4(1.0, (1.0 - free) * drop, drop, traits.x);
    vAcross = part.y > ${glsl(SILK.front - 0.5)} && part.y < ${glsl(SILK.front + 0.5)} ? anchor.z : anchor.x;
    float wide = part.y > ${glsl(SILK.front - 0.5)} && part.y < ${glsl(SILK.front + 0.5)} ? bookSize.z : bookSize.x;
    vNormalMapUv = vec2(vAcross * wide, free * drop) / 10.0;
    if (part.y < ${glsl(SILK.head + 0.5)}) {
      vec3 down = downInBook();
      float bend = silkBend(down, 100.0 * bookSize.z, drop) + traits.y * free + 0.13 * (fract(traits.x * 17.3) - 0.5);
      float turn = bend * free;
      float round = abs(bend) < 0.01 ? 0.5 * bend * free * free : (1.0 - cos(turn)) / bend;
      float along = abs(bend) < 0.01 ? free : sin(turn) / bend;
      float side = (anchor.x - 0.5) * bookSize.x;
      inBook.x = 0.5 * bookSize.x + round * drop + side * cos(turn);
      inBook.y = position.y - along * drop + side * sin(turn);
      inBook.z += 0.5 * sin(free * 5.5) * free + free * drop * max(0.0, down.z) + 0.8 * abs(sin(turn)) * (0.5 - anchor.x + 0.5);
    } else if (part.y > ${glsl(SILK.open - 0.5)}) {
      float past = free * drop - bookSize.z * drop;
      float hangs = clamp(past / max(1.0, drop - bookSize.z * drop), 0.0, 1.0);
      inBook.x += 0.5 * (1.0 + sin(free * 5.0 + traits.w)) * min(1.0, free * 6.0) * (1.0 - hangs) + traits.y * hangs * hangs * 34.0;
      inBook.z += 0.35 * (1.0 + sin(free * 11.0)) * (1.0 - hangs) + (past > 0.0 ? -1.9 * (1.0 - exp(-past / 3.0)) + 1.2 * sin(hangs * 4.0) * hangs : 0.0);
    }
  } else {
    float along = min(0.0, anchor.y);
    float bend = pow(-along, max(1.0, traits.x));
    inBook.x += traits.y * bend * min(bookSize.y, 60.0);
    inBook.z += (traits.z * along * along - 0.04 * bookSize.z * sin(along * 5.0)) * min(bookSize.y, 40.0);
  }`

/** `shadeOf` is the soft shadow of a thin thing on a cover: 1 in the open, and less near its box. The light comes from the upper right. */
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
  uniform vec3 uCase;
  uniform vec4 uFrontMarks;
  varying vec3 vInBook;
  varying vec3 vBookSize;
  varying vec4 vAtlas;
  varying vec4 vTraits;
  varying float vPart;
  varying vec4 vCover;
  varying vec4 vShares;
  varying float vAcross;
  varying float vFacing;
  varying vec4 vCan;
  ${readCell}
  ${casePars}
  ${canPars}
  vec3 toLinear(vec3 color) {
    return mix(color / 12.92, pow((color + 0.055) / 1.055, vec3(2.4)), step(0.04045, color));
  }
  float shadeOf(vec2 point, vec2 middle, vec2 halfSize, float soft) {
    vec2 away = abs(point - middle - vec2(-0.5, -0.5) * soft) - halfSize;
    float reach = length(max(away, 0.0)) + min(max(away.x, away.y), 0.0);
    return 1.0 - 0.7 * smoothstep(soft, -0.5 * soft, reach);
  }`

/**
 * The places in the atlases, and the ways to the pixels beside, come before all branches: see `readCell`. `isAtEdge` also has the round ends of the
 * spine (`toEnd`): their triangles are smaller than a pixel, and the card finds wrong ways there too.
 *
 * A book on its shelf has a plain side, so a drawn title comes while the reader sees the cover almost from its edge. Such a title has few pixels, and its
 * soft edges keep their form only with a mix in the tones that the eye sees. The sticker of a can keeps its look.
 *
 * - `letter` is the part of the ink that is a letter, a line, or the label. The panel behind a title is only a tint of the cloth, with its threads.
 * - `bare` is the part without the grain of the texture.
 * - `rubbed` is the wear: the threads at the ends and at the edges are pale, in the color of the book. The corners get the most of it.
 * - `isOutside`: the open book shows the lining of its spine, and the text is only on the outside.
 * - The sticker is paper with round corners, and one corner is loose.
 * - `crease`: a paperback that was read has thin pale lines in its spine.
 * - `place`: the shadow of the ribbon and of the sticker.
 * - The threads of the headband go around its core. When they are thinner than a pixel, the band has the color between both.
 * - The glue of a paperback goes some tenths of a millimeter between the pages.
 * - `leaf`: the leaves of the open book are steps at the edge that opens. Each one has a bright upper edge and a shadow below.
 * - The ribbon of silk has a woven edge on both sides, and very fine threads between. Its cut end lost some threads of its weft, so the warp hangs out in
 *   tufts.
 */
const partColor = /* glsl */ `
  vec4 detail = texture2D(uDetail, vNormalMapUv);
  float rubbed = 0.0;
  float letter = 0.0;
  float foil = 0.0;
  float print = 0.0;
  vec2 dent = vec2(0.0);
  float bare = 0.0;
  if (uKind == ${String(CAN_KIND)}) {
${canColor}
  } else if (uKind == ${String(CASE_KIND)}) {
${caseColor}
  } else if (uKind == ${String(COVER)}) {
    diffuseColor.rgb *= vColor.rgb;
    float toEnd = min(vInBook.y, vBookSize.y - vInBook.y);
    float toSide = vPart < 0.5 ? min(vInBook.x, vBookSize.x - vInBook.x) : vPart < 500.0 ? vBookSize.z + vInBook.z : 99.0;
    if (vPart < 500.0) {
      rubbed = exp(-toEnd / 1.7) * (1.0 + (detail.b - 0.5) * 1.2) + 0.5 * exp(-max(0.0, toSide) / 0.7);
      rubbed = smoothstep(0.3, 1.25, rubbed + (detail.r - 0.5) * 0.7 * rubbed) * vTraits.y * uWear * 1.5;
      float tone = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(tone), 0.3) * 1.2 + 0.05, min(1.0, rubbed));
    }
    diffuseColor.rgb *= 1.0 + (detail.r - 0.5) * uTone;
    bool isOutside = gl_FrontFacing || uKind != ${String(COVER)};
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
    if (vPart < 0.5 && vShares.y > 0.0 && isOutside) {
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
      print = image.a * min(1.0, vShares.x) * (vPart < 1.5 && vShares.x < 1.5 ? smoothstep(0.02, 0.3, vFacing) : 1.0);
      vec3 color = toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0));
      foil = max(foil, print * vTraits.z * (1.0 - smoothstep(0.02, 0.12, distance(color, uGold))));
      vec3 soft = mix(sqrt(diffuseColor.rgb), sqrt(color), print);
      diffuseColor.rgb = vPart > 500.0 && vShares.z == 0.0 ? mix(diffuseColor.rgb, color, print) : soft * soft;
    }
    if (vPart > 500.0) {
      if (vShares.z > 0.0) {
        vec2 inSticker = vec2(-vInBook.z, vInBook.y);
        vec2 fromCorner = abs(inSticker - 0.5 * vBookSize.zy) - 0.5 * vBookSize.zy + vShares.z;
        if (length(max(fromCorner, 0.0)) > vShares.z) discard;
        float loose = smoothstep(5.5, 0.0, distance(inSticker, vec2(vBookSize.z, 0.0)));
        diffuseColor.rgb *= 1.0 + 0.1 * smoothstep(0.0, 0.6, loose) - 0.3 * smoothstep(0.6, 1.0, loose) * 0.5;
      }
    } else {
      if (uCase.z > 0.5 && vPart < 0.5) {
        float across = vInBook.x / vBookSize.x + (detail.b - 0.5) * 0.03;
        float crease = max(1.0 - abs(across - 0.5 - (vTraits.x - 0.5) * 0.3) * vBookSize.x / 0.35, 1.0 - abs(across - 0.16) * vBookSize.x / 0.3);
        float isWorn = smoothstep(0.35, 0.8, vTraits.y) * smoothstep(0.35, 0.6, detail.b);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.15 + 0.035, clamp(crease, 0.0, 1.0) * isWorn * 0.6 * (1.0 - letter));
      }
      float place = mod(vShares.z, 100.0);
      if (vPart < 0.5 && vShares.w > 0.0) {
        float down = vBookSize.y - vInBook.y;
        float round = abs(vCan.x) < 0.01 ? 0.0 : vShares.w / vCan.x;
        float swept = round == 0.0 ? 0.0 : round * (1.0 - sqrt(max(0.0, 1.0 - min(1.0, (down / round) * (down / round)))));
        float ribbon = min(${glsl(RIBBON_MM)}, vBookSize.x * 0.5);
        float ends = abs(vCan.x) < 0.01 ? vShares.w : round * sin(vCan.x);
        diffuseColor.rgb *= shadeOf(vec2(vInBook.x, down), vec2(place + 0.5 * ribbon + swept, 0.5 * ends) + vec2(0.0, 0.9), vec2(0.5 * ribbon, 0.5 * ends), 1.3);
      }
      if (vPart > 0.5 && vPart < 1.5 && vFacing > 0.0 && uFrontMarks.x > 0.0) {
        vec2 onFront = vec2(vInBook.z, vInBook.y);
        float shade = 1.0;
        if (vShares.w > 0.0) shade *= shadeOf(onFront, vec2(-vBookSize.z + uFrontMarks.x, vBookSize.y - 0.5 * vShares.w), vec2(0.5 * uFrontMarks.y, 0.5 * vShares.w), 1.6);
        if (vShares.z >= 100.0) shade *= shadeOf(onFront, vec2(-vBookSize.z + uFrontMarks.x, uFrontMarks.z), vec2(0.5 * uFrontMarks.w), 1.1);
        diffuseColor.rgb *= mix(1.0, shade, max(0.0, vFacing));
      }
    }
  } else if (uKind == ${String(PAGES)}) {
    diffuseColor.rgb *= 0.5 + detail.r;
    float thread = vInBook.x / 1.9;
    float blur = fwidth(thread);
    float isDark = mix(clamp((0.25 - abs(fract(thread) - 0.75)) / max(blur, 0.001) + 0.5, 0.0, 1.0), 0.5, smoothstep(0.3, 0.7, blur));
    if (vTraits.y < 0.5 && vInBook.z > -2.65) {
      diffuseColor.rgb = mix(uBand[0], uBand[1], isDark) * (0.72 + 0.28 * smoothstep(0.0, 0.9, max(vInBook.y - vBookSize.y, -vInBook.y)));
    } else if (vTraits.y > 0.5) {
      diffuseColor.rgb *= mix(vec3(0.82, 0.76, 0.66), vec3(1.0), smoothstep(-0.5, -1.4, vInBook.z));
    }
    if (vTraits.z > 0.5) {
      float toOutside = vInBook.z + vBookSize.z - ${glsl(FAN_MM)};
      float leaf = toOutside / 0.45;
      float sharp = 1.0 - smoothstep(0.4, 1.0, fwidth(leaf));
      float isLeaf = 1.0 - smoothstep(2.2, 2.4, toOutside);
      diffuseColor.rgb *= mix(1.0, (0.58 + 0.42 * smoothstep(0.0, 0.6, 1.0 - fract(leaf))) * (0.8 + 0.09 * clamp(toOutside, 0.0, 2.2)), sharp * isLeaf);
    }
    diffuseColor *= vColor;
  } else if (vCan.x > 0.5) {
    float thread = vAcross * 22.0;
    float own = fract(sin(floor(thread) * 12.9898 + vCan.w * 78.233) * 43758.5453);
    float near = 1.0 - smoothstep(0.3, 0.9, fwidth(thread));
    float cut = 0.4 + 1.3 * own * near + 1.1 * abs(vAcross - 0.45);
    if (vCan.y < cut || (vCan.y < 2.6 && near > 0.5 && fract(thread) > 0.3 + 0.27 * vCan.y)) discard;
    diffuseColor *= vColor;
    float toEdge = min(vAcross, 1.0 - vAcross);
    diffuseColor.rgb *= 0.93 + 0.14 * own * near;
    diffuseColor.rgb *= 1.0 - 0.22 * smoothstep(0.1, 0.07, toEdge) + 0.12 * smoothstep(0.05, 0.0, toEdge);
  } else {
    diffuseColor.rgb *= 0.86 + 0.14 * sin(vAcross * 60.0) * smoothstep(0.3, 0.0, fwidth(vAcross * 9.0)) + 0.1 * step(0.08, vAcross) * step(vAcross, 0.92);
    diffuseColor *= vColor;
  }`

/**
 * The tin of the cans and the metal of the cases reflect the room as the other metals do, see `solidMaterial.ts`: the picture of the light is soft, so a
 * bright reflection gets brighter, and a dark one darker. The brightest light keeps its color and the lines of the brush.
 */
const metalReflection = /* glsl */ `
  #if defined( RE_IndirectSpecular )
    if (uKind >= ${String(CAN_KIND)} && foil > 0.0) {
      const vec3 SEEN = vec3(0.2126, 0.7152, 0.0722);
      float share = dot(radiance, SEEN) / max(1e-4, dot(irradiance, SEEN) * RECIPROCAL_PI);
      share *= max(0.2, 1.0 + (detail.r - 0.5) * 3.0);
      float night = clamp(toneMappingExposure - 1.0, 0.0, 1.0);
      radiance = max(radiance * mix(1.0, clamp(pow(share, 0.75), mix(0.25, 0.6, night), mix(1.8, 4.0, night)), foil), irradiance * RECIPROCAL_PI * 0.45 * foil);
    }
  #endif`
const metalHighlight = /* glsl */ `
  if (uKind >= ${String(CAN_KIND)} && foil > 0.0) {
    float light = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
    float most = mix(0.62, 0.3, clamp(toneMappingExposure - 1.0, 0.0, 1.0));
    if (light > 0.5) outgoingLight *= mix(1.0, (1.0 + (detail.r - 0.5) * 1.4 * smoothstep(0.5, 1.0, light)) * (0.5 + most * (1.0 - exp(-(light - 0.5) / most))) / light, foil);
  }`

/** The side of a can or of a case at the end of a row has no neighbor. It keeps this part of the light of the room, and its form. */
const LEAST_ON_SIDE = '0.62'

/** Only cloth has a sheen. Without this branch, each pixel of the other books computes it for nothing. */
const sheenOnlyOnCloth = ShaderChunk.lights_physical_pars_fragment.replace(
  /#ifdef USE_SHEEN\n(\s*(?:sheenSpecularDirect \+=|float sheenAlbedo)[\s\S]*?)#endif/g,
  '#ifdef USE_SHEEN\nif (max3(material.sheenColor) > 0.0) {\n$1}\n#endif',
)
if (sheenOnlyOnCloth.split('max3(material.sheenColor) > 0.0').length !== 4) throw new Error('three.js computes the sheen in another way: compare `sheenOnlyOnCloth` with its chunk `lights_physical_pars_fragment`.')

/**
 * Gives a part of a book the shader of all parts.
 *
 * - Normals: the stamp presses the grain and the threads flat, so they don't cut the letters. The silk has soft waves along its length. It is almost flat
 *   across, so its gloss is a band over its width and no point of light.
 * - Sheen: the fibers shine, and the ink on them doesn't.
 * - Occlusion: the joint beside the spine is a deep groove, and the curve of the spine turns into the gap between two books. A mark has its own low corner,
 *   and not the one of its item.
 * - Around a book in the hand, the walls and its own pages give the light of the lamp back, so the side that turns away from the lamp keeps its color.
 */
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
    uCase: { value: [0, 0, 0] },
    uFrontMarks: { value: [0, 0, 0, 0] },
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
        } else if (uKind >= ${String(CAN_KIND)}) roughnessFactor = mix(roughness, uFoil.y, foil) * mix(0.7 + 0.3 * detail.g, 1.0, bare);
        else if (uKind == ${String(RIBBON)} && vCan.x > 0.5) roughnessFactor = 0.56;`,
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = foil * uFoil.x;')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        if (uKind != ${String(RIBBON)}) {
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN.xy *= 1.0 - max(foil * (uKind == ${String(CAN_KIND)} ? 0.96 : 0.8), min(1.0, letter * 1.6));
          mapN.xy *= 1.0 - 0.8 * print;
          mapN = mix(mapN, vec3(0.0, 0.0, 1.0), bare);
          mapN.xy *= reliefShare(normal, vViewPosition);
          mapN.xy += dent;
          normal = normalize(tbn * mapN);
        } else if (vCan.x > 0.5) {
          float wave = vNormalMapUv.y * 10.0;
          vec2 slope = vec2((vAcross - 0.5) * 0.1, 0.16 * sin(wave * 0.42 + vCan.w * 6.0) + 0.06 * sin(wave * 1.1 + vAcross * 2.0));
          normal = normalize(tbn * vec3(slope, 1.0));
        }`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `#include <lights_physical_fragment>
        material.sheenColor *= 1.0 - letter;`,
      )
      // The focus is a warm line of light around the spine, and around a front that the reader sees. Light on all of it would change the colors of the cover.
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        if (uKind == ${String(COVER)} && vFocus > 0.5) {
          float toEdge = min(min(vInBook.x, vBookSize.x - vInBook.x), min(vInBook.y, vBookSize.y - vInBook.y));
          float toFrontEdge = min(min(-vInBook.z, vBookSize.z + vInBook.z), min(vInBook.y, vBookSize.y - vInBook.y));
          float onSide = mix(0.0, vPart < 1.5 ? smoothstep(2.4, 1.2, toFrontEdge) : 0.0, smoothstep(0.1, 0.7, vFacing));
          totalEmissiveRadiance += uFocus * (vPart < 0.5 ? smoothstep(2.4, 1.2, toEdge) : onSide);
        } else if (uKind == ${String(CAN_KIND)} && vFocus > 0.5) {
          float toRim = 0.5 * vBookSize.y - length(vec2(vInBook.z + 0.5 * vBookSize.z, vInBook.y - 0.5 * vBookSize.y));
          float onLid = vPart < 1.5 ? smoothstep(2.4, 1.2, toRim) * smoothstep(0.1, 0.7, vFacing) : 0.0;
          totalEmissiveRadiance += uFocus * (vPart < 0.5 ? smoothstep(2.4, 1.2, min(vInBook.x, vBookSize.x - vInBook.x)) : vPart < 3.0 ? onLid : 0.0);
        } else if (uKind == ${String(CASE_KIND)} && vFocus > 0.5) {
          vec2 toFront = min(vInBook.xy, vBookSize.xy - vInBook.xy);
          vec2 toSide = min(vec2(-vInBook.z, vInBook.y), vec2(vBookSize.z + vInBook.z, vBookSize.y - vInBook.y));
          float line = vInBook.z > -4.0 ? smoothstep(3.4, 2.0, min(toFront.x, toFront.y)) : smoothstep(3.4, 2.0, min(toSide.x, toSide.y)) * smoothstep(0.1, 0.7, vFacing);
          totalEmissiveRadiance += uFocus * line;
        }`,
      )
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${metalReflection}`)
      .replace('#include <opaque_fragment>', `${metalHighlight}\n#include <opaque_fragment>`)
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        if (uKind != ${String(RIBBON)}) {
          bool isCover = uKind == ${String(COVER)} || uKind >= ${String(CAN_KIND)};
          float occlusion = vArea > 1.5 ? 1.0 : occlusionInShelf(vec3(vInBook.x, mix(vInBook.y, 0.5 * uSpace, max(0.0, -vFacing)), vInBook.z * (1.0 - max(0.0, vFacing))), uSpace, uKind == ${String(CASE_KIND)} ? step(vInBook.z, -4.0) : isCover ? step(0.5, vPart) : 0.35);
          if (uKind == ${String(COVER)} && vPart > 0.5 && vArea < 1.5) occlusion = max(occlusion, 0.3 * exp(vInBook.z / 160.0));
          if (uKind >= ${String(CAN_KIND)} && vArea < 1.5) occlusion = max(occlusion, ${LEAST_ON_SIDE} * exp(vInBook.z / 400.0));
          float toJoint = -vInBook.z - uCase.x * vBookSize.x - uCase.y;
          if (uKind == ${String(COVER)} && vPart > 0.5 && vPart < 500.0) occlusion *= 1.0 - (uCase.z > 0.5 ? 0.35 : 0.6) * exp(-toJoint * toJoint / (uCase.z > 0.5 ? 0.3 : 2.2));
          if (uKind == ${String(COVER)} && vPart > 500.0 && vArea < 1.5) occlusion = 0.8;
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
          #if NUM_SPOT_LIGHTS > 0
          if (uKind == ${String(COVER)} && vArea > 1.5) {
            IncidentLight beam;
            for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {
              getSpotLightInfo(spotLights[i], geometryPosition, beam);
              reflectedLight.indirectDiffuse += ${glsl(BOUNCE)} * (0.5 - 0.5 * dot(normal, beam.direction)) * beam.color * BRDF_Lambert(material.diffuseColor);
            }
          }
          #endif
        }`,
      )
  }
  material.customProgramCacheKey = () => 'book'
}

/**
 * The material of a cover. The parts of each instance: `bookSize` in millimeters, `atlasRect` for the text of the
 * spine, and `traits` with the place in the texture, the wear, the foil, and the furniture (0 is the bookcase, 1 is
 * the cart, and 2 is free space; 4 more means that the book has the focus, and 8 more that it flies to a hidden board). `coverRect` is the
 * picture on the front cover, and `shares` has the front (0 is none, 1 is a drawn title, and 2 is a real picture), the visible part of the text, and
 * for a book the place of the ribbon on the spine (100 more with a rating) and its length, for their shadows. On a sticker, the third number is the
 * radius of its corners.
 *
 * The book in front of the reader has its own `cover`, but the same program, so opening a book compiles nothing.
 */
export function createCoverMaterial(
  binding: Binding,
  surface: Surface,
  uniforms: BookUniforms,
  tokens: Tokens,
  uCover: IUniform<Texture | null>,
  hasFrontMarks = true,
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
    uCase: { value: [CURVE[binding], JOINT_MM[binding], binding === 'PAPER' ? 1 : 0] },
    uFrontMarks: { value: !hasFrontMarks ? [0, 0, 0, 0] : [FRONT_MARKS.fromEdge + FRONT_MARKS.sticker / 2, FRONT_MARKS.ribbon, FRONT_MARKS.foot + FRONT_MARKS.sticker / 2, FRONT_MARKS.sticker] },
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
 *
 * A ribbon of silk (see `SILK`) takes the way down from the matrix of its book. X of `traits` is the number of its threads. Z of `bookSize` is the
 * space below it on a lying book, in parts of 100 mm, and for the open book the part of the ribbon that lies on the page.
 */
export function createRibbonMaterial(uniforms: BookUniforms, tokens: Tokens): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({ roughness: tokens['material.ribbon.roughness'], side: DoubleSide })
  sharePartShader(material, RIBBON, uniforms, {})
  return material
}
