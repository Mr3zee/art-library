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
import type { PatientCompiler } from './patience.ts'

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

interface Sheet {
  material: ShaderMaterial
  isRelief: boolean
  target: WebGLRenderTarget
}

/**
 * Draws the textures of the materials on the graphics card, one time. There are no image files. The sheets
 * have mipmaps, so a fine weave becomes smooth in a small view and has no moiré.
 *
 * `draw` returns a texture at once, but it is empty. After `compile`, the shaders need some time. Then `finish` draws all textures.
 */
export class Baker {
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly scene = new Scene()
  private readonly quad = new Mesh(new PlaneGeometry(2, 2))
  private readonly targets: WebGLRenderTarget[] = []
  private readonly waiting: Sheet[] = []
  private readonly renderer: WebGLRenderer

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

  /** Draws only the look, for a surface without a normal map. */
  drawLook(bake: Omit<Bake, 'relief'>): Texture {
    const [look] = this.render({ ...bake, relief: { widthMm: 1, heightMm: 1, strength: 0 } }, [false])
    if (!look) throw new Error('A surface has a picture.')
    return look
  }

  private render({ width, height, source, uniforms = {}, relief }: Bake, reliefs: readonly boolean[]): Texture[] {
    const size = [width, height] as const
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
    return reliefs.map((isRelief) => {
      const target = new WebGLRenderTarget(size[0], size[1], {
        wrapS: RepeatWrapping,
        wrapT: RepeatWrapping,
        minFilter: LinearMipmapLinearFilter,
        magFilter: LinearFilter,
        generateMipmaps: true,
        anisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
        depthBuffer: false,
      })
      this.targets.push(target)
      this.waiting.push({ material, isRelief, target })
      return target.texture
    })
  }

  /** Names the shaders of the textures. */
  compile(compiler: PatientCompiler) {
    for (const { material, target } of this.waiting) compiler.add(this.quad, this.camera, { material, target })
  }

  /** Draws the textures. */
  finish() {
    for (const { target } of this.eachSheet()) {
      this.renderer.setRenderTarget(target)
      this.renderer.render(this.scene, this.camera)
    }
    for (const { material } of this.waiting) material.dispose()
    this.waiting.length = 0
  }

  private *eachSheet() {
    const before = this.renderer.getRenderTarget()
    for (const sheet of this.waiting) {
      this.quad.material = sheet.material
      const flag = sheet.material.uniforms['isRelief']
      if (flag) flag.value = sheet.isRelief
      yield sheet
    }
    this.renderer.setRenderTarget(before)
  }

  dispose() {
    this.quad.geometry.dispose()
    for (const { material } of this.waiting) material.dispose()
    for (const target of this.targets) target.dispose()
  }
}
