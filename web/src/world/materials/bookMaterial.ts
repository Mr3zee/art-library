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
import { CURVE, FAN_MM, JOINT_MM, SILK, THIN_BOOK_MM, type Binding } from '../books/caseGeometry.ts'
import { AROUND_HEAD, FRONT_MARKS } from '../books/bookForm.ts'
import { CAN_KIND, canColor, canPars, canVertex } from '../films/canShader.ts'
import { CASE_KIND, CASE_PART, caseColor, casePars, caseVertex } from '../films/travelCaseShader.ts'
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

/** The boards of a thin book are thinner (`thin`), see `boardOf`. */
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
    float thin = part.y < -0.5 ? min(1.0, bookSize.x / ${THIN_BOOK_MM.toFixed(1)}) : 1.0;
    return vec3(
      anchor.x * bookSize.x + position.x * thin,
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
    patchVertex(shader, `${silkForm}\n${silkVertexPars}`, `if (${isHeadSilk}) hangSilk(inBook);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define IS_SHADOW\n${clipPars}`)
      .replace('#include <clipping_planes_fragment>', 'clipToFurniture();')
  }
  material.customProgramCacheKey = () => 'book-shadow'
  return material
}

/** An item that comes out of its shelf has the complete light of the room from this distance on. The light changes on the whole way, and never in one frame. */
const IN_THE_OPEN_MM = 110

/** The light from the room is weak between two boards, deep in the shelf, and between two books. At the free end of a lying book (`isEnd`), it isn't. */
const shelfOcclusion = /* glsl */ `
  float occlusionInShelf(vec3 point, float space, float isSide, float isEnd) {
    float depth = max(0.0, -point.z);
    float foot = 1.0 - 0.6 * exp(-point.y / 5.0) - 0.25 * exp(-point.y / 26.0);
    float head = 1.0 - 0.6 * exp(-(space - point.y) / 34.0);
    float inside = mix(exp(-depth / mix(75.0, 16.0, isSide)), 1.0, isEnd);
    return clamp(foot * head * mix(0.12, 1.0, inside), 0.0, 1.0);
  }`

/**
 * A side that turns away from the reader shows its relief smaller than a pixel, and single threads in the light then look like loose dots on
 * a dark side. So its relief fades. The spines and an open cover look at the reader and keep it.
 */
const relief = /* glsl */ `
  float reliefShare(vec3 normal, vec3 toReader) {
    return clamp((abs(dot(normal, normalize(toReader))) - 0.12) / 0.6, 0.0, 1.0);
  }`

const glsl = (value: number) => value.toFixed(2)

/** The kinds of parts. All of them have one shader, so the browser compiles only one, see `solidMaterial.ts`. */
const COVER = 0
const PAGES = 1
const RIBBON = 2

/** The ribbon over the head of a spine. */
const isHeadSilk = `part.y > ${glsl(SILK.head - 0.5)} && part.y < ${glsl(SILK.head + 0.5)}`

/**
 * A ribbon of silk over the head of a spine. Its upper end is fixed, and the free part hangs to the floor in each position of the book: the matrix
 * of the book gives the direction. On a lying book, it bends down after a short way. Its end lies on what is below: on the edge of the lower book
 * of a stack, or on the board, and it hangs on over the edge of both. `traits.z` is the way from the book to the board, and `traits.x` also has the
 * depth of the edge below, see `ribbonTraits`. On a front, the ribbon hangs in the joint beside the print, so it hangs straight there (`lean`).
 *
 * - `silkBend`: the angle of the free end from the way to the foot of the book. On a spine, no ribbon hangs quite straight.
 * - `layOn`: silk is a little stiff, so it doesn't follow a step of the edge below. It leaves the spine some millimeters above the step, goes over it at a slant,
 *   and the rest hangs down again. The reader looks at the step from its edge, so a flat part would be out of sight, and the ribbon would look cut in two. It
 *   gives how much the silk looks up.
 * - `hangSilk` gives the normal of the silk before its small waves. Silk doesn't bend like a hose: in the bow of a lying book it stands almost on its lower
 *   edge, and its upper edge comes to the reader (`tilt`). When the head comes to the reader, the silk hangs straight down in front of the spine.
 */
const silkVertexPars = /* glsl */ `
  vec3 downInBook() {
    mat4 inWorld = modelMatrix * instanceMatrix;
    vec3 down = -vec3(inWorld[0].y, inWorld[1].y, inWorld[2].y);
    float size = length(down);
    return size > 1e-4 ? down / size : vec3(0.0, -1.0, 0.0);
  }
  float silkBend(vec3 down, float lean) {
    return atan(down.x, max(1e-4, -down.y)) + lean * max(0.0, -down.y);
  }
  float layOn(float edge, float room, inout float fallen, inout float front) {
    float reach = max(0.0, room);
    float down = min(max(0.5, edge), 4.0 + 1.1 * reach);
    float slant = length(vec2(reach, down));
    float way = clamp((fallen - edge + down) / slant, 0.0, 1.0);
    fallen -= way * (slant - down);
    front += reach * way * way * (3.0 - 2.0 * way);
    return reach / slant * 4.0 * way * (1.0 - way);
  }
  vec3 hangSilk(inout vec3 inBook) {
    float free = part.z;
    float drop = bookSize.y;
    float id = fract(traits.x);
    vec3 down = downInBook();
    float still = silkBend(down, silkLean(id) * (1.0 - floor(traits.x / 256.0) / 60.0));
    float bend = still + traits.y * free;
    float bow = silkBow(still, drop);
    float isLying = smoothstep(0.6, 0.98, -down.x);
    float tilt = 0.75 * isLying * smoothstep(0.0, 0.45, free / bow) * (1.0 - smoothstep(0.8, 1.9, free / bow));
    float twist = silkTwist(free, drop, id) * (1.0 - isLying) + tilt;
    float inBow = min(free, bow);
    float turn = bend * inBow / bow;
    float round = abs(bend) < 0.01 ? 0.5 * bend * inBow * inBow / bow : bow * (1.0 - cos(turn)) / bend;
    float along = abs(bend) < 0.01 ? inBow : bow * sin(turn) / bend;
    round += (free - inBow) * sin(bend);
    along += (free - inBow) * cos(bend);
    float side = (anchor.x - 0.5) * bookSize.x * cos(twist);
    inBook.x = 0.5 * bookSize.x + round * drop + side * cos(turn);
    inBook.y = position.y - along * drop + side * sin(turn);
    inBook.z += silkOut(free, drop, id) * (1.0 - 0.5 * isLying) + ((anchor.x - 0.5) * sin(twist) + 0.5 * abs(sin(twist))) * bookSize.x + free * drop * max(0.0, down.z) + 0.8 * abs(sin(turn)) * (0.5 - anchor.x + 0.5);
    if (isLying <= 0.0) return normal;
    vec3 tilted = normal * cos(tilt) - vec3(cos(turn), sin(turn), 0.0) * sin(tilt);
    float below = 100.0 * bookSize.z;
    float ledge = mod(floor(traits.x), 256.0) / 8.0 - 16.0;
    float fallen = -inBook.x;
    float front = inBook.z;
    float flatness = layOn(below - 0.4, ledge - front, fallen, front);
    flatness = max(flatness, layOn(below + traits.z - 0.4, -(modelMatrix * instanceMatrix)[3].z - front, fallen, front));
    inBook.x = mix(inBook.x, -fallen, isLying);
    inBook.z = mix(inBook.z, front, isLying);
    return normalize(mix(tilted, vec3(1.0, 0.0, 0.0), 0.9 * flatness * isLying));
  }`

/**
 * How far the free part of a ribbon on a spine is from the spine, in millimeters: it puffs after the fold, touches the spine, and its end curls to the
 * reader. The light needs its slope, so both shaders have it. `free` goes from 0 at the fold to 1 at the cut end.
 *
 * - `silkTwist`: the angle of the silk around its own length. One edge comes to the reader.
 * - `silkBow`: the part of the free silk that bends. On a lying book it bends in some millimeters, and the rest hangs straight down.
 */
const silkForm = /* glsl */ `
  float silkOut(float free, float drop, float id) {
    float puff = free < 0.72 ? 0.5 - 0.5 * cos(free * 8.7266) : 0.0;
    float curl = smoothstep(0.5, 1.15, free);
    return min(1.0, drop / 18.0) * ((1.8 + 1.2 * fract(id * 31.7)) * puff + (3.0 + 3.0 * fract(id * 11.3)) * curl);
  }
  float silkLean(float id) {
    return 0.34 * (fract(id * 17.3) - 0.5);
  }
  float silkTwist(float free, float drop, float id) {
    float some = fract(id * 23.9) - 0.5;
    return min(1.0, drop / 18.0) * (0.3 * sign(some) + 0.9 * some) * sin(free * 2.7);
  }
  float silkBow(float bend, float drop) {
    return mix(1.0, clamp(7.5 / max(drop, 1.0), 0.0, 1.0), smoothstep(0.3, 1.4, abs(bend)));
  }`

const partVertexPars = /* glsl */ `
  attribute vec4 atlasRect;
  attribute vec4 coverRect;
  attribute vec4 shares;
  uniform int uKind;
  uniform vec2 uTile;
  uniform vec3 uCase;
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
  vec3 silkNormal;
  ${silkForm}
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
 * - Cover: one piece of cloth goes around the book, along the curve of the spine and on over the joint to both sides. A mark has its own paper. `vCan.y` is 1 at
 *   the head and at the foot. The shadow of the ribbon on the spine bends with the ribbon, and `vCan.z` is how far the ribbon is around the head.
 * - Pages: the ones of a paperback are cut straight, and they have glue and no headband.
 * - Ribbon of silk: `vCan` has its kind (1, 2 for one on a spine, 3 for one in the open book), the way to its cut end, its length, and its number for the
 *   threads. In the open book, half of the points are on the short part that hangs, so its bend over the edge of the pages is round.
 * - Other ribbons: the free end hangs down and swings, and the upper end is fixed in the book.
 */
const partVertex = /* glsl */ `
  silkNormal = normal;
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
    float around = part.x > 500.0 ? -inBook.z : part.z * bookSize.x + sign(part.z) * max(0.0, -inBook.z - uCase.x * bookSize.x);
    vNormalMapUv = vec2(around, inBook.y) / uTile + vec2(fract(traits.x * 7.31), fract(traits.x * 3.17));
    vCan.y = abs(normal.y);
    vShares.w = mod(shares.w, 256.0);
    vCan.z = floor(shares.w / 256.0) / 1000.0;
    if (shares.w > 0.0) vCan.x = silkBend(downInBook(), silkLean(traits.x) * (1.0 - vCan.z));
  } else if (uKind == ${String(PAGES)}) {
    if (traits.y > 0.5 && traits.z < 0.5) {
      inBook.y = clamp(inBook.y, 0.0, bookSize.y);
      inBook.z = min(-anchor.z * bookSize.z, 0.0);
    }
    vec2 onEdge = abs(normal.y) > 0.5 ? vec2(inBook.x, inBook.z) : vec2(abs(normal.x) > 0.5 ? inBook.z : inBook.x, inBook.y);
    vNormalMapUv = onEdge / uTile + fract(traits.x * 5.77);
    vCan.y = abs(normal.y);
  } else if (part.y > 1.5) {
    float free = part.z;
    float drop = bookSize.y;
    if (part.y > ${glsl(SILK.open - 0.5)}) {
      free = free < 0.5 ? 2.0 * free * bookSize.z : mix(bookSize.z, 1.0, 2.0 * free - 1.0);
      inBook.y = position.y - free * drop;
    }
    vCan = vec4(part.y > ${glsl(SILK.open - 0.5)} ? 3.0 : 1.0, (1.0 - free) * drop, drop, fract(traits.x));
    vNormalMapUv = vec2(vAcross * bookSize.x, free * drop) / 10.0;
    if (part.y < ${glsl(SILK.head + 0.5)}) {
      vCan.x = 2.0;
      silkNormal = hangSilk(inBook);
    } else if (part.y > ${glsl(SILK.open - 0.5)}) {
      float past = free * drop - bookSize.z * drop;
      float hangs = clamp(past / max(1.0, drop - bookSize.z * drop), 0.0, 1.0);
      inBook.x += 0.5 * (1.0 + sin(free * 5.0 + traits.w)) * min(1.0, free * 6.0) * (1.0 - hangs) + traits.y * hangs * hangs * 34.0;
      inBook.z += 0.35 * (1.0 + sin(free * 11.0)) * (1.0 - hangs) - 1.9 * smoothstep(-1.0, 11.0, past) + 1.2 * sin(hangs * 4.0) * hangs * hangs;
    }
  } else {
    float along = min(0.0, anchor.y);
    float bend = pow(-along, max(1.0, traits.x));
    inBook.x += traits.y * bend * min(bookSize.y, 60.0);
    inBook.z += (traits.z * along * along - 0.04 * bookSize.z * sin(along * 5.0)) * min(bookSize.y, 40.0);
  }`

/**
 * `shadeOf` is the soft shadow of a thin thing on a cover: 1 in the open, and less near its box. The light comes from the upper right.
 *
 * `shadeOfRibbon` is the one of a ribbon of silk. It has the form of the ribbon: where the ribbon is far from the cover, its shadow is further to the side,
 * softer, and less dark. It is always a little beside the ribbon, so the reader sees one shadow along the whole ribbon and no spots. `below` is the way from
 * the middle of the fold at the head to the point. A ribbon that bends (`bend`) is a part of a ring with a straight end.
 */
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
  uniform vec3 uFrontMarks;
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
  ${silkForm}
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
  }
  float shadeOfSilk(float across, float along, vec2 range, float wide, float drop, float id) {
    float free = clamp(along / drop, 0.0, 1.0);
    float gap = silkOut(free, drop, id);
    float soft = 1.0 + 0.2 * gap;
    vec2 away = vec2(abs(across + 0.85 + 0.08 * gap) - 0.5 * wide, max(range.x - along, along - range.y - 0.3 * gap));
    float reach = length(max(away, 0.0)) + min(max(away.x, away.y), 0.0);
    return 1.0 - 0.62 / (1.0 + 0.14 * gap) * smoothstep(soft, -0.5 * soft, reach);
  }
  float shadeOfRibbon(vec2 below, float bend, float wide, float drop, float id) {
    if (abs(bend) < 0.03) return shadeOfSilk(below.x, below.y, vec2(0.0, drop), wide, drop, id);
    float bow = silkBow(bend, drop);
    float round = bow * drop / abs(bend);
    float side = sign(bend);
    vec2 fromMiddle = below - vec2(side * round, 0.0);
    float turned = atan(fromMiddle.y, -side * fromMiddle.x);
    float onRing = shadeOfSilk(side * (round - length(fromMiddle)), turned * round, vec2(0.0, bow * drop + 1.5), wide, drop, id);
    vec2 way = vec2(sin(bend), cos(bend));
    vec2 fromBow = fromMiddle + round * vec2(side * way.y, -abs(way.x));
    float onEnd = shadeOfSilk(dot(fromBow, vec2(way.y, -way.x)), bow * drop + dot(fromBow, way), vec2(bow * drop - 1.5, drop), wide, drop, id);
    return min(onRing, bow < 0.999 ? onEnd : 1.0);
  }`

/**
 * The places in the atlases, and the ways to the pixels beside, come before all branches: see `readCell`. `isAtEdge` also has the round ends of the
 * spine (`toEnd`): their triangles are smaller than a pixel, and the card finds wrong ways there too.
 *
 * A title that the reader sees almost from its edge has few pixels, and its soft edges keep their form only with a mix in the tones that the eye sees.
 * The sticker of a can keeps its look.
 *
 * - `letter` is the part of the ink that is a letter, a line, or the label. The panel behind a title is only a tint of the cloth, with its threads.
 * - `bare` is the part without the grain of the texture.
 * - `rubbed` is the wear: the threads at the ends and at the edges are pale, in the color of the book. The corners get the most of it.
 * - `isOutside`: the open book shows the lining of its spine, and the text is only on the outside.
 * - The sticker is paper with round corners, and one corner is loose. No threads go through it, also on a cloth of its color, see `stickerOf`.
 * - `crease`: a paperback that was read has thin pale lines in its spine.
 * - `place`: the shadow of the ribbon on the spine. The ribbon goes around the head (`around`, in the way of `aroundHead`), and its shadow goes with it from the
 *   spine to the joint of the front.
 * - The threads of the headband go around its core. When they are thinner than a pixel, the band has the color between both.
 * - The glue of a paperback goes some tenths of a millimeter between the pages.
 * - `leaf`: the leaves of the open book are steps at the edge that opens. Each one has a bright upper edge and a shadow below.
 * - The ribbon of silk has a woven edge on both sides, very fine threads between, and fine ribs across. Dyed silk is less loud than its color on a screen. Its
 *   cut end lost some threads of its weft, so the warp hangs out in tufts.
 * - `shadowShare`: the edge of the open book is so near to the ribbon that its shadow would start with the steps of the picture of the shadow. So it starts
 *   softly.
 */
const partColor = /* glsl */ `
  vec4 detail = texture2D(uDetail, vNormalMapUv);
  float shadowShare = 1.0;
  float rubbed = 0.0;
  float letter = 0.0;
  float foil = 0.0;
  float print = 0.0;
  vec2 dent = vec2(0.0);
  float bare = 0.0;
  vec2 spun = vec2(0.0);
  if (uKind == ${String(CAN_KIND)}) {
${canColor}
  } else if (uKind == ${String(CASE_KIND)}) {
${caseColor}
  } else if (uKind == ${String(COVER)}) {
    diffuseColor.rgb *= vColor.rgb;
    float toEnd = min(vInBook.y, vBookSize.y - vInBook.y);
    float toSide = vPart < 0.5 ? min(vInBook.x, vBookSize.x - vInBook.x) : vPart < 500.0 ? min(vBookSize.z + vInBook.z, uCase.z > 0.5 ? -vInBook.z : 99.0) : 99.0;
    if (vPart < 500.0) {
      rubbed = exp(-toEnd / 1.7) * (1.0 + (detail.b - 0.5) * 1.2) + 0.6 * exp(-max(0.0, toSide) / 0.4);
      rubbed = smoothstep(0.3, 1.25, rubbed + (detail.r - 0.5) * 0.7 * rubbed) * vTraits.y * uWear * 1.5;
      float tone = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(tone), 0.12) * 1.3 + 0.02, min(1.0, rubbed));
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
      if (vShares.z >= 100.0) {
        float wide = min(13.0, vBookSize.x - 0.9);
        vec2 inSticker = step(abs(vec2(vInBook.x - 0.5 * vBookSize.x, vInBook.y - 5.5 - 0.5 * min(13.0, wide * 1.3))), 0.5 * vec2(wide, min(13.0, wide * 1.3)));
        letter = max(letter, ink * inSticker.x * inSticker.y);
      }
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
      if (vPart < 1.5 && vShares.w > 0.0) {
        float place = mod(vShares.z, 100.0);
        float ribbon = min(${glsl(RIBBON_MM)}, vBookSize.x * 0.5);
        float onSpine = vBookSize.x - ribbon - place;
        float corner = ${glsl(AROUND_HEAD.corner)} * ribbon;
        float around = vCan.z * (onSpine + corner + ${glsl(AROUND_HEAD.onFront)});
        float isAround = clamp((around - onSpine) / corner, 0.0, 1.0);
        float across = vPart < 0.5 ? vInBook.x - place - min(around, onSpine) : -vInBook.z - uCase.x * vBookSize.x - ${glsl(AROUND_HEAD.onFront)};
        float share = vPart < 0.5 ? 1.0 - 2.0 * isAround : 2.0 * isAround - 1.0;
        if (share > 0.0) diffuseColor.rgb *= mix(1.0, shadeOfRibbon(vec2(across - 0.5 * ribbon, vBookSize.y - vInBook.y), vCan.x, ribbon, vShares.w, vTraits.x), share);
      }
      if (vPart > 0.5 && vPart < 1.5 && uFrontMarks.x > 0.0 && vShares.z >= 100.0) diffuseColor.rgb *= shadeOf(vec2(vInBook.z, vInBook.y), vec2(-vBookSize.z + uFrontMarks.x, uFrontMarks.y), vec2(0.5 * uFrontMarks.z), 1.1);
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
    float rib = (vCan.z - vCan.y) / 0.55;
    diffuseColor.rgb *= 1.0 + 0.1 * sin(rib * 6.2832) * (1.0 - smoothstep(0.2, 0.55, fwidth(rib)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), 0.26);
    if (vCan.x > 2.5) {
      float past = vCan.z * (1.0 - vBookSize.z) - vCan.y;
      shadowShare = past < 0.0 ? 1.0 - smoothstep(-8.0, 0.0, past) : smoothstep(3.0, 18.0, past);
    }
    diffuseColor.rgb *= 1.0 - 0.22 * smoothstep(0.1, 0.07, toEdge) + 0.12 * smoothstep(0.05, 0.0, toEdge);
  } else {
    diffuseColor.rgb *= 0.86 + 0.14 * sin(vAcross * 60.0) * smoothstep(0.3, 0.0, fwidth(vAcross * 9.0)) + 0.1 * step(0.08, vAcross) * step(vAcross, 0.92);
    diffuseColor *= vColor;
  }`

/**
 * The tin of the cans and the metal of the cases reflect the room as the other metals do, see `solidMaterial.ts`: the picture of the light is soft, so a
 * bright reflection gets brighter, and a dark one darker. The brightest light keeps its color and the lines of the brush.
 *
 * Fine lines around an axis (`spun`) reflect the lamp only where they are across the way of its light. So a flat lid has two bright wedges, which turn when
 * the can or the reader moves. Without them, a flat piece of tin has one even tone, as wood or plastic. By night the wedges are weak.
 */
const metalReflection = /* glsl */ `
  #if defined( RE_IndirectSpecular )
    if (uKind >= ${String(CAN_KIND)} && foil > 0.0) {
      const vec3 SEEN = vec3(0.2126, 0.7152, 0.0722);
      float share = dot(radiance, SEEN) / max(1e-4, dot(irradiance, SEEN) * RECIPROCAL_PI);
      share *= max(0.2, 1.0 + (detail.r - 0.5) * 3.0);
      float night = clamp(toneMappingExposure - 1.0, 0.0, 1.0);
      vec3 line = tbn * vec3(spun, 0.0);
      float across = dot(line, normalize(geometryViewDir + normalize((viewMatrix * vec4(0.35, 0.75, 0.55, 0.0)).xyz)));
      float wedge = dot(spun, spun) > 0.5 ? mix(0.55, 1.75, exp(-across * across * 14.0)) * (1.0 + (detail.r - 0.5) * 1.6) : 1.0;
      radiance = max(radiance * mix(1.0, clamp(pow(share, 0.75), mix(0.25, 0.6, night), mix(1.8, 4.0, night)), foil), irradiance * RECIPROCAL_PI * mix(0.9, 0.45, night) * foil);
      // The tin is a light metal by day. By night it is darker than a paper, so the label on the lid keeps its form.
      if (uKind == ${String(CAN_KIND)}) radiance *= mix(1.0, 0.46, night * foil);
      radiance *= mix(1.0, wedge, foil * mix(1.0, 0.25, night));
    }
  #endif`

/**
 * Near the lamp, a pale cover has almost the brightest tone of the picture, and all its threads would have this one tone. So its brightest light is a little
 * weaker, and it keeps the threads. The ink and the sticker have none.
 */
const paleCover = /* glsl */ `
  if (uKind == ${String(COVER)} && vPart < 500.0) {
    float light = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
    const float MOST = 0.32;
    if (light > 0.4) outgoingLight *= mix(1.0, (0.4 + MOST * (1.0 - exp(-(light - 0.4) / MOST))) / light * (1.0 + (detail.r - 0.5) * 1.8 * smoothstep(0.4, 1.0, light)), 1.0 - max(letter, print));
  }`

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

/** The shadows of the lamps count only with `shadowShare`. The chunk has the changes of `smoothShadows` when a material starts, so this can't be a constant. */
function softContact(chunk: string): string {
  const soft = chunk.replace(/\? (getShadow\([^;]*\)) : 1\.0;/g, '? mix(1.0, $1, shadowShare) : 1.0;')
  if (soft === chunk) throw new Error('three.js reads its shadows in another way: compare `softContact` with its chunk `lights_fragment_begin`.')
  return soft
}

/**
 * Gives a part of a book the shader of all parts.
 *
 * - Normals: the stamp presses the grain and the threads flat, so they don't cut the letters. The silk has soft waves along its length. It is almost flat
 *   across, so its gloss is a band over its width and no point of light. The dent of a letter goes on past the gold, over the first threads beside it.
 * - Gloss of a gold letter: its pressed edge is thinner than a pixel, and one pixel of it would shine like a star. So the gloss is as wide as the turn of the
 *   edge, and it goes with the light on the letter. By night, no single pixel is a white dot.
 * - Sheen: the fibers shine, and the ink on them doesn't. A side that turns away has less of it. Otherwise the board has another color than the spine.
 * - Light: the place in the room decides (`isOpen`), and not what the item does. So the light goes over an item while it goes into the shelf. A lying item has
 *   only air or the next item over it, and no neighbor along its cover.
 * - The reader sees a side only where no neighbor covers it, at the end of a row or above a lower book, so the light of the room gets there.
 * - The coated paper of a paperback gives some light of the room back in each color, so a dark side keeps its form: more at a flat angle and at its upper end.
 *   The limit in `ofRoom` is below the darkest cover: a higher one takes the gloss from the covers that need it most.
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
    uFrontMarks: { value: [0, 0, 0] },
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
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = silkNormal;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${clipPars}\n${shelfOcclusion}\n${relief}\n${partFragmentPars}`)
      .replace('#include <clipping_planes_fragment>', 'clipToFurniture();')
      .replace('#include <lights_physical_pars_fragment>', sheenOnlyOnCloth)
      .replace('#include <map_fragment>', partColor)
      .replace('#include <lights_fragment_begin>', softContact(ShaderChunk.lights_fragment_begin))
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
        else if (uKind == ${String(RIBBON)} && vCan.x > 0.5) roughnessFactor = 0.46;`,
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
          float gilded = max(min(1.0, 4.0 * foil), vTraits.z * step(0.0001, dot(dent, dent)));
          if (gilded > 0.0) {
            vec3 toRightSide = dFdx(normal);
            vec3 toUpperSide = dFdy(normal);
            float turn = dot(toRightSide, toRightSide) + dot(toUpperSide, toUpperSide) + 4.0 * dot(dent, dent);
            roughnessFactor = min(1.0, sqrt(roughnessFactor * roughnessFactor + gilded * min(1.0, 8.0 * turn)));
          }
        } else if (vCan.x > 0.5) {
          float wave = vNormalMapUv.y * 10.0;
          vec2 slope = vec2((vAcross - 0.5) * 0.12, 0.16 * sin(wave * 0.42 + vCan.w * 6.0) + 0.06 * sin(wave * 1.1 + vAcross * 2.0));
          if (vCan.x > 1.5 && vCan.x < 2.5) {
            float free = 1.0 - vCan.y / vCan.z;
            float isFree = step(0.001, free);
            slope.x -= isFree * tan(silkTwist(free, vCan.z, vCan.w));
            slope.y = 0.4 * slope.y - isFree * (silkOut(free + 0.02, vCan.z, vCan.w) - silkOut(free - 0.02, vCan.z, vCan.w)) / (0.04 * vCan.z);
          }
          normal = normalize(tbn * vec3(slope, 1.0));
        }`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `#include <lights_physical_fragment>
        material.sheenColor *= (1.0 - letter) * mix(0.25, 1.0, reliefShare(nonPerturbedNormal, vViewPosition));`,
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
      .replace('#include <opaque_fragment>', `${metalHighlight}\n${paleCover}\n#include <opaque_fragment>`)
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        if (uKind != ${String(RIBBON)}) {
          bool isCover = uKind == ${String(COVER)} || uKind >= ${String(CAN_KIND)};
          float isOpen = vArea > 2.5 ? 1.0 : smoothstep(0.0, ${glsl(IN_THE_OPEN_MM)}, vDepth);
          float lies = max(0.0, -vFacing);
          float back = max(vInBook.z * (1.0 - max(0.0, vFacing)), min(0.0, vDepth));
          float isSide = (uKind == ${String(CASE_KIND)} ? step(vInBook.z, -4.0) : isCover ? step(0.5, vPart) : 0.35) * (1.0 - 0.75 * lies);
          float occlusion = occlusionInShelf(vec3(vInBook.x, mix(vInBook.y, 0.5 * uSpace, lies), back), uSpace, isSide, uKind < ${String(RIBBON)} ? 0.8 * lies * vCan.y : 0.0);
          if (uKind == ${String(COVER)} && vPart > 0.5) occlusion = max(occlusion, 0.65 * exp(back / 260.0));
          if (uKind >= ${String(CAN_KIND)}) occlusion = max(occlusion, ${LEAST_ON_SIDE} * exp(back / 400.0));
          occlusion = mix(occlusion, 1.0, isOpen);
          float toJoint = -vInBook.z - uCase.x * vBookSize.x - uCase.y;
          if (uKind == ${String(COVER)} && vPart > 0.5 && vPart < 500.0) occlusion *= 1.0 - (uCase.z > 0.5 ? 0.35 : 0.6) * exp(-toJoint * toJoint / (uCase.z > 0.5 ? 0.3 : 2.2));
          if (uKind == ${String(COVER)} && vPart > 500.0) occlusion = mix(0.8, 1.0, isOpen);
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
          // The lining of a case is matt cloth. While the lid falls, it looks straight into the lamp, and its red must not become pink.
          if (uKind == ${String(CASE_KIND)} && abs(vPart - ${glsl(CASE_PART.lining)}) < 0.5) {
            float lit = max(1e-4, dot(reflectedLight.directDiffuse, vec3(1.0)) / max(1e-4, dot(material.diffuseColor, vec3(1.0))));
            reflectedLight.directDiffuse *= min(lit, 1.2 + 0.2 * max(0.0, lit - 1.2)) / lit;
            reflectedLight.directSpecular *= 0.2;
          }
          if (uKind == ${String(COVER)} && uCase.z > 0.5 && vPart > 0.5 && vPart < 500.0) {
            float flatAngle = 1.0 - abs(dot(nonPerturbedNormal, normalize(vViewPosition)));
            vec3 ofRoom = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.0005));
            float upper = smoothstep(0.0, 1.0, vInBook.y / vBookSize.y);
            reflectedLight.indirectSpecular += ofRoom * (0.08 + 0.18 * flatAngle * flatAngle * flatAngle) * (0.2 + 1.2 * upper) * (0.55 + 0.9 * detail.r) * (1.0 - print);
          }
          if (uKind == ${String(COVER)}) {
            float most = 0.5 * dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.3, 0.6, 0.1));
            float gloss = dot(reflectedLight.directSpecular, vec3(0.3, 0.6, 0.1));
            reflectedLight.directSpecular *= mix(1.0, min(1.0, most / max(gloss, 0.00001)), vTraits.z * min(1.0, 4.0 * max(foil, letter)));
          }
          #if NUM_SPOT_LIGHTS > 0
          if (uKind == ${String(COVER)} && isOpen > 0.0) {
            IncidentLight beam;
            for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {
              getSpotLightInfo(spotLights[i], geometryPosition, beam);
              reflectedLight.indirectDiffuse += isOpen * ${glsl(BOUNCE)} * (0.5 - 0.5 * dot(normal, beam.direction)) * beam.color * BRDF_Lambert(material.diffuseColor);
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
    uTone: { value: 1.2 },
    uWear: { value: tokens['texture.wear.strength'] },
    uCase: { value: [CURVE[binding], JOINT_MM[binding], binding === 'PAPER' ? 1 : 0] },
    uFrontMarks: { value: !hasFrontMarks ? [0, 0, 0] : [FRONT_MARKS.fromEdge + FRONT_MARKS.sticker / 2, FRONT_MARKS.foot + FRONT_MARKS.sticker / 2, FRONT_MARKS.sticker] },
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
