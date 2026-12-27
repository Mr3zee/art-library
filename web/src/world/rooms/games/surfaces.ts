import { tokens } from '../../../design/design.ts'
import colors from '../../../design/games.colors.json' with { type: 'json' }
import { cloudChunk } from '../../materials/noiseChunk.ts'
import type { SurfaceRecipe } from '../../materials/surfaces.ts'
import type { RoomLook } from '../RoomDescription.ts'

/**
 * Wall paint from a roller of lamb wool. The wool lets go of the wet paint in fine short threads, which run together in some places, and each lane of the
 * roller has a little more paint at its edges.
 */
const rollerSource = /* glsl */ `${cloudChunk}
  vec4 surface(vec2 uv) {
    vec2 drift = vec2(clouds(uv, ivec2(23), 2, 91), clouds(uv, ivec2(23), 2, 93)) - 0.5;
    vec2 at = uv + drift * 0.012;
    float fine = clouds(at, ivec2(190, 150), 2, 95);
    float threads = 1.0 - abs(clouds(at, ivec2(118, 84), 2, 97) * 2.0 - 1.0);
    float thick = clouds(uv, ivec2(9, 5), 3, 99);
    float height = fine * 0.5 + smoothstep(0.7, 1.0, threads) * 0.34 * smoothstep(0.3, 0.7, thick);
    float lane = abs(fract(uv.x * 2.0 + (clouds(uv, ivec2(2, 7), 2, 101) - 0.5) * 0.05) - 0.5) * 2.0;
    float edge = smoothstep(0.93, 1.0, lane);
    return vec4(0.5 + (thick - 0.5) * 0.05 + (height - 0.4) * 0.03 + edge * 0.006, 0.95 - 0.05 * thick, thick, height + edge * 0.12);
  }`

/** Paint from a brush on planed wood: fine lines along the board. */
const brushedSource = /* glsl */ `
  vec4 surface(vec2 uv) {
    float lines = noise(uv * vec2(5.0, 90.0), ivec2(5, 90), 81) * 0.6 + noise(uv * vec2(9.0, 210.0), ivec2(9, 210), 83) * 0.4;
    return vec4(0.5 + (lines - 0.5) * 0.02, 0.62 + (lines - 0.5) * 0.08, 0.0, lines * 0.07);
  }`

const rollerPaint: SurfaceRecipe = { source: rollerSource, tile: { width: 320, height: 320 }, size: [1024, 1024], strength: 0.62 * tokens['texture.wall.strength'] }
const brushedPaint: SurfaceRecipe = { source: brushedSource, tile: { width: 400, height: 120 }, size: [512, 512], strength: tokens['texture.wall.strength'] }

/** The white wall, its skirting board, and the boards of pale ash. */
export const SURFACES = {
  wall: { surface: rollerPaint, color: colors.wall },
  lowerWall: { surface: brushedPaint, color: colors.skirting },
  floor: colors.ash,
} as const satisfies Partial<RoomLook>
