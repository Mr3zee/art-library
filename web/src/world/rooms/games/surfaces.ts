import { tokens } from '../../../design/design.ts'
import colors from '../../../design/games.colors.json' with { type: 'json' }
import { cloudChunk } from '../../materials/noiseChunk.ts'
import type { SurfaceRecipe } from '../../materials/surfaces.ts'
import type { RoomLook } from '../RoomDescription.ts'

/** Wall paint from a roller of lamb wool: round soft bumps of different sizes, like the peel of an orange, and wide lanes where the roller overlapped. */
const rollerSource = /* glsl */ `${cloudChunk}
  // Each bump is a drop of paint that flowed out before it dried.
  float bumps(vec2 uv, int cells, int seed) {
    vec2 point = uv * float(cells);
    ivec2 cell = ivec2(floor(point));
    float height = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 other = cell + ivec2(x, y);
      ivec2 id = wrapCell(other, ivec2(cells));
      vec2 middle = vec2(other) + 0.15 + 0.7 * vec2(hash(id, seed), hash(id, seed + 1));
      float size = 0.42 + 0.48 * hash(id, seed + 2);
      float reach = min(1.0, distance(middle, point) / size);
      height = max(height, size * (1.0 - reach * reach) * (1.0 - reach * reach));
    }
    return height;
  }
  vec4 surface(vec2 uv) {
    float height = bumps(uv, 64, 91) * 0.55 + bumps(uv + 0.37, 41, 101) * 0.45 + clouds(uv, ivec2(15), 2, 95) * 0.25;
    float lanes = noise(uv * vec2(2.0, 1.0), ivec2(2, 1), 99);
    return vec4(0.5 + (lanes - 0.5) * 0.03 + (height - 0.4) * 0.05, 0.96, lanes, height);
  }`

/** Paint from a brush on planed wood: fine lines along the board. */
const brushedSource = /* glsl */ `
  vec4 surface(vec2 uv) {
    float lines = noise(uv * vec2(5.0, 90.0), ivec2(5, 90), 81) * 0.6 + noise(uv * vec2(9.0, 210.0), ivec2(9, 210), 83) * 0.4;
    return vec4(0.5 + (lines - 0.5) * 0.02, 0.62 + (lines - 0.5) * 0.08, 0.0, lines * 0.07);
  }`

const rollerPaint: SurfaceRecipe = { source: rollerSource, tile: { width: 320, height: 320 }, size: [1024, 1024], strength: 1.4 * tokens['texture.wall.strength'] }
const brushedPaint: SurfaceRecipe = { source: brushedSource, tile: { width: 400, height: 120 }, size: [512, 512], strength: tokens['texture.wall.strength'] }

/** The white wall, its skirting board, and the boards of pale ash. */
export const SURFACES = {
  wall: { surface: rollerPaint, color: colors.wall },
  lowerWall: { surface: brushedPaint, color: colors.skirting },
  floor: colors.ash,
} as const satisfies Partial<RoomLook>
