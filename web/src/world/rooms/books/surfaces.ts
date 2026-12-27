import { tokens } from '../../../design/design.ts'
import { cloudChunk } from '../../materials/noiseChunk.ts'
import type { SurfaceRecipe } from '../../materials/surfaces.ts'

/**
 * Old wallpaper: a printed ornament of leaves and a flower that repeats with a half drop, on a paper with a fine laid
 * structure. The ornament is a little higher and has a silky shine.
 */
const wallpaperSource = /* glsl */ `${cloudChunk}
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
      // All leaves grow from one stalk, which gets thinner to its end.
      shape = max(shape, min(mix(0.0055, 0.0115, smoothstep(-0.24, -0.06, point.y)) - point.x, 0.13 - abs(point.y + 0.1)));
      shape = max(shape, 0.024 - length(point - vec2(0.0, -0.014)));
      // The stems are thin lines. Each one gets thinner to its ends and stops before a leaf.
      float free = smoothstep(0.008, 0.034, -shape) * smoothstep(0.09, 0.06, point.y) * step(0.1, point.x);
      shape = max(shape, 0.0048 * free - abs(length(point - vec2(0.17, -0.02)) - 0.12) - step(free, 0.02));
      return shape;
    }
    vec4 surface(vec2 uv) {
      vec2 stretched = vec2(1.0, 1.706);
      vec2 first = (fract(uv) - 0.5) * stretched;
      vec2 second = (fract(uv + 0.5) - 0.5) * stretched;
      float shape = max(ornament(first), ornament(second * vec2(1.0, 1.0)));
      float print = smoothstep(0.0, 0.004, shape);
      float vein = smoothstep(0.0, 0.012, shape);
      float laid = noise(uv * vec2(24.0, 420.0), ivec2(24, 420), 51);
      float pulp = clouds(uv, ivec2(37, 53), 3, 53);
      float age = clouds(uv, ivec2(3, 4), 4, 57);
      float rubbed = smoothstep(0.35, 0.6, clouds(uv, ivec2(24, 34), 4, 59));
      float light = 0.5 + print * (0.1 + 0.1 * vein) * (0.55 + 0.45 * rubbed) + (age - 0.5) * 0.16 + (pulp - 0.5) * 0.1 + (laid - 0.5) * 0.05;
      return vec4(light, 1.0 - 0.36 * print, print, print * 0.5 + vein * 0.3 + laid * 0.05 + pulp * 0.12);
    }`

/** Paint on wood: soft brush strokes along the board. */
const paintSource = /* glsl */ `${cloudChunk}
  vec4 surface(vec2 uv) {
    float strokes = noise(uv * vec2(5.0, 150.0), ivec2(5, 150), 71) * 0.6 + noise(uv * vec2(11.0, 260.0), ivec2(11, 260), 73) * 0.4;
    float age = clouds(uv, ivec2(3), 4, 75);
    return vec4(0.5 + (strokes - 0.5) * 0.1 + (age - 0.5) * 0.14, 0.86 + (strokes - 0.5) * 0.3, age, strokes * 0.3);
  }`

export const wallpaper: SurfaceRecipe = { source: wallpaperSource, tile: { width: 170, height: 290 }, size: [1024, 1448], strength: 1.5 * tokens['texture.wall.strength'] }
export const paint: SurfaceRecipe = { source: paintSource, tile: { width: 240, height: 240 }, size: [512, 512], strength: 1.2 * tokens['texture.wall.strength'] }
