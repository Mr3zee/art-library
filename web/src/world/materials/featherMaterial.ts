import { DoubleSide, MeshDepthMaterial, MeshStandardMaterial, type IUniform, type WebGLProgramParametersWithUniforms } from 'three'
import type { Tokens } from '../../design/schema.ts'
import { setReach, setUniforms } from '../picture/reach.ts'
import type { Baker } from './bake.ts'
import { shareShadow } from './shadows.ts'

/** The different feathers in the picture, side by side. */
export const FEATHER_KINDS = 4

/**
 * Ostrich feathers: long soft barbs that leave the shaft in locks. The upper end of the picture is the tip. The tone goes
 * on where the feather ends, so the small versions of the picture have no dark line at the outline.
 */
const source = /* glsl */ `
  vec4 surface(vec2 uv) {
    float column = uv.x * ${FEATHER_KINDS.toFixed(1)};
    int kind = int(floor(column));
    float x = (fract(column) - 0.5) * 2.0;
    int side = kind * 2 + (x < 0.0 ? 0 : 1);
    float reach = abs(x);
    float along = uv.y;
    // A barb leaves the shaft and bends to the tip.
    float wave = noise(vec2(along * 11.0, reach * 2.5 + float(side) * 9.0), ivec2(512), 5) - 0.5;
    float from = along - 0.17 * pow(reach, 1.35) + wave * 0.16 * reach;
    float lockAt = from * 17.0 + 2.2 * noise(vec2(from * 9.0 + 9.0, float(side) * 7.0), ivec2(512), 15) + 40.0 + hash(ivec2(side, 1), 9);
    float lock = hash(ivec2(int(floor(lockAt)), side), 3);
    float edge = abs(fract(lockAt) - 0.5) * 2.0;
    float barbAt = from * 118.0 + 200.0;
    float barb = hash(ivec2(int(floor(barbAt)), side), 7);
    float thread = 0.5 - 0.5 * cos(fract(barbAt) * 6.28318);
    float outline = pow(max(0.0, sin(clamp(0.05 + from * 0.98, 0.0, 1.0) * 3.14159)), 0.5) * smoothstep(-0.05, 0.3, from);
    float length_ = 0.93 * outline * (0.62 + 0.38 * lock) * (0.8 + 0.2 * barb) * (1.0 - 0.3 * edge * edge);
    float share = reach / max(0.02, length_);
    float alpha = 1.0 - smoothstep(0.55, 1.0, share);
    // The barbs are close at the shaft and single at their ends.
    alpha *= mix(1.0, 0.35 + 0.65 * thread, smoothstep(0.25, 0.8, share));
    alpha *= 1.0 - 0.75 * smoothstep(0.7, 1.0, edge) * smoothstep(0.15, 0.6, share);
    float shaft = (1.0 - smoothstep(0.01, 0.035, reach)) * (1.0 - smoothstep(0.8, 0.95, along));
    alpha = max(alpha, shaft) * smoothstep(0.0, 0.02, along) * (1.0 - smoothstep(0.96, 0.995, along));
    float tone = 0.4 + 0.24 * lock + 0.22 * thread + 0.14 * barb - 0.16 * smoothstep(0.55, 1.0, edge) + 0.05 * shaft;
    return vec4(vec3(tone), alpha);
  }`

/** A point of the picture that no light goes through, in the first feather. */
export const SOLID_UV = [0.5 / FEATHER_KINDS, 0.5] as const

/**
 * The feathers are soft, so they stay behind the handle. `soft` is how far a point can go.
 */
const bendFeathers = (shader: WebGLProgramParametersWithUniforms, bend: IUniform<number>) => {
  shader.uniforms['uBend'] = bend
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float soft;\nuniform float uBend;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.x += uBend * soft;\ntransformed.y += uBend * uBend * soft * 0.4;')
}

/**
 * The material of the feather duster and its shadow. The feathers are drawn from the back to the front and are really
 * transparent, so a barb can be thinner than a pixel.
 */
export function createFeatherMaterials(baker: Baker, tokens: Tokens) {
  const map = baker.drawLook({ width: 512, height: 512, source })
  const bend: IUniform<number> = { value: 0 }
  const look = new MeshStandardMaterial({
    map,
    roughness: tokens['material.feather.roughness'],
    side: DoubleSide,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    // Otherwise three.js draws all back faces before all front faces, and the order of the feathers is lost.
    forceSinglePass: true,
  })
  look.onBeforeCompile = (shader) => {
    bendFeathers(shader, bend)
    // Both sides of a feather have the light of the whole head, which is round. Light also goes through thin barbs.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;\ndiffuseColor.rgb *= 1.0 + 0.5 * pow(1.0 - abs(normal.z), 2.0);',
    )
  }
  setUniforms(look, { bend })
  // `soft` is the length of a plume at most, and the tips also go up a little.
  setReach(look, { spare: () => Math.abs(bend.value) * tokens['size.duster'], isForm: true })
  look.customProgramCacheKey = () => 'feather'
  const shadow = new MeshDepthMaterial({ side: DoubleSide })
  shadow.onBeforeCompile = (shader) => {
    shareShadow(shader, true)
    bendFeathers(shader, bend)
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', 'if (diffuseColor.a < 0.45) discard;')
  }
  shadow.customProgramCacheKey = () => 'feather-shadow'
  return { look, shadow, bend }
}
