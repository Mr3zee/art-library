import { CustomToneMapping, ShaderChunk, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'

/** The eye sees almost no color in the light of the moon. This part of the color goes away. */
const LOST_COLOR = 0.84
/**
 * In the dark, the eye sees the difference between pale and dark things much weaker than in the light. A dark thing keeps
 * its place, multiplied by `lift`, and a pale thing comes near to `lift / squeeze`. So a paper is only a little brighter
 * than the wood below it.
 */
const DARK_SIGHT = { lift: 1.7, squeeze: 22 }
/** Things that are brighter than this give light themselves, such as the wire of the bulb and the line of the focus. */
const GLOWING = { from: 0.75, to: 1 }

/** The tone mapping of the canvas. It needs `createEye`. */
export const EYE_TONE_MAPPING = CustomToneMapping

/** From 0 in the light of the lamp to 1 when the eye is used to the night. */
export type Eye = (night: number) => void

/**
 * The tone mapping with the look of the room at night: pale things sink to the level of the dark ones, and all things lose
 * their color. A lit place, such as the desk, keeps both.
 *
 * A thing with `uOwnLight` of 1 has a light of its own at night: the desk with its lamp, and a paper in front of the reader. A shader can set `ownShare`
 * for the parts of a thing that have less of it.
 *
 * All materials read the exposure, so the state of the eye travels in it: 1 is the light of the lamp, and 2 is the night.
 */
export function createEye(renderer: WebGLRenderer, tokens: Tokens): Eye {
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
    /vec3 CustomToneMapping\([^]*$/,
    /* glsl */ `uniform float uOwnLight;
    float ownShare = 1.0;
    vec3 CustomToneMapping( vec3 color ) {
      vec3 seen = NeutralToneMapping( color * ${glsl(tokens['light.exposure'])} / toneMappingExposure );
      const vec3 TONE = vec3( 0.2126, 0.7152, 0.0722 );
      float dark = ( toneMappingExposure - 1.0 ) * ( 1.0 - uOwnLight * ownShare ) * ( 1.0 - smoothstep( ${glsl(GLOWING.from)}, ${glsl(GLOWING.to)}, dot( color, TONE ) ) );
      // The rods of the eye see blue better than red, and what they see looks blue.
      vec3 gray = dot( seen, vec3( 0.12, 0.64, 0.24 ) ) * vec3( 0.7, 1.0, 1.42 );
      seen = mix( seen, gray, dark * ${glsl(LOST_COLOR)} );
      seen *= mix( 1.0, ${glsl(DARK_SIGHT.lift)} / ( 1.0 + ${glsl(DARK_SIGHT.squeeze)} * dot( seen, TONE ) ), dark );
      return seen;
    }\n`,
  )
  const see: Eye = (night) => {
    renderer.toneMappingExposure = 1 + night
  }
  see(1)
  return see
}

const glsl = (value: number) => value.toFixed(4)
