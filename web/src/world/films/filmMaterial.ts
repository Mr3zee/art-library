import { ConstantAlphaFactor, CustomBlending, OneMinusConstantAlphaFactor } from 'three'
import { createSolidMaterial } from '../materials/solidMaterial.ts'

/** The part of the light that the film keeps. A light thing behind it shows through a little, as with real film. */
const DENSE = 0.93

/**
 * The film of the leader: a glossy strip that lets a little light through. The graphics card mixes the light with one constant, so the film has the
 * shader of all solid things, and it compiles nothing.
 */
export function createFilmMaterial() {
  const material = createSolidMaterial({
    roughness: 0.13,
    transparent: true,
    blending: CustomBlending,
    blendSrc: ConstantAlphaFactor,
    blendDst: OneMinusConstantAlphaFactor,
    blendAlpha: DENSE,
  })
  const prepare = material.onBeforeCompile.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    prepare(shader, renderer)
    Object.assign(shader, { opaque: true })
  }
  return material
}
