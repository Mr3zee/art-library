/** Noise that repeats after `period` cells, so a tile has no seam. The result is from 0 to 1. */
export const noiseChunk = /* glsl */ `
  float hash(ivec2 cell, int seed) {
    uint value = uint(cell.x) * 668265261u ^ uint(cell.y) * 374761393u ^ uint(seed) * 2654435761u;
    value = (value ^ (value >> 15)) * 2246822507u;
    value = (value ^ (value >> 13)) * 3266489909u;
    return float((value ^ (value >> 16)) & 0xffffffu) / 16777215.0;
  }

  ivec2 wrapCell(ivec2 cell, ivec2 period) {
    return ((cell % period) + period) % period;
  }

  float noise(vec2 point, ivec2 period, int seed) {
    ivec2 cell = ivec2(floor(point));
    vec2 inside = fract(point);
    vec2 share = inside * inside * inside * (inside * (inside * 6.0 - 15.0) + 10.0);
    float a = hash(wrapCell(cell, period), seed);
    float b = hash(wrapCell(cell + ivec2(1, 0), period), seed);
    float c = hash(wrapCell(cell + ivec2(0, 1), period), seed);
    float d = hash(wrapCell(cell + ivec2(1, 1), period), seed);
    return mix(mix(a, b, share.x), mix(c, d, share.x), share.y);
  }

  /** @param cells the number of cells of the coarsest layer in the tile */
  float layers(vec2 uv, ivec2 cells, int count, int seed) {
    float sum = 0.0;
    float weight = 0.5;
    float total = 0.0;
    for (int layer = 0; layer < count; layer++) {
      sum += weight * noise(uv * vec2(cells), cells, seed + layer * 17);
      total += weight;
      weight *= 0.5;
      cells *= 2;
    }
    return sum / total;
  }
`

/**
 * Clouds for a wide and even surface, from 0 to 1. The values of `layers` lie on a grid, and on a plain wall a person sees its squares. Here each point of
 * the grid has only a slope in a direction of its own, so the clouds have no squares. It needs `noiseChunk`.
 */
export const cloudChunk = /* glsl */ `
  vec2 slopeAt(ivec2 cell, ivec2 period, int seed) {
    float angle = hash(wrapCell(cell, period), seed) * 6.28318;
    return vec2(cos(angle), sin(angle));
  }

  float clouds(vec2 uv, ivec2 cells, int count, int seed) {
    float sum = 0.0;
    float weight = 1.0;
    float total = 0.0;
    for (int layer = 0; layer < count; layer++) {
      vec2 point = uv * vec2(cells);
      ivec2 cell = ivec2(floor(point));
      vec2 inside = fract(point);
      vec2 share = inside * inside * inside * (inside * (inside * 6.0 - 15.0) + 10.0);
      int own = seed + layer * 17;
      float a = dot(slopeAt(cell, cells, own), inside);
      float b = dot(slopeAt(cell + ivec2(1, 0), cells, own), inside - vec2(1.0, 0.0));
      float c = dot(slopeAt(cell + ivec2(0, 1), cells, own), inside - vec2(0.0, 1.0));
      float d = dot(slopeAt(cell + ivec2(1, 1), cells, own), inside - vec2(1.0));
      sum += weight * mix(mix(a, b, share.x), mix(c, d, share.x), share.y);
      total += weight;
      weight *= 0.5;
      cells *= 2;
    }
    return clamp(0.5 + 0.8 * sum / total, 0.0, 1.0);
  }
`
