import {
  GLSL3,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type IUniform,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { noiseChunk } from './noiseChunk.ts'

export interface Bake {
  width: number
  height: number
  /** GLSL with a function `vec4 surface(vec2 uv)`. It must repeat at the edges of the tile. */
  source: string
  uniforms?: Record<string, IUniform>
  /** `surface` returns the height in millimeters in the alpha channel, and the texture is its normal map. */
  relief?: { widthMm: number; heightMm: number; strength: number }
}

/**
 * Draws the textures of the materials on the graphics card, one time. There are no image files. The sheets
 * have mipmaps, so a fine weave becomes smooth in a small view and has no moiré.
 */
export class Baker {
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly scene = new Scene()
  private readonly quad = new Mesh(new PlaneGeometry(2, 2))
  private readonly targets: WebGLRenderTarget[] = []
  private readonly renderer: WebGLRenderer
  private readonly quality: number

  /** @param quality from 0 to 1, the size of the textures for a weak graphics card */
  constructor(renderer: WebGLRenderer, quality: number) {
    this.renderer = renderer
    this.quality = quality
    this.scene.add(this.quad)
  }

  draw({ width, height, source, uniforms = {}, relief }: Bake): Texture {
    const target = new WebGLRenderTarget(Math.round(width * this.quality), Math.round(height * this.quality), {
      wrapS: RepeatWrapping,
      wrapT: RepeatWrapping,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      anisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
      depthBuffer: false,
    })
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...uniforms,
        uTexel: { value: [1 / target.width, 1 / target.height] },
        uSlope: {
          value: relief
            ? [(relief.strength * target.width) / relief.widthMm, (relief.strength * target.height) / relief.heightMm]
            : [0, 0],
        },
      },
      vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp float;
        in vec2 vUv;
        out vec4 result;
        uniform vec2 uTexel;
        uniform vec2 uSlope;
        ${noiseChunk}
        ${source}
        void main() {
          ${
            relief
              ? `float here = surface(vUv).a;
                 float right = surface(vUv + vec2(uTexel.x, 0.0)).a;
                 float above = surface(vUv + vec2(0.0, uTexel.y)).a;
                 vec3 normal = normalize(vec3((here - right) * uSlope.x, (here - above) * uSlope.y, 1.0));
                 result = vec4(normal * 0.5 + 0.5, 1.0);`
              : 'result = surface(vUv);'
          }
        }`,
    })
    this.quad.material = material
    const before = this.renderer.getRenderTarget()
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
    this.renderer.setRenderTarget(before)
    material.dispose()
    this.targets.push(target)
    return target.texture
  }

  dispose() {
    this.quad.geometry.dispose()
    for (const target of this.targets) target.dispose()
  }
}
