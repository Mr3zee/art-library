import { Color } from 'three'
import { tokens } from '../../design/design.ts'
import { createPlainMaterial } from '../materials/solidMaterial.ts'

/** Polished black rubber, as penholders and the feet of bells have it: dark, with a sharp light. */
export const createEbonite = (isOnDesk: boolean) => createPlainMaterial({ color: tokens['color.rubber'], roughness: tokens['material.enamel.roughness'] }, isOnDesk)

const DEEP = 0.5
/** Ink that is so deep that only its surface has a light. */
export const createInk = () => createPlainMaterial({ color: new Color(tokens['color.night-ink.pen']).multiplyScalar(DEEP), roughness: tokens['material.bulb.roughness'] }, true)

const CLEAR = 0.22
/** Thick clear glass in front of dark ink: a cool gray with a sharp light. */
export const createGlass = () => createPlainMaterial({ color: new Color(tokens['color.night-paper.rule']).multiplyScalar(CLEAR), roughness: tokens['material.enamel.clearcoat-roughness'] }, true)
