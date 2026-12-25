import { MeshDepthMaterial, ShaderChunk, ShaderLib, type WebGLProgramParametersWithUniforms } from 'three'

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
  readInside()
}

/**
 * At a smooth edge, the middle of a pixel can be outside of the triangle. On a side that the reader sees from its edge, the place in the picture
 * of the shadow is then wrong, and the pixel gets the shadow of another place. `centroid` reads the place inside of the triangle.
 */
function readInside() {
  const place = 'varying vec4 vSpotLightCoord['
  for (const name of ['shadowmap_pars_vertex', 'shadowmap_pars_fragment'] as const) {
    if (!ShaderChunk[name].includes(place)) throw new Error('three.js has another name for the place in the picture of a shadow.')
    ShaderChunk[name] = ShaderChunk[name].replace(place, `centroid ${place}`)
  }
}

/**
 * A picture of a shadow has only depths, and the graphics card writes them itself. three.js also computes a color from the depth, in a long
 * shader that nobody reads. This one is short, so the browser compiles it fast. A material can still drop pixels, see `createShelfShadow`.
 */
export function shortenShadows() {
  ShaderLib.depth.fragmentShader = /* glsl */ `
    #include <common>
    #include <uv_pars_fragment>
    #include <map_pars_fragment>
    void main() {
      vec4 diffuseColor = vec4(1.0);
      #include <clipping_planes_fragment>
      #include <map_fragment>
      #include <alphatest_fragment>
      gl_FragColor = vec4(1.0);
    }`
  // three.js has its own material for the shadows of most things.
  MeshDepthMaterial.prototype.onBeforeCompile = (shader) => { shareShadow(shader) }
}

/**
 * Gives all shadows the same source, so the browser compiles it one time. The shadow of a thing doesn't depend on its picture, its color, or
 * its visible side, and it has no shadow on itself.
 *
 * @param hasPicture the pixels of the picture decide which light goes through
 */
export function shareShadow(shader: WebGLProgramParametersWithUniforms, hasPicture = false) {
  Object.assign(shader, { doubleSided: true, flipSided: false, shadowMapEnabled: false, instancingColor: false, vertexColors: false }, hasPicture ? { map: true, mapUv: 'uv' } : { map: false, mapUv: false })
}
