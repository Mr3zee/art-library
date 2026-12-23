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
  /**
   * GLSL with a function `vec4 surface(vec2 uv)`. It must repeat at the edges of the tile. The first picture is its
   * result. For the second one, `isRelief` is true and the alpha channel is the height in millimeters.
   */
  source: string
  uniforms?: Record<string, IUniform>
  relief: { widthMm: number; heightMm: number; strength: number }
}

/**
 * A graphics card draws a picture of `measure` in a few milliseconds, and a weak one in about 20. Without a graphics card,
 * the processor needs about half a second.
 */
const SLOW_MS = 120
/** The sides of the pictures without a graphics card. All pictures together need about 15 seconds there with the full size. */
const SLOW_SCALE = 0.5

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
  /** The processor draws the pictures, or the graphics card is as slow. */
  isSlow = false

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer
    this.scene.add(this.quad)
  }

  /** Draws the look of a surface and its normal map. One shader draws both, because a browser compiles it slowly. */
  draw(bake: Bake): { look: Texture; normal: Texture } {
    const [look, normal] = this.render(bake, [false, true])
    if (!look || !normal) throw new Error('A surface has two pictures.')
    return { look, normal }
  }

  /**
   * Draws a surface as `draw` and measures the time, so the other pictures can be smaller on a slow computer. The first
   * picture includes the compile of the shader, so only the second one counts.
   */
  measure(bake: Bake): { look: Texture; normal: Texture } {
    const pixel = new Uint8Array(4)
    const finish = (target: WebGLRenderTarget | undefined) => {
      if (target) this.renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel)
      return performance.now()
    }
    let start = 0
    const [look, normal] = this.render(bake, [false, true], (target, isLast) => {
      if (isLast) this.isSlow = finish(target) - start > SLOW_MS
      else start = finish(target)
    })
    if (!look || !normal) throw new Error('A surface has two pictures.')
    return { look, normal }
  }

  /** Draws only the look, for a surface without a normal map. */
  drawLook(bake: Omit<Bake, 'relief'>): Texture {
    const [look] = this.render({ ...bake, relief: { widthMm: 1, heightMm: 1, strength: 0 } }, [false])
    if (!look) throw new Error('A surface has a picture.')
    return look
  }

  private render({ width, height, source, uniforms = {}, relief }: Bake, reliefs: readonly boolean[], onDrawn?: (target: WebGLRenderTarget, isLast: boolean) => void): Texture[] {
    const scale = this.isSlow ? SLOW_SCALE : 1
    const size = [width * scale, height * scale] as const
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...uniforms,
        uTexel: { value: [1 / size[0], 1 / size[1]] },
        uSlope: { value: [(relief.strength * size[0]) / relief.widthMm, (relief.strength * size[1]) / relief.heightMm] },
        isRelief: { value: false },
      },
      vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp float;
        in vec2 vUv;
        out vec4 result;
        uniform vec2 uTexel;
        uniform vec2 uSlope;
        uniform bool isRelief;
        ${noiseChunk}
        ${source}
        void main() {
          vec4 here = surface(vUv);
          if (!isRelief) {
            result = here;
            return;
          }
          float right = surface(vUv + vec2(uTexel.x, 0.0)).a;
          float above = surface(vUv + vec2(0.0, uTexel.y)).a;
          vec3 normal = normalize(vec3((here.a - right) * uSlope.x, (here.a - above) * uSlope.y, 1.0));
          result = vec4(normal * 0.5 + 0.5, 1.0);
        }`,
    })
    this.quad.material = material
    const before = this.renderer.getRenderTarget()
    const pictures = reliefs.map((isRelief, index) => {
      const target = new WebGLRenderTarget(size[0], size[1], {
        wrapS: RepeatWrapping,
        wrapT: RepeatWrapping,
        minFilter: LinearMipmapLinearFilter,
        magFilter: LinearFilter,
        generateMipmaps: true,
        anisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
        depthBuffer: false,
      })
      const flag = material.uniforms['isRelief']
      if (flag) flag.value = isRelief
      this.renderer.setRenderTarget(target)
      this.renderer.render(this.scene, this.camera)
      this.targets.push(target)
      onDrawn?.(target, index === reliefs.length - 1)
      return target.texture
    })
    this.renderer.setRenderTarget(before)
    material.dispose()
    return pictures
  }

  dispose() {
    this.quad.geometry.dispose()
    for (const target of this.targets) target.dispose()
  }
}
