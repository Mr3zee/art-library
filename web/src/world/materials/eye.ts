import { CustomToneMapping, ShaderChunk, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'

/** The eye sees less color in the dark. This part of the color goes away in the darkest places of the night. */
const LOST_COLOR = '0.62'

/** The tone mapping of the canvas. It needs `createEye`. */
export const EYE_TONE_MAPPING = CustomToneMapping

/** From 0 in the light of the lamp to 1 when the eye is used to the night. */
export type Eye = (night: number) => void

/**
 * The tone mapping with the look of dark places at night: they lose their color, and blue stays the longest. A lit place,
 * such as the desk, keeps its color.
 *
 * All materials read the exposure, so the state of the eye travels in it: 1 is the light of the lamp, and 2 is the night.
 */
export function createEye(renderer: WebGLRenderer, tokens: Tokens): Eye {
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
    /vec3 CustomToneMapping\([^]*$/,
    /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
      float night = toneMappingExposure - 1.0;
      float tone = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
      vec3 gray = dot( color, vec3( 0.12, 0.64, 0.24 ) ) * vec3( 0.82, 0.98, 1.3 );
      color = mix( color, gray, night * ${LOST_COLOR} * ( 1.0 - smoothstep( 0.02, 0.16, tone ) ) );
      return NeutralToneMapping( color * ${tokens['light.exposure'].toFixed(4)} / toneMappingExposure );
    }\n`,
  )
  const see: Eye = (night) => {
    renderer.toneMappingExposure = 1 + night
  }
  see(1)
  return see
}
