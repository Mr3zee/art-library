import { DoubleSide, MeshDepthMaterial, MeshStandardMaterial, ShaderChunk, type IUniform, type WebGLProgramParametersWithUniforms } from 'three'
import type { Tokens } from '../../design/schema.ts'
import { setReach, setUniforms } from '../picture/reach.ts'
import type { Baker } from './bake.ts'
import { shareShadow } from './shadows.ts'

/** The different feathers in the picture, side by side. */
export const FEATHER_KINDS = 4

/**
 * Ostrich feathers: long soft barbs that leave the shaft in locks. The upper end of the picture is the tip. The tone goes
 * on where the feather ends, so the small versions of the picture have no dark line at the outline.
 *
 * `wave` and `from`: a barb leaves the shaft and bends to the tip. `alpha`: the barbs are close at the shaft and single at their ends.
 */
const source = /* glsl */ `
  vec4 surface(vec2 uv) {
    float column = uv.x * ${FEATHER_KINDS.toFixed(1)};
    int kind = int(floor(column));
    float x = (fract(column) - 0.5) * 2.0;
    int side = kind * 2 + (x < 0.0 ? 0 : 1);
    float reach = abs(x);
    float along = uv.y;
    float wave = noise(vec2(along * 11.0, reach * 2.5 + float(side) * 9.0), ivec2(512), 5) - 0.5;
    float from = along - 0.17 * pow(reach, 1.35) + wave * 0.05 * reach;
    float lockAt = from * 10.0 + 2.2 * noise(vec2(from * 9.0 + 9.0, float(side) * 7.0), ivec2(512), 15) + 40.0 + hash(ivec2(side, 1), 9);
    float lock = hash(ivec2(int(floor(lockAt)), side), 3);
    float edge = abs(fract(lockAt) - 0.5) * 2.0;
    float barbAt = from * 210.0 + 300.0;
    float barb = hash(ivec2(int(floor(barbAt)), side), 7);
    float thread = 0.5 - 0.5 * cos(fract(barbAt) * 6.28318);
    float outline = pow(max(0.0, sin(clamp(0.05 + from * 0.98, 0.0, 1.0) * 3.14159)), 0.5) * smoothstep(-0.05, 0.3, from);
    float length_ = 0.93 * outline * (0.74 + 0.26 * lock) * (0.7 + 0.3 * barb) * (1.0 - 0.14 * edge * edge);
    float share = reach / max(0.02, length_);
    float alpha = 1.0 - smoothstep(0.55, 1.0, share);
    alpha *= mix(1.0, 0.35 + 0.65 * thread, smoothstep(0.25, 0.8, share));
    alpha *= 1.0 - 0.45 * smoothstep(0.7, 1.0, edge) * smoothstep(0.15, 0.6, share);
    float shaft = (1.0 - smoothstep(0.01, 0.035, reach)) * (1.0 - smoothstep(0.8, 0.95, along));
    alpha = max(alpha, shaft) * smoothstep(0.0, 0.02, along) * (1.0 - smoothstep(0.96, 0.995, along));
    float tone = 0.5 + 0.2 * lock + 0.09 * thread + 0.12 * barb - 0.14 * smoothstep(0.55, 1.0, edge) + 0.05 * shaft;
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

const shapeFeathers = (shader: WebGLProgramParametersWithUniforms, bend: IUniform<number>) => {
  bendFeathers(shader, bend)
  // Both sides of a feather have the light of the whole head, which is round. Light also goes through thin barbs.
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <normal_fragment_begin>',
    'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;\ndiffuseColor.rgb *= 1.0 + 0.5 * pow(1.0 - abs(normal.z), 2.0);',
  )
}

/** Keeps the color of each beam, without the part that the surface reflects at once. */
const keepBeams = (chunk: string) => {
  const changed = chunk.replace(
    /(#if \( NUM_SPOT_LIGHTS > 0 \)[^]*?)((?:if \([^\n]*\) )?RE_Direct\( directLight,)/,
    `$1vBeam[ i ] = directLight.color * ( 1.0 - F_Schlick( material.specularColor, material.specularF90, saturate( dot( geometryViewDir, normalize( directLight.direction + geometryViewDir ) ) ) ) );
    $2`,
  )
  if (changed === chunk) throw new Error('three.js has another loop for its spotlights: compare `keepBeams` with its chunk `lights_fragment_begin`.')
  return changed
}

/**
 * Computes the light at the corners of the plumes and not in each pixel. Up to 27 plumes are one behind the other, and each pixel of each of them
 * would compute all lights: that was a quarter of the time of a complete picture. The light changes little inside of a plume. Only the angle to a
 * lamp does, at the plumes that the light touches from the side, so each pixel computes this angle itself.
 *
 * A corner has no neighbor pixels, so `dFdx` and `dFdy` are 0 there. They keep the type of their value: the chunk of three.js for a hemisphere light
 * takes a `float`, and with another type the shader doesn't compile and the feathers are missing.
 *
 * The feathers get no shadow, see DusterObject. The duster gets darker near the lamp, see TOO_NEAR_MM there, and so does its shine.
 */
const lightCorners = (shader: WebGLProgramParametersWithUniforms) => {
  // three.js gives these values only to the shader of the pixels.
  const { envMapMaxLod = 0 } = shader as unknown as { envMapMaxLod?: number }
  const kept = 'varying vec3 vSoft;\nvarying vec3 vShine;\nvarying vec3 vBeam[ NUM_SPOT_LIGHTS ];'
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      /* glsl */ `#include <common>
      #define ENVMAP_TYPE_PMREM
      #define ENVMAP_MAX_LOD ${envMapMaxLod.toFixed(1)}
      float noChange(float value) { return 0.0; }
      vec2 noChange(vec2 value) { return vec2(0.0); }
      vec3 noChange(vec3 value) { return vec3(0.0); }
      #define dFdx(x) noChange(x)
      #define dFdy(x) noChange(x)
      uniform float roughness;
      uniform float metalness;
      #if NUM_SPOT_LIGHT_MAPS > 0
        uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];
      #endif
      ${kept}
      #include <envmap_common_pars_fragment>
      #include <envmap_physical_pars_fragment>
      #include <lights_pars_begin>
      #include <lights_physical_pars_fragment>`,
    )
    .replace(
      '#include <fog_vertex>',
      /* glsl */ `
      #undef USE_SHADOWMAP
      vec3 normal = normalize(vNormal);
      vec3 nonPerturbedNormal = normal;
      vec4 diffuseColor = vec4(1.0);
      float roughnessFactor = roughness;
      float metalnessFactor = metalness;
      ReflectedLight reflectedLight = ReflectedLight(vec3(0.0), vec3(0.0), vec3(0.0), vec3(0.0));
      #include <lights_physical_fragment>
      ${keepBeams(ShaderChunk.lights_fragment_begin)}
      #include <lights_fragment_maps>
      #include <lights_fragment_end>
      vSoft = reflectedLight.indirectDiffuse;
      vShine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;`,
    )
  const { fragmentShader: pixels } = shader
  const [start, end] = [pixels.indexOf('#include <lights_physical_fragment>'), pixels.indexOf('vec3 outgoingLight =')]
  if (start < 0 || end < start) throw new Error('three.js adds up the light in another way: compare `lightCorners` with its shader `meshphysical`.')
  const light = /* glsl */ `
    vec3 beams = vec3(0.0);
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
      beams += vBeam[ i ] * saturate(dot(normal, normalize(spotLights[ i ].position + vViewPosition)));
    }
    #pragma unroll_loop_end
    vec3 totalDiffuse = diffuseColor.rgb * (vSoft + beams * RECIPROCAL_PI);
    vec3 totalSpecular = vShine * diffuse;
    `
  shader.fragmentShader = (pixels.slice(0, start) + light + pixels.slice(end)).replace('#include <common>', `#include <common>\n${kept}`)
}

/**
 * The material of the feather duster and its shadow. The feathers are drawn from the back to the front and are really
 * transparent, so a barb can be thinner than a pixel.
 */
export function createFeatherMaterials(baker: Baker, tokens: Tokens) {
  const map = baker.drawLook({ width: 512, height: 1024, source })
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
    shapeFeathers(shader, bend)
    lightCorners(shader)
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

/** The same feathers with all lights in each pixel. The tests compare the real material with it. */
export function createExactFeathers(look: MeshStandardMaterial, bend: IUniform<number>): MeshStandardMaterial {
  const exact = look.clone()
  exact.onBeforeCompile = (shader) => {
    shapeFeathers(shader, bend)
  }
  exact.customProgramCacheKey = () => 'feather-exact'
  return exact
}
