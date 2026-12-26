import type { MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { createPlainMaterial } from '../materials/solidMaterial.ts'

/** Polished black rubber, as penholders and the feet of bells have it: dark, with a sharp light. */
export const createEbonite = (isOnDesk: boolean) => createPlainMaterial({ color: tokens['color.rubber'], roughness: tokens['material.enamel.roughness'] }, isOnDesk)

/** Ink that is so deep that only its surface has a light. */
export const createInk = () => createPlainMaterial({ color: tokens['color.night-ink.pen'], roughness: tokens['material.bulb.roughness'] }, true)

/** How much the glass covers: where the reader looks straight through it, and at its edges, where the way through the glass is long. */
const GLASS = { middle: 0.1, edge: 0.62 } as const

/** Clear glass with a cool gray. The ink and the desk show through it, and its lights are as strong as the ones of a solid thing. */
export function createGlass(): MeshStandardMaterial {
  const material = createPlainMaterial({ color: tokens['color.night-paper.rule'], roughness: tokens['material.enamel.clearcoat-roughness'], transparent: true, depthWrite: false }, true)
  const [compile, key] = [material.onBeforeCompile.bind(material), material.customProgramCacheKey.bind(material)]
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float across = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
      vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
      diffuseColor.a = clamp(mix(${String(GLASS.middle)}, ${String(GLASS.edge)}, across * across * across) + max(shine.r, max(shine.g, shine.b)), 0.0, 1.0);
      #include <opaque_fragment>`)
  }
  material.customProgramCacheKey = () => [key(), 'glass'].join('-')
  return material
}
