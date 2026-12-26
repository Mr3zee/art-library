import { tokens } from '../../../design/design.ts'
import colors from '../../../design/games.colors.json' with { type: 'json' }
import type { SurfaceRecipe } from '../../materials/surfaces.ts'
import type { RoomLook } from '../RoomDescription.ts'

/** Wall paint from a roller of lamb wool: small soft bumps, and wide lanes where the roller overlapped. */
const rollerSource = /* glsl */ `
  vec4 surface(vec2 uv) {
    float bumps = noise(uv * 74.0, ivec2(74), 91) * 0.6 + noise(uv * 42.0, ivec2(42), 93) * 0.5;
    float height = smoothstep(0.24, 0.92, bumps) * 0.62 + noise(uv * 15.0, ivec2(15), 95) * 0.2 + noise(uv * 160.0, ivec2(160), 97) * 0.07;
    float lanes = noise(uv * vec2(2.0, 1.0), ivec2(2, 1), 99);
    return vec4(0.5 + (lanes - 0.5) * 0.03 + (height - 0.45) * 0.03, 0.96, lanes, height);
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
