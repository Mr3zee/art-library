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

export interface Surfaces {
  oak: { tile: Tile; color: Texture; normal: Texture }
  cloth: Surface
  leather: Surface
  paper: Surface
  brass: Surface
  wallpaper: Surface
  paint: Surface
  pages: Surface
}

const linear = (color: string) => ({ value: new Color(color) })

export function bakeSurfaces(baker: Baker, tokens: Tokens): Surfaces {
  const relief = (source: string, tile: Tile, size: [number, number], strength: number, isFirst = false): Surface => {
    const { look, normal } = baker[isFirst ? 'measure' : 'draw']({
      width: size[0],
      height: size[1],
      source,
      relief: { widthMm: tile.width, heightMm: tile.height, strength },
    })
    return { tile, detail: look, normal }
  }
  // It is small, and it says how fast the computer draws the other ones.
  const paper = relief(paperSource(tokens), PAPER_TILE, [512, 512], 1.2 * tokens['texture.paper.strength'], true)
  return {
    oak: bakeOak(baker, tokens),
    cloth: relief(clothSource(tokens), CLOTH_TILE, [1024, 1024], 2.2 * tokens['texture.cloth.strength']),
    leather: relief(leatherSource(tokens), LEATHER_TILE, [1024, 1024], 2.4 * tokens['texture.leather.strength']),
    paper,
    brass: relief(brassSource(tokens), BRASS_TILE, [512, 512], 0.5 * tokens['texture.brass.strength']),
    wallpaper: relief(wallpaperSource(), WALLPAPER_TILE, [1024, 1448], 1.5 * tokens['texture.wall.strength']),
    paint: relief(paintSource, PAINT_TILE, [512, 512], 1.2 * tokens['texture.wall.strength']),
    pages: relief(pagesSource(tokens), PAGES_TILE, [512, 256], 0.16 * tokens['texture.pages.strength']),
  }
}

const CLOTH_TILE = { width: 64, height: 64 }
const LEATHER_TILE = { width: 72, height: 72 }
const PAPER_TILE = { width: 90, height: 90 }
const BRASS_TILE = { width: 60, height: 60 }
const WALLPAPER_TILE = { width: 170, height: 240 }
const PAINT_TILE = { width: 240, height: 240 }
const PAGES_TILE = { width: 36, height: 120 }
const OAK_TILE = { width: 1300, height: 325 }

/** Linen over a board: each thread goes over and under, and it is thicker in some places. */
function clothSource(tokens: Tokens) {
  const threads = Math.round(CLOTH_TILE.width / tokens['texture.cloth.weave'] / 2) * 2
  return /* glsl */ `
    const float THREADS = ${threads.toFixed(1)};
    vec4 surface(vec2 uv) {
      vec2 bend = vec2(layers(uv, ivec2(6, 24), 2, 3), layers(uv, ivec2(24, 6), 2, 5)) - 0.5;
      vec2 point = uv * THREADS + bend * 1.1;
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

/** Brushed brass: long scratches across the metal, and a few dull spots of patina. */
function brassSource(tokens: Tokens) {
  return /* glsl */ `
    vec4 surface(vec2 uv) {
      float scratch = noise(uv * vec2(6.0, 230.0), ivec2(6, 230), 31) * 0.6 + noise(uv * vec2(19.0, 410.0), ivec2(19, 410), 33) * 0.4;
      float spots = smoothstep(0.55, 0.85, layers(uv, ivec2(7), 4, 37)) * ${tokens['texture.brass.patina'].toFixed(3)};
      return vec4(0.5 + (scratch - 0.5) * 0.12 - spots * 0.24, 0.8 + (scratch - 0.5) * 0.3 + spots * 0.7, spots, scratch * 0.12);
    }`
}

/**
 * Old wallpaper: a printed ornament of leaves and a flower that repeats with a half drop, on a paper with a fine laid
 * structure. The ornament is a little higher and has a silky shine.
 */
function wallpaperSource() {
  return /* glsl */ `
    float leaf(vec2 point, vec2 at, float angle, vec2 size) {
      point -= at;
      float c = cos(angle);
      float s = sin(angle);
      point = vec2(c * point.x + s * point.y, -s * point.x + c * point.y);
      // Pointed at both ends, with a vein in the middle.
      float along = clamp(point.y / size.y, -1.0, 1.0);
      float half_ = size.x * (1.0 - along * along);
      float body = half_ - abs(point.x);
      return min(body, size.y - abs(point.y));
    }
    float ornament(vec2 point) {
      point.x = abs(point.x);
      float shape = leaf(point, vec2(0.0, 0.2), 0.0, vec2(0.045, 0.13));
      shape = max(shape, leaf(point, vec2(0.07, 0.15), -0.55, vec2(0.036, 0.12)));
      shape = max(shape, leaf(point, vec2(0.12, 0.05), -1.0, vec2(0.034, 0.12)));
      shape = max(shape, leaf(point, vec2(0.1, -0.09), -1.9, vec2(0.03, 0.1)));
      shape = max(shape, leaf(point, vec2(0.05, -0.2), -2.6, vec2(0.026, 0.1)));
      shape = max(shape, leaf(point, vec2(0.0, -0.3), 0.0, vec2(0.016, 0.08)));
      shape = max(shape, 0.024 - length(point - vec2(0.0, 0.04)));
      shape = max(shape, 0.011 - length(point - vec2(0.17, 0.17)));
      shape = max(shape, 0.008 - length(point - vec2(0.2, -0.02)));
      // The stems are thin lines.
      shape = max(shape, 0.0045 - abs(length(point - vec2(0.17, -0.02)) - 0.12) - step(0.0, point.y - 0.09));
      return shape;
    }
    vec4 surface(vec2 uv) {
      vec2 stretched = vec2(1.0, 1.4);
      vec2 first = (fract(uv) - 0.5) * stretched;
      vec2 second = (fract(uv + 0.5) - 0.5) * stretched;
      float shape = max(ornament(first), ornament(second * vec2(1.0, 1.0)));
      float print = smoothstep(0.0, 0.004, shape);
      float vein = smoothstep(0.0, 0.012, shape);
      float laid = noise(uv * vec2(24.0, 420.0), ivec2(24, 420), 51);
      float pulp = layers(uv, ivec2(30), 3, 53);
      float age = layers(uv, ivec2(3), 4, 57);
      float rubbed = smoothstep(0.35, 0.6, layers(uv, ivec2(24), 4, 59));
      float light = 0.5 + print * (0.1 + 0.1 * vein) * (0.55 + 0.45 * rubbed) + (age - 0.5) * 0.16 + (pulp - 0.5) * 0.1 + (laid - 0.5) * 0.05;
      return vec4(light, 1.0 - 0.36 * print, print, print * 0.5 + vein * 0.3 + laid * 0.05 + pulp * 0.12);
    }`
}

/** Paint on wood: soft brush strokes along the board. */
const paintSource = /* glsl */ `
  vec4 surface(vec2 uv) {
    float strokes = noise(uv * vec2(5.0, 150.0), ivec2(5, 150), 71) * 0.6 + noise(uv * vec2(11.0, 260.0), ivec2(11, 260), 73) * 0.4;
    float clouds = layers(uv, ivec2(3), 4, 75);
    return vec4(0.5 + (strokes - 0.5) * 0.1 + (clouds - 0.5) * 0.14, 0.86 + (strokes - 0.5) * 0.3, clouds, strokes * 0.3);
  }`

/** The cut edges of the sheets. U goes through the thickness of the book. */
function pagesSource(tokens: Tokens) {
  const strength = tokens['texture.pages.strength']
  return /* glsl */ `
    vec4 surface(vec2 uv) {
      float bend = (layers(uv, ivec2(2, 7), 2, 41) - 0.5) * 0.02;
      float sheets = noise(vec2((uv.x + bend) * 190.0, uv.y * 3.0), ivec2(190, 3), 43);
      float groups = noise(vec2((uv.x + bend) * 26.0, uv.y * 2.0), ivec2(26, 2), 47);
      float gap = smoothstep(0.2, 0.04, sheets);
      return vec4(0.5 + ${strength.toFixed(3)} * ((sheets - 0.5) * 0.3 + (groups - 0.5) * 0.3 - gap * 0.3), 1.0, 0.0, sheets * 0.35 + groups * 0.3);
    }`
}

/**
 * Oak with the grain along U: broad tones, growth rings that bend to flames, short dark pores, and bright rays.
 * The texture has the color, because the tones have different hues.
 */
function bakeOak(baker: Baker, tokens: Tokens): Surfaces['oak'] {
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
      float fibers = noise(uv * vec2(9.0, 380.0), ivec2(9, 380), 11) * 0.55 + noise(uv * vec2(26.0, 760.0), ivec2(26, 760), 13) * 0.45;
      float poreNoise = noise(uv * vec2(90.0, 560.0), ivec2(90, 560), 31);
      float pores = smoothstep(0.74, 0.9, poreNoise) * (0.3 + 0.7 * late) * ${tokens['texture.oak.pores'].toFixed(3)};
      float rays = smoothstep(0.82, 0.95, noise(uv * vec2(60.0, 110.0), ivec2(60, 110), 61)) * ${tokens['texture.oak.rays'].toFixed(3)};
      vec3 color = mix(uBase, uLight, 0.25 + 0.4 * smoothstep(0.25, 0.75, broad));
      color = mix(color, uDark, late * ${(strength * 0.5).toFixed(3)});
      color = mix(color, uGrain, smoothstep(0.45, 0.9, fibers) * ${(strength * 0.4).toFixed(3)});
      color = mix(color, uLight, rays * 0.3);
      color = mix(color, uGrain, pores * 0.9);
      color = mix(color, uGrain, smoothstep(0.45, 1.0, knot) * 0.8);
      float height = -pores * 0.55 - late * 0.12 + fibers * 0.16 + rays * 0.05;
      return vec4(sqrt(color), isRelief ? height : 1.0 - pores * 0.6);
    }`
  const uniforms = {
    uLight: linear(tokens['color.oak.light']),
    uBase: linear(tokens['color.oak.base']),
    uDark: linear(tokens['color.oak.dark']),
    uGrain: linear(tokens['color.oak.grain']),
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
