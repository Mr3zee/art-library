import { BackSide, Color, DataTexture, DoubleSide, MeshDepthMaterial, MeshStandardMaterial, Vector4, type IUniform, type MeshStandardMaterialParameters, type Texture, type WebGLProgramParametersWithUniforms } from 'three'
import { GRAIN_OF_ROUND } from '../objects/roundness.ts'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'
import { setReach, setUniforms } from '../picture/reach.ts'
import { shareShadow } from './shadows.ts'
import { PATINA_DARK } from './surfaces.ts'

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
  /** A paper that the user reads, or a thing that belongs to it, such as the cover of the address book. It never gets much brighter than its color, see `MOST_BY_DAY`. */
  night?: NightUniforms
  /**
   * Only the opaque parts of the color texture are paper, and only they get the light of `night`. The other parts have the color of a paint, and the ones with
   * an opacity below `BARE_ALPHA` are bare metal.
   */
  isPaperOpaque?: boolean
  /**
   * With `isPaperOpaque`: how much of the light of the night on a page the papers with the full opacity get, from 0 to 1. They go to the hand and back. The
   * other papers of the picture stay in the room, and their opacity tells their part, see `CARD_ALPHA`.
   */
  inHand?: IUniform<number>
  /** The light of the desk falls on it, see `uOwnLight` in `eye.ts`. */
  isOnDesk?: boolean
  /** Each instance shows its own part of the color texture (`pictureRect`). The coordinates go from 0 to 1. */
  hasPictures?: boolean
  /** The color texture is a picture of an item. Its colors are the ones of the screen, because the shader of the items reads it too. */
  hasScreenColors?: boolean
  /** The geometry has a brightness for each piece. */
  isTinted?: boolean
  /** In front of this depth of the room, the material isn't visible. */
  end?: IUniform<number>
  /** Polished metal: it shows the room with hard light and deep darkness, and its edges are worn. */
  isMetal?: boolean
  /** The glow gets weaker from the start of a turned piece to this way along its profile, in millimeters: the inner side of a lamp shade. */
  glowEnd?: number
  /** Felt: short fibers without a weave. They make the tone uneven, and their ends catch the light at the outline. From 0 to 1, and it needs `detail`. */
  nap?: number
  /** The dirt in the grooves and in the knots of a wood is brown and not gray, from 0 to 1. */
  dirt?: number
  /** A sheet with folds: how much of the light changes with the angle of its creases, from 0 to 1. `lightOnPage` makes the light on a page even, also there. */
  folds?: number
  /**
   * By night, a side of a thing that looks away from the window gets so many times the weak light that falls on its front. It comes back from the papers and
   * the covers around it. Without it, a thing that shows only such a side is black, for example a grip that points to the reader.
   */
  lightBack?: number
  /** The bright parts of the picture stand out from the ground by so many millimeters: letters of enamel. Below 0, they are deeper: metal below its paint. */
  raised?: number
}

/** The height for the clip of the opening. A thing in front of the furniture is never cut, see `IN_FRONT_MM`, so it has the height of the middle. */
const heightInOpening = 'inFront > 0.5 ? 0.5 * (uRange.x + uRange.y)'

/** The opacity of bare metal in a picture that has paint, paper, and metal, see `isPaperOpaque`. */
export const BARE_ALPHA = 0.7

const place = /* glsl */ `
  vec4 inShelf = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    inShelf = instanceMatrix * inShelf;
  #endif`

const clip = /* glsl */ `
  uniform vec2 uRange;
  varying float vHeight;`

/** The part of the real light on a page with the lamp off. It keeps the shadows, and the rest is `light.night-page`. */
const LIT_AT_NIGHT = '0.15'

/**
 * The light of the lamp gets weaker with the distance, and the reader holds a page into the light. So a page that has less
 * light than `light.day-page` keeps only this part of the difference: its shadows stay visible, and its words stay readable.
 */
const LESS_BY_DAY = '0.15'
/** A page that passes near the bulb gets more light than its paper can give back. Without this limit, its folds and its edges are lost in one flat white. */
const MOST_BY_DAY = 1

/** Leather, wood, and enamel keep their highlights: this is more light than each of them gets. */
const NO_LIMIT = 1e6

/** The light comes from the lamp by day, and from the window by night. Both are to the front of a page, and it looks to the reader. */
const TO_LAMP = 'vec2(0.45, 0.75)'
const TO_WINDOW = 'vec2(-0.65, 0.6)'

const lightOnPage = /* glsl */ `
  const vec3 PAGE_TONE = vec3(0.2126, 0.7152, 0.0722);
  float lit = max(0.001, dot(outgoingLight, PAGE_TONE) / max(0.001, dot(diffuseColor.rgb, PAGE_TONE)));
  vec3 byDay = outgoingLight * (lit < uDayPage ? mix(uDayPage, lit, ${LESS_BY_DAY}) / lit : lit > uMostByDay ? mix(uMostByDay, lit, ${LESS_BY_DAY}) / lit : 1.0);
  float isPaper = uIsPaperOpaque ? smoothstep(0.82, 0.86, sampledDiffuseColor.a) : 1.0;
  float pageLight = uIsPaperOpaque ? smoothstep(0.85, 0.98, sampledDiffuseColor.a) * mix(1.0, uInHand, smoothstep(0.96, 0.98, sampledDiffuseColor.a)) : 1.0;
  vec3 onPage = mix(byDay, outgoingLight * ${LIT_AT_NIGHT} + diffuseColor.rgb * uNightPage * pageLight, uNight);
  outgoingLight = mix(outgoingLight, onPage, isPaper);
  #ifdef TONE_MAPPING
    if (uIsPaperOpaque) ownShare = isPaper;
  #endif
  // A flat part has no slope, so only a crease changes.
  outgoingLight *= 1.0 + uFolds * dot(normalize(vNormal).xy, mix(${TO_LAMP}, ${TO_WINDOW}, uNight));`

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
 * `centroid` reads the brightness inside of the triangle. At a smooth edge, the middle of a pixel can be outside of it, and a thin triangle, for example
 * in a knot of the floor, then shows a light mark.
 */
const vertexPars = (hasColors: boolean) => /* glsl */ `
  attribute float tint;
  attribute vec4 pictureRect;
  attribute float inFront;
  uniform vec2 uRange;
  attribute vec2 spread;
  ${hasColors ? 'attribute vec3 instanceColor;' : ''}
  uniform vec2 uRepeat;
  uniform bool uIsTinted;
  uniform bool uHasPictures;
  uniform vec2 uInkSize;
  centroid varying vec3 vTint;
  varying vec3 vInShelf;
  varying vec2 vInkUv;
  varying float vHeight;
  varying float vFront;`

const vertexUv = (hasColors: boolean) => /* glsl */ `
  vTint = vec3(uIsTinted ? tint : 1.0)${hasColors ? ' * instanceColor' : ''};
  // The texture coordinates of a picture go from 0 to 1, so a sheet with a picture has the size of its grain in the attribute "spread".
  vec2 onPiece = (uHasPictures && spread.x > 0.0 ? spread : uv) * uRepeat;
  #ifdef USE_INSTANCING
    // Two pieces of one kind show different parts of the wood.
    onPiece += fract(instanceMatrix[3].xy * vec2(0.0137, 0.0071) + instanceMatrix[3].yx * vec2(0.0031, 0.0297));
  #endif
  vMapUv = uHasPictures ? pictureRect.xy + uv * pictureRect.zw : onPiece;
  vNormalMapUv = onPiece;
  vInkUv = vec2((spread.x + uInkSize.x) / (2.0 * uInkSize.x), 1.0 - spread.y / uInkSize.y);`

const vertexPlace = /* glsl */ `
  ${place}
  vInShelf = inShelf.xyz;
  vec4 inRoom = modelMatrix * inShelf;
  vHeight = ${heightInOpening} : inRoom.y;
  vFront = inRoom.z;`

const fragmentPars = /* glsl */ `
  ${clip}
  centroid varying vec3 vTint;
  varying vec3 vInShelf;
  varying vec2 vInkUv;
  varying float vFront;
  uniform bool uIsInShelf;
  uniform bool uHasRoots;
  uniform bool uHasDetail;
  uniform bool uHasRelief;
  uniform sampler2D uDetail;
  uniform sampler2D uInk;
  uniform vec2 uRow;
  uniform float uEnd;
  uniform float uWear;
  uniform bool uIsMetal;
  uniform bool uIsPaperOpaque;
  uniform float uInHand;
  uniform bool uHasScreenColors;
  uniform float uGlowEnd;
  uniform float uNap;
  uniform float uDirt;
  uniform float uLightBack;
  uniform bool uHasFibers;
  uniform float uFolds;
  uniform float uRaised;
  uniform float uInkShare;
  uniform vec4 uInkPlace;
  uniform float uInkTone;
  uniform float uNight;
  uniform vec3 uNightPage;
  uniform float uDayPage;
  uniform float uMostByDay;
  const float NIGHT_SHEEN = 0.3;
  float worn = 0.0;
  /** 1 on an edge that cuts the fibers of the wood. */
  float cut = 0.0;
  float bareCut = 0.0;
  float scratch = 0.0;
  /** The brightness of the vertex, but softer in a joint of the floor that is far away. */
  vec3 ownTint = vec3(1.0);`

/**
 * The thin line between the ends of two boards, see `JOINT_SHADE` in `floorBoard.ts`. When it is thinner than a pixel, it breaks into dashes. So from the
 * first to the second size of a pixel in millimeters, it gets nearly as bright as the worn wood beside it, and only that wide soft line stays.
 */
const JOINT = { from: 0.35, to: 0.8, brighter: 3.6 }

const discardOutside = 'if (vFront > uEnd || (uIsInShelf && (vHeight < uRange.x || vHeight > uRange.y))) discard;'

/**
 * The tone of a thing without a detail texture is neutral. The normal turns only on the rounded edges: there, hands and cloths polish a metal, and
 * the tarnish stays on its faces. On wood, hands rub the varnish off.
 */
const color = /* glsl */ `
  vec4 sampledDiffuseColor = texture2D(map, vMapUv);
  if (uHasScreenColors) sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb / 12.92, pow((sampledDiffuseColor.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, sampledDiffuseColor.rgb));
  vec4 detail = uHasDetail ? texture2D(uDetail, vNormalMapUv) : vec4(0.5, 1.0, 0.0, 0.0);
  diffuseColor.rgb *= sampledDiffuseColor.rgb * (uHasRoots ? sampledDiffuseColor.rgb : vec3(1.0));
  ownTint = vTint;
  if (uDirt > 0.0) {
    // The size of a pixel at this distance. The slope of the face doesn't count.
    float pixel = max(1e-4, abs(dFdx(vViewPosition.x / vViewPosition.z) * vViewPosition.z));
    float isJoint = 1.0 - step(1e-4, length(fwidth(vNormalMapUv)) / pixel);
    ownTint *= mix(1.0, ${JOINT.brighter.toFixed(1)}, isJoint * smoothstep(${JOINT.from.toFixed(2)}, ${JOINT.to.toFixed(2)}, pixel));
  }
  diffuseColor.rgb *= (0.5 + detail.r) * ownTint;
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.12, 0.88, 0.62), uDirt * (1.0 - min(1.0, ownTint.r)));
  float curve = uHasRoots || uIsMetal ? length(fwidth(vNormal)) / max(0.02, length(fwidth(vViewPosition))) : 0.0;
  if (uIsMetal) {
    if (uHasDetail) {
      vec4 wide = texture2D(uDetail, vNormalMapUv, 3.0);
      scratch = detail.r - wide.r + (detail.b - wide.b) * ${PATINA_DARK.toFixed(2)};
    }
    worn = smoothstep(0.25, 1.4, curve);
    diffuseColor.rgb *= 1.0 + 0.28 * worn;
  }
  if (uHasRoots) {
    // Along an edge at the end of a board, each fiber is cut. There, hands rub all of them evenly and less: with the tone of the fibers, the edge would look like a row of beads.
    vec2 alongGrain = vec2(dFdx(vMapUv.x), dFdy(vMapUv.x));
    cut = smoothstep(0.5, 0.9, length(dFdx(vNormal) * alongGrain.x + dFdy(vNormal) * alongGrain.y) / max(1e-9, length(alongGrain) * length(vec2(length(dFdx(vNormal)), length(dFdy(vNormal))))));
    worn = smoothstep(0.06, 0.4, curve) * uWear * mix(0.35 + 0.65 * smoothstep(0.35, 0.75, sampledDiffuseColor.g * 1.4), 0.12, cut);
    // Paint covers the fibers, so its brush strokes go on over the edge.
    bareCut = uHasFibers ? cut : 0.0;
    // The cut fibers have nearly one tone. Otherwise each of them ends as its own tooth where the edge turns out of the light.
    vec3 even = texture2D(map, vMapUv, 6.0).rgb / max(vec3(0.05), sampledDiffuseColor.rgb);
    diffuseColor.rgb *= mix(vec3(1.0), even * even * (1.0 / (0.5 + detail.r)), 0.8 * bareCut);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.02, worn);
  }
  // Fine fibers, and thin and thick places in the felt.
  if (uNap > 0.0) diffuseColor.rgb *= max(0.3, 1.0 + uNap * (3.4 * (detail.r - 0.5) + 1.8 * (texture2D(uDetail, vNormalMapUv * 0.31).r - 0.5)));`

const roughness = /* glsl */ `
  float roughnessFactor = roughness * detail.g;
  if (uHasRoots) roughnessFactor = min(1.0, roughnessFactor * (1.5 - 0.5 * sampledDiffuseColor.a) * (1.0 - 0.25 * worn));
  // Cut fibers drink the varnish, so they shine less.
  if (uHasRoots) roughnessFactor = mix(roughnessFactor, 1.0, 0.75 * cut);
  if (uIsMetal) roughnessFactor *= 1.0 - 0.3 * worn;
  float isBare = uIsPaperOpaque ? smoothstep(${BARE_ALPHA.toFixed(2)}, ${(BARE_ALPHA - 0.1).toFixed(2)}, sampledDiffuseColor.a) : 0.0;
  roughnessFactor = mix(roughnessFactor, 0.42, isBare);`

const relief = /* glsl */ `
  if (uHasRelief) {
    vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
    mapN.xy *= normalScale * (1.0 - bareCut);
    normal = normalize(tbn * mapN);
  }
  if (uIsPaperOpaque) metalnessFactor = mix(metalnessFactor, 0.3, isBare);
  if (uRaised != 0.0 && !(uIsPaperOpaque && sampledDiffuseColor.a > 0.85)) {
    // The slope of the picture, as three.js computes it for a bump map.
    float toneHere = dot(sampledDiffuseColor.rgb, vec3(0.3333));
    vec2 slope = uRaised * (vec2(dot(texture2D(map, vMapUv + dFdx(vMapUv)).rgb, vec3(0.3333)), dot(texture2D(map, vMapUv + dFdy(vMapUv)).rgb, vec3(0.3333))) - toneHere);
    vec3 toRight = dFdx(-vViewPosition);
    vec3 toTop = dFdy(-vViewPosition);
    vec3 across = cross(toTop, normal);
    vec3 up = cross(normal, toRight);
    float area = dot(toRight, across);
    normal = normalize(abs(area) * normal - sign(area) * (slope.x * across + slope.y * up));
  }`

/** No light gets into a groove, so it doesn't shine. Otherwise the varnish on the pores there gives short white lines in the dark joint between two boards. */
const occlusion = /* glsl */ `
  if (uHasRoots) {
    float open = smoothstep(0.1, 0.8, ownTint.r);
    reflectedLight.directSpecular *= open;
    reflectedLight.indirectSpecular *= open;
  }
  if (uIsInShelf) {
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
    reflectedLight.directSpecular *= exp(-inside / 60.0);
  }`

/** The white inner side of a shade is brightest beside the bulb, and it never gets one flat white: its form stays visible. */
const glow = /* glsl */ `
  if (uGlowEnd > 0.0) {
    float most = mix(1.0, 0.42, smoothstep(0.0, uGlowEnd, vMapUv.y * ${(1 / GRAIN_OF_ROUND.across).toFixed(1)}));
    outgoingLight *= min(1.0, most / max(0.001, dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722))));
  }`

/**
 * The picture of the light around the furniture is soft, so a metal would show one even tone, like soap. A real metal shows each lamp hard and the
 * dark room between them. So a reflection that is brighter than the mean light gets brighter, and a darker one gets darker.
 * The scratches of the brush break a wide reflection into fine lines. `scratch` has only these lines, without the spots of the tarnish: strong spots
 * would look like the figure of wood on a wide sheet, and on a long rail they would show where the picture of the brass starts again.
 */
const reflection = /* glsl */ `
  #if defined( RE_IndirectSpecular )
    if (uIsMetal) {
      const vec3 SEEN = vec3(0.2126, 0.7152, 0.0722);
      float share = dot(radiance, SEEN) / max(1e-4, dot(irradiance, SEEN) * RECIPROCAL_PI);
      share *= max(0.2, 1.0 + scratch * 5.0);
      float night = clamp(toneMappingExposure - 1.0, 0.0, 1.0) * (1.0 - uOwnLight);
      radiance *= clamp(pow(share, 0.75), mix(0.25, 0.6, night), mix(1.8, 4.0, night));
    }
  #endif`

/**
 * The brightest light on a metal keeps its color and the lines of the brush, and never becomes a white patch. In the night, a reflection stays darker than a
 * thing that glows, see `eye.ts`, or a part of it would shine in full color.
 */
const highlight = /* glsl */ `
  if (uIsMetal) {
    float light = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
    float most = mix(0.62, 0.3, clamp(toneMappingExposure - 1.0, 0.0, 1.0) * (1.0 - uOwnLight));
    if (light > 0.5) {
      float brushed = 1.0 + scratch * 2.4 * smoothstep(0.5, 1.0, light);
      outgoingLight *= brushed * (0.5 + most * (1.0 - exp(-(light - 0.5) / most))) / light;
    }
  }`

/** The ends of the fibers stand around the outline of a felt, and the light goes through them. */
const fuzz = /* glsl */ `
  if (uNap > 0.0) outgoingLight *= 1.0 + uNap * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);`

/**
 * By night, the varnish of a dark floor shows a little of the pale window light on the walls. So its boards, their joints, and the edge of the opening keep
 * their form. A pale floor doesn't need it. `ownTint` keeps the joints and the knots dark.
 */
const varnish = /* glsl */ `
  #ifdef USE_ENVMAP
    if (uLightBack > 0.0) {
      float night = clamp(toneMappingExposure - 1.0, 0.0, 1.0);
      outgoingLight += uLightBack * night * (1.0 - max(0.0, normal.z)) * diffuseColor.rgb * getIBLIrradiance(vec3(0.0, 0.0, 1.0)) * RECIPROCAL_PI;
    }
    if (uDirt > 0.0) {
      float night = clamp(toneMappingExposure - 1.0, 0.0, 1.0) * (1.0 - uOwnLight);
      float isDark = smoothstep(0.32, 0.1, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
      vec3 pale = getIBLIrradiance(normal) * RECIPROCAL_PI;
      pale = mix(vec3(dot(pale, vec3(0.2126, 0.7152, 0.0722))), pale, 0.4);
      outgoingLight += uDirt * night * isDark * NIGHT_SHEEN * smoothstep(0.1, 0.75, ownTint.r) * (0.3 + 0.7 * ownTint.r * ownTint.r) * (0.3 + 1.4 * sampledDiffuseColor.g) * pale;
    }
  #endif`

/** A material without its own picture reads this one, so all solid things have the same shader. */
export const blank = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
blank.needsUpdate = true

/** Takes the own picture of a material from the graphics card. Before its first picture, the material has the one that all plain materials share, and that one stays. */
export function dropPicture({ map }: MeshStandardMaterial) {
  if (map !== blank) map?.dispose()
}

/** All things are in front of this depth of the room. */
export const NO_END = 1e6

/**
 * The browser compiles a shader one time for each different source. In Firefox, one costs 100 to 500 ms at the first visit. The two sides of a
 * thing differ only in the state of the graphics card: on a thing with one visible side, `faceDirection` is always 1.
 */
export function shareSides(shader: WebGLProgramParametersWithUniforms) {
  Object.assign(shader, { doubleSided: true, flipSided: false })
}

/**
 * A material for the geometry of `SolidBuilder`, which has a brightness for each piece. The pieces are closed, so the
 * sides away from the lamp cast the shadow, and a lit side has no pattern of its own shadow. In a shelf, both sides
 * cast it. Otherwise light comes through the corners.
 *
 * All solid things have one shader. The options are uniforms, so a new combination of them compiles nothing.
 */
export function createSolidMaterial(
  parameters: MeshStandardMaterialParameters,
  { detail, tile, shelf, hasRoots = false, wear = 0, ink, night, hasPictures = false, hasScreenColors = false, isOnDesk = false, isTinted = true, isPaperOpaque = false, inHand, end, isMetal = false, glowEnd = 0, nap = 0, dirt = 0, lightBack = 0, raised = 0, folds = 0 }: SolidOptions = {},
) {
  const material = new MeshStandardMaterial({ shadowSide: shelf ? DoubleSide : BackSide, ...parameters, map: parameters.map ?? blank, normalMap: parameters.normalMap ?? blank })
  const uniforms: Record<string, IUniform> = {
    uDetail: { value: detail ?? null },
    uHasDetail: { value: !!detail },
    uHasRelief: { value: !!parameters.normalMap },
    uHasRoots: { value: hasRoots },
    uHasFibers: { value: !!parameters.map },
    uHasPictures: { value: hasPictures },
    uIsTinted: { value: isTinted },
    uIsInShelf: { value: !!shelf },
    uRange: { value: [0, 0] },
    uRow: { value: [1, 0] },
    uRepeat: { value: tile ? [GRAIN_TILE.length / tile.width, GRAIN_TILE.width / tile.height] : [1, 1] },
    uWear: { value: wear },
    uIsMetal: { value: isMetal },
    uIsPaperOpaque: { value: isPaperOpaque },
    uInHand: inHand ?? { value: 1 },
    uHasScreenColors: { value: hasScreenColors },
    uGlowEnd: { value: glowEnd },
    uNap: { value: nap },
    uDirt: { value: dirt },
    uLightBack: { value: lightBack },
    uFolds: { value: folds },
    uRaised: { value: raised },
    uEnd: end ?? { value: NO_END },
    uOwnLight: { value: Number(!!night || isOnDesk) },
    uInk: { value: null },
    uInkShare: { value: 0 },
    uInkPlace: { value: new Vector4() },
    uInkTone: { value: 1 },
    uInkSize: { value: [1, 1] },
    uNight: { value: 0 },
    uNightPage: { value: new Color() },
    uDayPage: { value: 0 },
    uMostByDay: { value: night ? MOST_BY_DAY : NO_LIMIT },
    ...shelf,
    ...ink,
    ...night,
  }
  setUniforms(material, uniforms)
  if (shelf) setReach(material, { range: shelf.uRange })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    const hasColors = shader.instancingColor
    shareSides(shader)
    shader.instancingColor = false
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexPars(hasColors)}`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n${vertexUv(hasColors)}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexPlace}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${fragmentPars}`)
      .replace('#include <clipping_planes_fragment>', discardOutside)
      .replace('#include <map_fragment>', color)
      .replace('#include <roughnessmap_fragment>', roughness)
      .replace('#include <normal_fragment_maps>', relief)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${reflection}`)
      .replace('#include <aomap_fragment>', occlusion)
      .replace('#include <opaque_fragment>', `${highlight}\n${glow}\n${fuzz}\n${varnish}\n${lightOnPage}\n#include <opaque_fragment>`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${inkOnPage}`)
  }
  material.customProgramCacheKey = () => 'solid'
  return material
}

/** A thing of one color, with the shader of the solid things. Its geometry can come from three.js. */
export const createPlainMaterial = (parameters: MeshStandardMaterialParameters, isOnDesk = false) =>
  createSolidMaterial({ shadowSide: null, ...parameters }, { isTinted: false, isOnDesk })

/** The cornice and the base hide the ends of the boards. The ends still cast a shadow, or light comes in over them. */
const HIDDEN_MM = '28.0'

export function createShelfShadow(shelf: ShelfUniforms): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ side: DoubleSide })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shelf)
    shareShadow(shader)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float inFront;\nuniform vec2 uRange;\nvarying float vHeight;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${place}\nvHeight = ${heightInOpening} : (modelMatrix * inShelf).y;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${clip}`)
      .replace('#include <clipping_planes_fragment>', `if (vHeight < uRange.x - ${HIDDEN_MM} || vHeight > uRange.y + ${HIDDEN_MM}) discard;`)
  }
  material.customProgramCacheKey = () => 'shelf-shadow'
  return material
}
