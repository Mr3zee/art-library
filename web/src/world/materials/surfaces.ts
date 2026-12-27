import { Color, type Texture } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { Baker } from './bake.ts'

/** The size of one tile of a texture in millimeters. */
export interface Tile {
  width: number
  height: number
}

/**
 * The look of a material without its light.
 *
 * @property detail the red channel is the tone (0.5 is neutral), green is the roughness factor, and blue is the wear
 */
export interface Surface {
  tile: Tile
  detail: Texture
  normal: Texture
}

/** A surface that isn't drawn yet. */
export interface SurfaceRecipe {
  /** GLSL, see `Bake.source`. */
  source: string
  tile: Tile
  /** The size of the picture in pixels. */
  size: readonly [width: number, height: number]
  /** How strong the relief is. */
  strength: number
}

/** Wood with its color. */
export interface Oak {
  tile: Tile
  color: Texture
  normal: Texture
}

/** The colors of a wood, from its bright rays to its dark pores. */
export interface WoodColors {
  light: string
  base: string
  dark: string
  grain: string
}

/** The surfaces that all rooms share. */
export interface Surfaces {
  oak: Oak
  cloth: Surface
  leather: Surface
  paper: Surface
  brass: Surface
  pages: Surface
  /** Paint from a wide brush: long lines. U goes across them. */
  brush: Surface
}

const linear = (color: string) => ({ value: new Color(color) })

export function bakeSurface(baker: Baker, { source, tile, size, strength }: SurfaceRecipe): Surface {
  const { look, normal } = baker.draw({ width: size[0], height: size[1], source, relief: { widthMm: tile.width, heightMm: tile.height, strength } })
  return { tile, detail: look, normal }
}

export function bakeSurfaces(baker: Baker, tokens: Tokens): Surfaces {
  const relief = (source: string, tile: Tile, size: [number, number], strength: number) => bakeSurface(baker, { source, tile, size, strength })
  return {
    oak: bakeOak(baker, tokens, { light: tokens['color.oak.light'], base: tokens['color.oak.base'], dark: tokens['color.oak.dark'], grain: tokens['color.oak.grain'] }),
    cloth: relief(clothSource(tokens), CLOTH_TILE, [1024, 1024], 2.2 * tokens['texture.cloth.strength']),
    leather: relief(leatherSource(tokens), LEATHER_TILE, [1024, 1024], 2.4 * tokens['texture.leather.strength']),
    paper: relief(paperSource(tokens), PAPER_TILE, [512, 512], 1.2 * tokens['texture.paper.strength']),
    brass: relief(brassSource(tokens), BRASS_TILE, [512, 512], 0.5 * tokens['texture.brass.strength']),
    pages: relief(pagesSource(tokens), PAGES_TILE, [1024, 128], 0.1 * tokens['texture.pages.strength']),
    brush: relief(brushSource(tokens), PAGES_TILE, [512, 256], 0.16 * tokens['texture.pages.strength']),
  }
}

const CLOTH_TILE = { width: 64, height: 64 }
const LEATHER_TILE = { width: 72, height: 72 }
const PAPER_TILE = { width: 90, height: 90 }
const BRASS_TILE = { width: 60, height: 60 }
const PAGES_TILE = { width: 36, height: 120 }
const OAK_TILE = { width: 1300, height: 325 }

/** Linen over a board: each thread goes over and under, and it is thicker in some places. */
function clothSource(tokens: Tokens) {
  const threads = Math.round(CLOTH_TILE.width / tokens['texture.cloth.weave'] / 2) * 2
  return /* glsl */ `
    const float THREADS = ${threads.toFixed(1)};
    vec4 surface(vec2 uv) {
      vec2 bend = vec2(layers(uv, ivec2(6, 24), 2, 3), layers(uv, ivec2(24, 6), 2, 5)) - 0.5;
      vec2 point = uv * THREADS + bend * 0.45;
      ivec2 cell = ivec2(floor(point));
      vec2 inside = fract(point);
      bool isWarp = (cell.x + cell.y) % 2 == 0;
      float across = isWarp ? inside.x : inside.y;
      float along = isWarp ? inside.y : inside.x;
      int thread = isWarp ? cell.x : cell.y + 4096;
      ivec2 threads = ivec2(int(THREADS));
      thread = isWarp ? wrapCell(cell, threads).x : wrapCell(cell, threads).y + 4096;
      float tone = hash(ivec2(thread, 1), 7);
      float swell = noise(vec2(float(thread) * 3.0, (isWarp ? uv.y : uv.x) * 9.0), ivec2(65536, 9), 11);
      float slub = smoothstep(0.62, 0.95, swell) * ${tokens['texture.cloth.slub'].toFixed(3)};
      float round = sin(across * 3.14159);
      float hill = round * (0.45 + 0.55 * sin(along * 3.14159));
      float fuzz = layers(uv, ivec2(96), 2, 13);
      float height = hill * (0.3 + slub * 0.35) + fuzz * 0.08;
      float light = 0.5 + (hill - 0.5) * 0.26 + (tone - 0.5) * 0.24 + slub * 0.22 + (fuzz - 0.5) * 0.14;
      float wear = layers(uv, ivec2(5), 5, 43);
      return vec4(light, 0.88 + 0.12 * (1.0 - hill), wear, height);
    }`
}

/** Goatskin: rounded cells with deep lines between them, and larger soft folds. */
function leatherSource(tokens: Tokens) {
  const cells = Math.round(LEATHER_TILE.width / tokens['texture.leather.grain'])
  return /* glsl */ `
    const int CELLS = ${String(cells)};
    vec4 surface(vec2 uv) {
      vec2 fold = vec2(layers(uv, ivec2(5), 3, 11), layers(uv, ivec2(5), 3, 12)) - 0.5;
      vec2 point = uv * float(CELLS) + fold * 2.4;
      ivec2 cell = ivec2(floor(point));
      float nearest = 9.0;
      float second = 9.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        ivec2 other = cell + ivec2(x, y);
        ivec2 id = wrapCell(other, ivec2(CELLS));
        vec2 center = vec2(other) + 0.12 + 0.76 * vec2(hash(id, 17), hash(id, 19));
        float reach = distance(center, point);
        if (reach < nearest) { second = nearest; nearest = reach; }
        else if (reach < second) second = reach;
      }
      float line = smoothstep(0.0, 0.32, second - nearest);
      float fine = layers(uv, ivec2(160), 2, 23);
      float soft = layers(uv, ivec2(4), 3, 29);
      float height = line * 0.34 + (1.0 - nearest) * 0.16 + fine * 0.05 + soft * 1.1;
      float light = 0.5 + (line - 0.75) * 0.32 + (soft - 0.5) * 0.5 + (fine - 0.5) * 0.1;
      return vec4(light, 0.78 + 0.22 * (1.0 - line) + (soft - 0.5) * 0.3, layers(uv, ivec2(6), 5, 43), height);
    }`
}

/** A printed jacket: a cloudy pulp, soft waves of the sheet, and small scuffs. */
function paperSource(tokens: Tokens) {
  return /* glsl */ `
    vec4 surface(vec2 uv) {
      float pulp = layers(uv, ivec2(40), 4, 23);
      float wave = layers(uv, ivec2(3, 5), 2, 29);
      float scuff = smoothstep(0.66, 0.9, layers(uv, ivec2(11, 7), 5, 31)) * ${tokens['texture.wear.strength'].toFixed(3)};
      return vec4(0.5 + (pulp - 0.5) * 0.12 + scuff * 0.06, 0.86 + (pulp - 0.5) * 0.3 + scuff * 0.5, layers(uv, ivec2(6), 5, 43), pulp * 0.12 + wave * 1.6);
    }`
}

/** How much a spot of patina darkens the brass. The blue channel of the picture has the spots alone, so the shader of a metal can take them out. */
export const PATINA_DARK = 0.24

/** Brushed brass: long scratches across the metal, and a few dull spots of patina. */
function brassSource(tokens: Tokens) {
  return /* glsl */ `
    vec4 surface(vec2 uv) {
      float scratch = noise(uv * vec2(6.0, 230.0), ivec2(6, 230), 31) * 0.6 + noise(uv * vec2(19.0, 410.0), ivec2(19, 410), 33) * 0.4;
      float spots = smoothstep(0.55, 0.85, layers(uv, ivec2(7), 4, 37)) * ${tokens['texture.brass.patina'].toFixed(3)};
      return vec4(0.5 + (scratch - 0.5) * 0.12 - spots * ${PATINA_DARK.toFixed(2)}, 0.8 + (scratch - 0.5) * 0.3 + spots * 0.7, spots, scratch * 0.12);
    }`
}

/** The cut edges of the sheets. U goes through the thickness of the book. */
function pagesSource(tokens: Tokens) {
  const strength = tokens['texture.pages.strength']
  return /* glsl */ `
    vec4 surface(vec2 uv) {
      // Each sheet is a straight line over the whole edge, with one tone. The sheets are sewn in groups of the same thickness, and a fine dark line is between two groups.
      float sheets = hash(ivec2(int(uv.x * 300.0), 1), 43);
      float inSheet = fract(uv.x * 300.0);
      float inGroup = abs(fract(uv.x * 15.0) - 0.5);
      float gap = smoothstep(0.47, 0.5, inGroup);
      float dust = layers(uv, ivec2(3, 9), 3, 53);
      return vec4(0.5 + ${strength.toFixed(3)} * ((sheets - 0.5) * 0.2 - smoothstep(0.3, 0.5, abs(inSheet - 0.5)) * 0.1 - gap * 0.2 + (dust - 0.5) * 0.12), 1.0, 0.0, sheets * 0.3 - gap * 0.4);
    }`
}

/** The hairs of the brush leave lines of paint, thick and thin ones, and each stroke has its own tone. */
function brushSource(tokens: Tokens) {
  const strength = tokens['texture.pages.strength']
  return /* glsl */ `
    vec4 surface(vec2 uv) {
      float hairs = mix(noise(vec2(uv.x * 190.0, 0.5), ivec2(190, 1), 43), noise(uv * vec2(190.0, 5.0), ivec2(190, 5), 53), 0.3);
      float strokes = noise(vec2(uv.x * 26.0, 0.5), ivec2(26, 1), 47);
      float gap = smoothstep(0.2, 0.04, hairs);
      return vec4(0.5 + ${strength.toFixed(3)} * ((hairs - 0.5) * 0.42 + (strokes - 0.5) * 0.4 - gap * 0.4), 1.0, 0.0, hairs * 0.35 + strokes * 0.3);
    }`
}

/**
 * Oak with the grain along U: broad tones, growth rings that bend to flames, dark pores of all lengths, and bright rays.
 * The texture has the color, because the tones have different hues.
 * The fibers bend a little with the rings, as they grew. The pores are open tubes. The saw cuts each one at another angle, so some are short dots and
 * some are long lines. Most of them are in the wood of the spring, right after the dark edge of a ring.
 */
export function bakeOak(baker: Baker, tokens: Tokens, colors: WoodColors): Oak {
  const strength = tokens['texture.oak.strength']
  const figure = Math.max(3, Math.round(tokens['texture.oak.figure'] * 2100))
  const source = /* glsl */ `
    uniform vec3 uLight;
    uniform vec3 uBase;
    uniform vec3 uDark;
    uniform vec3 uGrain;
    vec4 surface(vec2 uv) {
      float broad = layers(uv, ivec2(2, 5), 2, 23);
      // The rings are far apart in the middle of a board and close at its edges, and they bend slowly to flames.
      float warp = layers(uv, ivec2(2, 3), 2, 7) + 0.06 * noise(uv * vec2(22.0, 40.0), ivec2(22, 40), 9);
      vec2 toKnot = (uv - vec2(0.71, 0.36)) * vec2(20.0, 9.0);
      float knotReach = length(toKnot) / max(0.05, ${tokens['texture.oak.knots'].toFixed(3)});
      float knot = exp(-knotReach * knotReach * 2.2);
      float ringAt = (uv.y + (warp - 0.5) * 0.42 + knot * 0.12) * ${figure.toFixed(1)};
      float ring = fract(ringAt);
      float ringTone = hash(ivec2(int(floor(ringAt)), 3), 91);
      // Late wood has a soft side and a dark edge.
      float late = smoothstep(0.1, 0.9, ring) * (1.0 - smoothstep(0.86, 1.0, ring)) * (0.45 + 0.55 * ringTone);
      vec2 along = vec2(uv.x, uv.y + (warp - 0.5) * 0.06);
      float fibers = noise(along * vec2(9.0, 380.0), ivec2(9, 380), 11) * 0.55 + noise(along * vec2(26.0, 760.0), ivec2(26, 760), 13) * 0.45;
      float spring = 1.0 - smoothstep(0.02, 0.5, ring);
      float tubes = noise(along * vec2(17.0, 640.0), ivec2(17, 640), 31) * 0.42 + noise(along * vec2(53.0, 720.0), ivec2(53, 720), 37) * 0.34 + noise(along * vec2(139.0, 590.0), ivec2(139, 590), 41) * 0.24;
      float pores = smoothstep(0.55, 0.82, tubes) * (0.22 + 0.78 * spring) * ${tokens['texture.oak.pores'].toFixed(3)};
      float rays = smoothstep(0.82, 0.95, noise(uv * vec2(60.0, 110.0), ivec2(60, 110), 61)) * ${tokens['texture.oak.rays'].toFixed(3)};
      vec3 color = mix(uBase, uLight, 0.25 + 0.4 * smoothstep(0.25, 0.75, broad));
      color = mix(color, uDark, late * ${(strength * 0.5).toFixed(3)});
      color = mix(color, uGrain, smoothstep(0.45, 0.9, fibers) * ${(strength * 0.4).toFixed(3)});
      color = mix(color, uLight, rays * 0.3);
      color = mix(color, uGrain, pores * 0.95);
      color = mix(color, uGrain, smoothstep(0.45, 1.0, knot) * 0.8);
      float height = -pores * 0.55 - late * 0.12 + fibers * 0.16 + rays * 0.05;
      return vec4(sqrt(color), isRelief ? height : 1.0 - pores * 0.6);
    }`
  const uniforms = {
    uLight: linear(colors.light),
    uBase: linear(colors.base),
    uDark: linear(colors.dark),
    uGrain: linear(colors.grain),
  }
  const { look, normal } = baker.draw({
    width: 2048,
    height: 1024,
    source,
    uniforms,
    relief: { widthMm: OAK_TILE.width, heightMm: OAK_TILE.height, strength: 2.6 * strength },
  })
  return { tile: OAK_TILE, color: look, normal }
}
