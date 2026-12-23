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
