import { AdditiveBlending, Color, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import { createPlainMaterial } from '../materials/solidMaterial.ts'

/** Polished black rubber, as penholders and the feet of bells have it: dark, with a sharp light. */
export const createEbonite = (isOnDesk: boolean) => createPlainMaterial({ color: tokens['color.rubber'], roughness: tokens['material.enamel.roughness'] }, isOnDesk)

const DEEP = 0.5
/** Ink that is so deep that only its surface has a light. */
export const createInk = () => createPlainMaterial({ color: new Color(tokens['color.night-ink.pen']).multiplyScalar(DEEP), roughness: tokens['material.bulb.roughness'] }, true)

/** The part of the light that clear glass gives back from its inside. */
const HAZE = 0.12

/**
 * Clear glass: it only adds its reflections to what is behind it. So the lamp is a sharp light on it, its edges are bright, and the ink shows
 * through.
 */
export function createGlass(): Material {
  const glass = createPlainMaterial({ color: new Color(tokens['color.night-paper.rule']).multiplyScalar(HAZE), roughness: tokens['material.enamel.clearcoat-roughness'], transparent: true, depthWrite: false, blending: AdditiveBlending }, true)
  const compile = glass.onBeforeCompile.bind(glass)
  glass.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer)
    // The source of the shader stays the one of all solid things, so the browser doesn't compile another one.
    Object.assign(shader, { opaque: true })
  }
  return glass
}
