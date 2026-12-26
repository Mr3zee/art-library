import { DoubleSide } from 'three'
import type { Tokens } from '../../design/schema.ts'
import { createSolidMaterial, type NightUniforms, type ShelfUniforms } from './solidMaterial.ts'
import type { Oak, Surfaces } from './surfaces.ts'

export type Recipes = ReturnType<typeof createRecipes>

/** The usual materials of a thing. A thing in the opening of a shelf needs the values of the shelf. */
export function createRecipes(surfaces: Surfaces, tokens: Tokens, night: NightUniforms) {
  const wood = (shelf?: ShelfUniforms, isOnDesk = false, oak: Oak = surfaces.oak) =>
    createSolidMaterial(
      {
        map: oak.color,
        normalMap: oak.normal,
        roughness: tokens['material.wood.roughness'],
      },
      { hasRoots: true, wear: tokens['texture.wear.strength'], isOnDesk, ...(shelf ? { shelf } : {}) },
    )
  const brass = (shelf?: ShelfUniforms, isOnDesk = false) =>
    createSolidMaterial(
      {
        color: tokens['color.brass.base'],
        metalness: tokens['material.brass.metalness'],
        roughness: tokens['material.brass.roughness'],
        normalMap: surfaces.brass.normal,
      },
      { detail: surfaces.brass.detail, tile: surfaces.brass.tile, isMetal: true, isOnDesk, ...(shelf ? { shelf } : {}) },
    )
  /** Paper with a printed text. Each sheet shows its own part of the picture. */
  const paper = (shelf?: ShelfUniforms, isOnDesk = false) =>
    createSolidMaterial(
      { color: tokens['color.paper.base'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal, side: DoubleSide },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, hasPictures: true, isOnDesk, ...(shelf ? { shelf } : {}) },
    )

  /** A paper that tells the reader something. It keeps enough light to read in each light of the room. */
  const message = () =>
    createSolidMaterial(
      { color: tokens['color.paper.base'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal, side: DoubleSide },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, hasPictures: true, night },
    )
  return { wood, brass, paper, message }
}
