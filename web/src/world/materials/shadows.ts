import { MeshDepthMaterial, ShaderChunk, ShaderLib, type WebGLProgramParametersWithUniforms } from 'three'

/**
 * The light of one pixel comes from 5 x 5 places in the picture of a shadow, with weights like a tent. The graphics card mixes four texels in one
 * read, so 9 reads are enough: three in each direction. The weights follow the pixel between the texels, so an edge is an even slope and doesn't
 * show the steps of the picture. `Ignacio Castaño, Shadow Mapping Summary` has the numbers.
 */
const FILTER = /* glsl */ `
  float softShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, vec3 place ) {
    vec2 at = place.xy * shadowMapSize + 0.5;
    vec2 cell = floor( at );
    vec2 s = at - cell;
    vec2 texel = 1.0 / shadowMapSize;
    vec2 base = ( cell - 0.5 ) * texel;
    vec2 low = 4.0 - 3.0 * s;
    vec2 high = 1.0 + 3.0 * s;
    vec2 first = ( ( 3.0 - 2.0 * s ) / low - 2.0 ) * texel;
    vec2 middle = ( ( 3.0 + s ) / 7.0 ) * texel;
    vec2 last = ( s / high + 2.0 ) * texel;
    #define READ( x, y ) texture( shadowMap, vec3( base + vec2( x, y ), place.z ) )
    return (
      low.y * ( low.x * READ( first.x, first.y ) + 7.0 * READ( middle.x, first.y ) + high.x * READ( last.x, first.y ) ) +
      7.0 * ( low.x * READ( first.x, middle.y ) + 7.0 * READ( middle.x, middle.y ) + high.x * READ( last.x, middle.y ) ) +
      high.y * ( low.x * READ( first.x, last.y ) + 7.0 * READ( middle.x, last.y ) + high.x * READ( last.x, last.y ) )
    ) / 144.0;
  }`
/** The start of the function of three.js that reads a shadow. */
const GET_SHADOW = 'float getShadow( sampler2DShadow'

/**
 * At a smooth edge, the middle of a pixel can be outside of the triangle. On a side that the reader sees from its edge, the place in the picture
 * of the shadow is then wrong, and the pixel gets the shadow of another place. `centroid` reads the place inside of the triangle.
 */
const PLACE = 'varying vec4 vSpotLightCoord['
const INSIDE = `centroid ${PLACE}`

/**
 * Makes the soft edge of a shadow smooth. three.js reads five places and turns them by another angle in each pixel. On a small thing, for example
 * the top of a book, the edge then looks like loose dots, and they sparkle while the shelves move.
 *
 * It also lets the picture of a light go on at its borders, because the picture of `BeamLight` ends at the edge of the room. The floor before the
 * reader can be beside or behind the light. There, the picture would be upside down, so its lower border goes on.
 */
export function smoothShadows() {
  const { shadowmap_pars_fragment: chunk, shadowmap_pars_vertex: vertex, lights_fragment_begin: lights } = ShaderChunk
  if (chunk.includes('softShadow')) return
  const changed = chunk
    .replace(PLACE, INSIDE)
    .replace(GET_SHADOW, `${FILTER}\n${GET_SHADOW}`)
    .replace(/vec2 texelSize = vec2\( 1\.0 \)[^]*?shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample[^;]*;/, 'shadow = softShadow( shadowMap, shadowMapSize, shadowCoord.xyz );')
  const always = 'inSpotLightMap = true;'
  const ahead = '.xyz / max( 0.001, vSpotLightCoord[ i ].w )'
  const lit = lights.replace(/inSpotLightMap = all\([^;]*;/, always).replace('.xyz / vSpotLightCoord[ i ].w', ahead)
  if (!changed.includes('shadow = softShadow(') || !changed.includes(INSIDE) || !vertex.includes(PLACE) || !lit.includes(always) || !lit.includes(ahead)) throw new Error('three.js has another filter for its shadows.')
  ShaderChunk.shadowmap_pars_fragment = changed
  ShaderChunk.shadowmap_pars_vertex = vertex.replace(PLACE, INSIDE)
  ShaderChunk.lights_fragment_begin = lit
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
