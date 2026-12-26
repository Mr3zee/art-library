import { tokens } from '../../../design/design.ts'
import type { SurfaceRecipe } from '../../materials/surfaces.ts'

/** Wallpaper of about 1970: large rings, tone on tone. Each row of them stands between the ones of the row below and behind them. The print is matt and a little higher than the paper. */
const archesSource = /* glsl */ `
    // The radii of the rings, in parts of the largest one.
    const float RINGS[5] = float[5](1.0, 0.811, 0.622, 0.433, 0.244);
    const float TONES[6] = float[6](0.0, -0.06, 0.05, -0.06, 0.05, -0.12);
    vec4 surface(vec2 uv) {
      // A tile has two rows. One unit is the radius of an arch.
      vec2 at = uv * 2.0;
      float row = floor(at.y);
      float x = abs(mod(at.x + mod(row, 2.0) + 1.0, 2.0) - 1.0);
      // The paper shows whole rings: each row lies on the lower half of the row above it, as the scales of a fish.
      float reach = length(vec2(x, at.y - row));
      if (reach > 1.0) reach = length(vec2(1.0 - x, row + 1.0 - at.y));
      float tone = TONES[0];
      float edge = 1.0;
      for (int ring = 0; ring < 5; ring++) {
        float side = RINGS[ring] - reach;
        tone = mix(tone, TONES[ring + 1], smoothstep(-0.004, 0.004, side));
        edge = min(edge, abs(side));
      }
      float weave = noise(uv * vec2(420.0, 36.0), ivec2(420, 36), 51) * 0.5 + noise(uv * vec2(30.0, 460.0), ivec2(30, 460), 53) * 0.5;
      float pulp = layers(uv, ivec2(60), 3, 55);
      float age = layers(uv, ivec2(2), 4, 57);
      float light = 0.5 + tone + (age - 0.5) * 0.1 + (pulp - 0.5) * 0.07 + (weave - 0.5) * 0.05;
      // The ink lies on the paper, and its edge catches the light.
      float ink = smoothstep(0.0, 0.012, edge);
      return vec4(light, 0.94 + 0.06 * weave, age, 0.35 * step(tone, 0.0) * ink + 0.2 * weave + 0.14 * pulp);
    }`

/** Paint from a roller on plaster: fine soft dots. */
const plasterSource = /* glsl */ `
  vec4 surface(vec2 uv) {
    float dots = noise(uv * 120.0, ivec2(120), 71) * 0.6 + noise(uv * 260.0, ivec2(260), 73) * 0.4;
    float clouds = layers(uv, ivec2(3), 4, 75);
    return vec4(0.5 + (clouds - 0.5) * 0.12 + (dots - 0.5) * 0.05, 0.9 + (dots - 0.5) * 0.2, clouds, dots * 0.4);
  }`

export const arches: SurfaceRecipe = { source: archesSource, tile: { width: 360, height: 360 }, size: [1024, 1024], strength: 1.2 * tokens['texture.wall.strength'] }
export const plaster: SurfaceRecipe = { source: plasterSource, tile: { width: 240, height: 240 }, size: [512, 512], strength: 0.8 * tokens['texture.wall.strength'] }
