import { ShaderChunk } from 'three'

/**
 * The five places in the picture of a shadow that give the light of one pixel, in steps. In each direction along the picture, they are at -2, -1, 0,
 * 1, and 2. The graphics card mixes the four texels around each place, so an edge becomes one even slope.
 */
const PLACES = [[-2, -1], [-1, 2], [0, 0], [1, -2], [2, 1]] as const
/** The step for a softness of 1, in texels. The outer places are near the edge of the softness. */
const STEP = 0.4

/**
 * Makes the soft edge of a shadow smooth. three.js turns the places by another angle in each pixel. On a small thing, for example the top of a
 * book, the edge then looks like loose dots, and they sparkle while the shelves move. Here, all pixels have the same places. The number of the
 * reads is the same, and there is no noise to compute.
 */
export function smoothShadows() {
  const { shadowmap_pars_fragment: chunk } = ShaderChunk
  if (chunk.includes('stepSize')) return
  const reads = PLACES.map(([x, y]) => `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${x.toFixed(1)}, ${y.toFixed(1)} ) * stepSize, shadowCoord.z ) )`)
  const changed = chunk
    .replace('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;', `vec2 stepSize = radius * ${STEP.toFixed(2)};`)
    .replace(/shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample[^;]*;/, `shadow = ( ${reads.join(' + ')} ) * 0.2;`)
  if (!changed.includes('stepSize') || changed.includes(', phi ) * radius')) throw new Error('three.js has another filter for its shadows.')
  ShaderChunk.shadowmap_pars_fragment = changed
}
