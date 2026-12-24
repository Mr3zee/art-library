// Sketch code. The parts of the book room that the sketches change: its materials, its objects, and its two surfaces.
import { bakeSurface, bakeSurfaces } from '../src/world/materials/surfaces.ts'
import { createFurnitureMaterials } from '../src/world/materials/furnitureMaterials.ts'
import { createItemMaterials } from '../src/world/materials/itemMaterials.ts'
import { createSharedMaterials } from '../src/world/materials/materials.ts'
import { LampObject } from '../src/world/objects/LampObject.ts'
import { room as description } from '../src/world/rooms/books/bookRoom.ts'

const { look } = description

export function createMaterials(renderer, tokens, isSlow, compiler) {
  const shared = createSharedMaterials(renderer, tokens, isSlow, compiler)
  const furniture = createFurnitureMaterials(renderer, tokens, look, shared, compiler)
  return { ...shared, ...furniture.materials, ...createItemMaterials(shared, tokens).materials, finish: () => { shared.finish(); furniture.finish() } }
}

export const allSurfaces = (baker, tokens) => ({ ...bakeSurfaces(baker, tokens), wallpaper: bakeSurface(baker, look.wall.surface), paint: bakeSurface(baker, look.lowerWall.surface) })
export const createBodies = (parts) => Object.fromEntries(Object.entries(description.objects).map(([name, object]) => [name, object.create({ look, lampBefore: null, ...parts })]))
export const createLamp = (parts) => new LampObject({ look, lampBefore: null, ...parts })
