import { tokens } from '../../../design/design.ts'
import { cloudChunk } from '../../materials/noiseChunk.ts'
import type { SurfaceRecipe } from '../../materials/surfaces.ts'

/**
 * Wallpaper of about 1970: large arches, tone on tone. Each row of them stands behind the row below it and between its arches. The print is matt and a little higher than the paper.
 *
 * `RINGS` has the radii of the rings, in parts of an arch. Each arch ends with a line of the plain paper, so two arches never touch. `EDGE` is a half of
 * the width of a printed edge: one point of the picture. One unit is the radius of an arch. A tile has four rows, and they are half a radius apart: then no
 * arch leaves a small cut piece of itself. The lowest row is in front, so it comes last. The ink lies on the paper, and its edge (`ink`) catches the light.
 */
const archesSource = /* glsl */ `${cloudChunk}
    const float RINGS[5] = float[5](0.982, 0.8, 0.614, 0.428, 0.242);
    const float TONES[6] = float[6](0.0, -0.1, 0.07, -0.1, 0.07, -0.17);
    const float EDGE = 0.0035;
    vec4 surface(vec2 uv) {
      vec2 at = uv * 2.0;
      float lowest = ceil((at.y - 1.0) * 2.0);
      float tone = TONES[0];
      float ink = 0.0;
      for (int each = 3; each >= 0; each--) {
        float row = lowest + float(each);
        float x = abs(mod(at.x + mod(row, 2.0) + 1.0, 2.0) - 1.0);
        float reach = length(vec2(x, at.y - row * 0.5));
        float ownTone = TONES[0];
        float edge = 1.0;
        for (int ring = 0; ring < 5; ring++) {
          float side = RINGS[ring] - reach;
          ownTone = mix(ownTone, TONES[ring + 1], smoothstep(-EDGE, EDGE, side));
          edge = min(edge, abs(side));
          ownTone -= 0.07 * smoothstep(0.011, 0.003, abs(side));
        }
        float covers = smoothstep(-EDGE, EDGE, 1.0 - reach);
        tone = mix(tone, ownTone, covers);
        ink = mix(ink, smoothstep(0.01, -0.01, ownTone) * smoothstep(0.0, 0.012, edge), covers);
      }
      float weave = noise(uv * vec2(420.0, 36.0), ivec2(420, 36), 51) * 0.5 + noise(uv * vec2(30.0, 460.0), ivec2(30, 460), 53) * 0.5;
      float pulp = clouds(uv, ivec2(61), 3, 55);
      float age = clouds(uv, ivec2(2), 4, 57);
      float light = 0.5 + tone + (age - 0.5) * 0.1 + (pulp - 0.5) * 0.07 + (weave - 0.5) * 0.05;
      return vec4(light, 0.94 + 0.06 * weave, age, 0.5 * ink + 0.2 * weave + 0.14 * pulp);
    }`

/** Paint from a wide brush on plaster: the painter finishes with long strokes from the top to the bottom, which wander a little. Below them is the soft unevenness of the plaster. */
const plasterSource = /* glsl */ `${cloudChunk}
  vec4 surface(vec2 uv) {
    float wander = (clouds(uv, ivec2(5, 3), 2, 73) - 0.5) * 0.06;
    float strokes = clouds(vec2(uv.x + wander, uv.y), ivec2(97, 3), 2, 71) * 0.6 + clouds(vec2(uv.x - wander, uv.y), ivec2(41, 2), 2, 81) * 0.4;
    float age = clouds(uv, ivec2(3), 4, 75);
    return vec4(0.5 + (age - 0.5) * 0.3 + (strokes - 0.5) * 0.17, 0.86 + (strokes - 0.5) * 0.4, age, strokes * 0.5 + age * 1.4);
  }`

export const arches: SurfaceRecipe = { source: archesSource, tile: { width: 360, height: 360 }, size: [1024, 1024], strength: 1.2 * tokens['texture.wall.strength'] }
export const plaster: SurfaceRecipe = { source: plasterSource, tile: { width: 240, height: 240 }, size: [512, 512], strength: 0.8 * tokens['texture.wall.strength'] }
