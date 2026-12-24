import { AlwaysDepth, DepthTexture, GLSL3, Matrix4, Mesh, NearestFilter, PlaneGeometry, ShaderChunk, ShaderMaterial, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget, type Camera, type SpotLight } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { PixelArea } from './areas.ts'
import type { Veil } from './SceneWatch.ts'

/** The function of three.js that reads a shadow, with the places of `shadows.ts`. So a shadow has the same edge as in a complete drawing. */
function readShadow(): string {
  const [text] = /float getShadow\( sampler2DShadow[^]*?return mix\([^]*?\}/.exec(ShaderChunk.shadowmap_pars_fragment) ?? []
  if (!text) throw new Error('three.js has another function for the shadows.')
  return text.replace('getShadow', 'readShadow')
}

const shader = (exposure: number) => /* glsl */ `
  uniform sampler2D lit, dark;
  uniform highp sampler2D depths;
  uniform highp sampler2DShadow shadows;
  uniform bool hasShadow;
  uniform mat4 toRoom, toShadow;
  uniform vec3 eye;
  uniform vec4 glow;
  uniform vec2 size, shadowSize;
  uniform float shadowBias, normalBias, softness, veilZ, floorY;
  out vec4 color;
  ${readShadow()}

  // The tone curve of the canvas in the light of the lamp, see "NeutralToneMapping" of three.js, and its way back.
  const float START = 0.76;
  const float REST = 0.24;
  const float FADED = 0.15;
  vec3 seen( vec3 light ) {
    light *= ${exposure.toFixed(4)};
    float low = min( light.r, min( light.g, light.b ) );
    light -= low < 0.08 ? low - 6.25 * low * low : 0.04;
    float peak = max( light.r, max( light.g, light.b ) );
    if ( peak < START ) return light;
    float top = 1.0 - REST * REST / ( peak + REST - START );
    return mix( light * top / peak, vec3( top ), 1.0 - 1.0 / ( FADED * ( peak - top ) + 1.0 ) );
  }
  vec3 lightOf( vec3 color ) {
    float top = max( color.r, max( color.g, color.b ) );
    if ( top >= START ) {
      top = min( top, 0.998 );
      float peak = REST * REST / ( 1.0 - top ) - REST + START;
      float pale = 1.0 - 1.0 / ( FADED * ( peak - top ) + 1.0 );
      color = max( ( color - top * pale ) / ( 1.0 - pale ), 0.0 ) * peak / top;
    }
    float low = min( color.r, min( color.g, color.b ) );
    return ( color + ( low < 0.04 ? sqrt( low / 6.25 ) - low : 0.04 ) ) / ${exposure.toFixed(4)};
  }
  vec3 toLinear( vec3 c ) { return mix( pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), c / 12.92, vec3( lessThanEqual( c, vec3( 0.04045 ) ) ) ); }
  vec3 toScreen( vec3 c ) { return mix( 1.055 * pow( c, vec3( 0.41666 ) ) - 0.055, c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) ); }

  vec3 placeOf( ivec2 pixel ) {
    vec4 place = toRoom * vec4( vec3( ( vec2( pixel ) + 0.5 ) / size, texelFetch( depths, clamp( pixel, ivec2( 0 ), ivec2( size ) - 1 ), 0 ).r ) * 2.0 - 1.0, 1.0 );
    return place.xyz / place.w;
  }
  // The side of the thing at this pixel. At an edge, the neighbor of the same thing is the nearer one.
  vec3 along( ivec2 pixel, vec3 here, ivec2 way ) {
    vec3 next = placeOf( pixel + way ) - here;
    vec3 before = here - placeOf( pixel - way );
    return dot( next, next ) < dot( before, before ) ? next : before;
  }
  float lightAt( ivec2 pixel, vec3 here ) {
    vec3 side = normalize( cross( along( pixel, here, ivec2( 1, 0 ) ), along( pixel, here, ivec2( 0, 1 ) ) ) );
    if ( dot( side, eye - here ) < 0.0 ) side = -side;
    vec4 place = toShadow * vec4( here + side * normalBias, 1.0 );
    return readShadow( shadows, shadowSize, 1.0, shadowBias, softness, place );
  }

  void main() {
    ivec2 pixel = ivec2( gl_FragCoord.xy );
    color = texelFetch( lit, pixel, 0 );
    // The veil covers the floor and all things behind it. On the steep floor, one depth for a pixel is too rough to say so. It is also too rough for
    // the edge of the shade in the light around the bulb, see "SceneWatch.showCovers".
    vec3 here = placeOf( pixel );
    bool isGlow = all( greaterThanEqual( gl_FragCoord.xy, glow.xy ) ) && all( lessThan( gl_FragCoord.xy, glow.zw ) );
    gl_FragDepth = isGlow || here.z > veilZ || here.y < floorY ? 1.0 : texelFetch( depths, pixel, 0 ).r;
    if ( !hasShadow ) return;
    vec4 without = texelFetch( dark, pixel, 0 );
    if ( without == color ) return;
    float share = lightAt( pixel, here );
    if ( share >= 1.0 ) return;
    color = share <= 0.0 ? without : vec4( toScreen( seen( mix( lightOf( toLinear( without.rgb ) ), lightOf( toLinear( color.rgb ) ), share ) ) ), 1.0 );
  }`

/**
 * The room behind the veil, without the veil and without the shadows of the things in front of it. It has two pictures: one in the light of the
 * lamp, and one as if a shadow lay on all of it. With the depths of the room, each frame finds the shadow of the open book on each pixel and
 * mixes the two in linear light. So the shadow moves, and nobody draws the room.
 */
export class RoomMix {
  readonly lit: WebGLRenderTarget
  readonly dark = new WebGLRenderTarget(1, 1, { depthBuffer: false, magFilter: NearestFilter, minFilter: NearestFilter })
  /** Draws the room into the picture. */
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly toRoom = new Matrix4()

  constructor(tokens: Tokens) {
    const depthTexture = new DepthTexture(1, 1, UnsignedIntType)
    this.lit = new WebGLRenderTarget(1, 1, { depthTexture, magFilter: NearestFilter, minFilter: NearestFilter })
    this.mesh = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        glslVersion: GLSL3,
        uniforms: {
          lit: { value: this.lit.texture }, dark: { value: this.dark.texture }, depths: { value: depthTexture }, shadows: { value: null }, hasShadow: { value: false },
          toRoom: { value: this.toRoom }, toShadow: { value: null }, eye: { value: new Vector3() }, size: { value: new Vector2() }, shadowSize: { value: null },
          shadowBias: { value: 0 }, normalBias: { value: 0 }, softness: { value: 0 }, glow: { value: new Vector4() }, veilZ: { value: 0 }, floorY: { value: 0 },
        },
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: shader(tokens['light.exposure']),
        depthFunc: AlwaysDepth,
        toneMapped: false,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -1000
  }

  setSize(width: number, height: number, hasDark: boolean) {
    if (this.lit.width !== width || this.lit.height !== height) this.lit.setSize(width, height)
    if (hasDark && (this.dark.width !== width || this.dark.height !== height)) this.dark.setSize(width, height)
  }

  /** @param light the light with the shadow of the things in front of the veil, or `null` when the picture of the room has all shadows */
  prepare(camera: Camera, light: SpotLight | null, veil: Veil | null, glow: { area: PixelArea } | null) {
    const { uniforms } = this.mesh.material
    const set = (name: string, value: unknown) => {
      const uniform = uniforms[name]
      if (uniform) uniform.value = value
    }
    this.toRoom.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert()
    const { left, bottom, right, top } = glow?.area ?? { left: 0, bottom: 0, right: 0, top: 0 }
    ;(uniforms['glow']?.value as Vector4).set(left, bottom, right, top)
    set('veilZ', veil?.z ?? 0)
    set('floorY', (veil?.floor ?? 0) + 2)
    set('hasShadow', light !== null)
    ;(uniforms['eye']?.value as Vector3).setFromMatrixPosition(camera.matrixWorld)
    ;(uniforms['size']?.value as Vector2).set(this.lit.width, this.lit.height)
    if (!light) return
    const { shadow } = light
    set('shadows', shadow.map?.depthTexture)
    set('toShadow', shadow.matrix)
    set('shadowSize', shadow.mapSize)
    set('shadowBias', shadow.bias)
    set('normalBias', shadow.normalBias)
    set('softness', shadow.radius)
  }

  dispose() {
    this.lit.depthTexture?.dispose()
    this.lit.dispose()
    this.dark.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
