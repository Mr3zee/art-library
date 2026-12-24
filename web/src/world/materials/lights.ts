import { ShaderChunk } from 'three'

/**
 * Lets the graphics card skip a light that gives nothing to a pixel: the moon in the light of the lamp, the lamp at night, the cone of the
 * bulb outside of its circle, and a light behind something else. Without it, three.js computes the reflection of each light for each pixel and
 * multiplies it by 0. The picture is the same, except for the rounding of single pixels.
 */
export function skipDarkLights() {
  const compute = 'RE_Direct( directLight,'
  const skip = 'if ( directLight.visible && directLight.color != vec3( 0.0 ) ) '
  const { lights_fragment_begin: chunk } = ShaderChunk
  if (!chunk.includes(skip)) ShaderChunk.lights_fragment_begin = chunk.replaceAll(compute, `${skip}${compute}`)
}
