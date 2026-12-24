import { AlwaysDepth, DepthTexture, GLSL3, Matrix4, Mesh, NearestFilter, PlaneGeometry, ShaderMaterial, UnsignedIntType, Vector2, WebGLRenderTarget, type Camera } from 'three'
import type { Veil } from './SceneWatch.ts'

/**
 * The room behind the veil as pixels, with its depths. It doesn't have the veil and the things in front of it, but it has their shadows. The
 * graphics card compares the depths with the ones of an open book, so a book can also come out of its shelf in front of these pixels.
 */
export class RoomBehind {
  readonly target: WebGLRenderTarget
  /** Draws the room into the picture. */
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly values = { toRoom: { value: new Matrix4() }, size: { value: new Vector2() }, veilZ: { value: 0 }, floorY: { value: 0 } }

  constructor() {
    const depthTexture = new DepthTexture(1, 1, UnsignedIntType)
    this.target = new WebGLRenderTarget(1, 1, { depthTexture, magFilter: NearestFilter, minFilter: NearestFilter })
    this.mesh = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        glslVersion: GLSL3,
        uniforms: { ...this.values, room: { value: this.target.texture }, depths: { value: depthTexture } },
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform sampler2D room;
          uniform highp sampler2D depths;
          uniform mat4 toRoom;
          uniform vec2 size;
          uniform float veilZ, floorY;
          out vec4 color;
          void main() {
            ivec2 pixel = ivec2( gl_FragCoord.xy );
            color = texelFetch( room, pixel, 0 );
            float depth = texelFetch( depths, pixel, 0 ).r;
            vec4 place = toRoom * vec4( vec3( gl_FragCoord.xy / size, depth ) * 2.0 - 1.0, 1.0 );
            // The veil covers the floor and all things behind it. On the steep floor, one depth for a pixel is too rough to say so.
            gl_FragDepth = place.z / place.w > veilZ || place.y / place.w < floorY ? 1.0 : depth;
          }`,
        depthFunc: AlwaysDepth,
        toneMapped: false,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -1000
  }

  prepare(camera: Camera, veil: Veil | null) {
    const { toRoom, size, veilZ, floorY } = this.values
    toRoom.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert()
    size.value.set(this.target.width, this.target.height)
    veilZ.value = veil?.z ?? 0
    floorY.value = (veil?.floor ?? 0) + 2
  }

  dispose() {
    this.target.depthTexture?.dispose()
    this.target.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
