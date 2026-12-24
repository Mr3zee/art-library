import { Color, DoubleSide, MeshPhysicalMaterial, Vector2, Material, type Texture, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { Area } from '../books/Actor.ts'
import type { RoomLook, WallColors } from '../rooms/RoomDescription.ts'
import { Baker } from './bake.ts'
import { createFeatherMaterials } from './featherMaterial.ts'
import type { SharedMaterials } from './materials.ts'
import type { PatientCompiler } from './patience.ts'
import { createHaloMaterial } from './softMaterials.ts'
import { createPlainMaterial, createShelfShadow, createSolidMaterial, shareSides, type ShelfUniforms } from './solidMaterial.ts'
import { bakeOak, bakeSurface } from './surfaces.ts'

export type FurnitureMaterials = ReturnType<typeof createFurnitureMaterials>['materials']

/**
 * Creates the materials of the furniture and of the objects of one room, with the pictures that only this room has. They live as long as the
 * room stands. `finish` draws the pictures, when the shaders are ready.
 */
export function createFurnitureMaterials(renderer: WebGLRenderer, tokens: Tokens, look: RoomLook, { surfaces, recipes, floorEnd }: SharedMaterials, compiler: PatientCompiler) {
  const baker = new Baker(renderer)
  const [upper, lower] = [bakeSurface(baker, look.wall.surface), bakeSurface(baker, look.lowerWall.surface)]
  const grain = look.wood === 'as the desk' ? surfaces.oak : bakeOak(baker, tokens, look.wood)
  const feathers = createFeatherMaterials(baker, tokens)
  baker.compile(compiler)
  const shelves: Record<Area, ShelfUniforms> = {
    bookcase: { uRange: { value: [0, 0] }, uRow: { value: [1, 0] } },
    cart: { uRange: { value: [0, 0] }, uRow: { value: [1, 0] } },
  }
  const { wood, brass, paper, message } = recipes
  const createHand = () => {
    const { color, metalness, roughness } = look.hand
    return Object.assign(brass(), { color: new Color(color), metalness, roughness })
  }

  const all = {
    wood: wood(undefined, false, grain),
    shelfWood: { bookcase: wood(shelves.bookcase, false, grain), cart: wood(shelves.cart, false, grain) },
    darkBrass: createSolidMaterial({ color: tokens['color.brass.dark'], metalness: tokens['material.tarnish.metalness'], roughness: tokens['material.tarnish.roughness'] }),
    brass: brass(),
    /** What the hand uses: a cord, a bell, a grip. */
    hand: createHand(),
    shelfBrass: brass(shelves.bookcase),
    label: paper(shelves.bookcase),
    tag: paper(),
    drawerLabel: paper(),
    counter: paper(),
    cartCounter: paper(),
    sign: paper(),
    /** The back of the sign. It has the picture of `sign`. */
    refusal: message(),
    note: message(),
    bellCard: paper(),
    /** The cover of the address book. */
    bookCloth: createSolidMaterial(
      { color: new Color(tokens['color.ribbon.dropped']).multiplyScalar(0.8), roughness: tokens['material.cloth.roughness'], normalMap: surfaces.cloth.normal },
      { detail: surfaces.cloth.detail, tile: surfaces.cloth.tile },
    ),
    crateTag: paper(),
    spareLabel: paper(),
    /** Rough boards without wax. */
    crate: createSolidMaterial(
      { map: surfaces.oak.color, color: new Color(tokens['color.crate']).multiplyScalar(1.5), normalMap: surfaces.oak.normal, roughness: tokens['material.crate.roughness'] },
      { hasRoots: true, wear: tokens['texture.wear.strength'] },
    ),
    shelfShadow: { bookcase: createShelfShadow(shelves.bookcase), cart: createShelfShadow(shelves.cart) },
    wall: createSolidMaterial(
      { color: look.wall.color, roughness: tokens['material.wallpaper.roughness'], normalMap: upper.normal },
      { detail: upper.detail, tile: upper.tile },
    ),
    wainscot: createSolidMaterial(
      { color: look.lowerWall.color, roughness: tokens['material.paint.roughness'], normalMap: lower.normal },
      { detail: lower.detail, tile: lower.tile },
    ),
    floor: createSolidMaterial(
      {
        map: surfaces.oak.color,
        color: new Color(look.floor).multiplyScalar(1.6),
        normalMap: surfaces.oak.normal,
        roughness: tokens['material.floor.roughness'],
      },
      { hasRoots: true, wear: tokens['texture.wear.strength'], end: floorEnd },
    ),
    enamel: new MeshPhysicalMaterial({
      color: look.lampShade,
      roughness: tokens['material.enamel.roughness'] * 1.4,
      clearcoat: tokens['material.enamel.clearcoat'],
      clearcoatRoughness: tokens['material.enamel.roughness'] * 0.4,
      side: DoubleSide,
    }),
    enamelRim: new MeshPhysicalMaterial({
      color: tokens['color.paper.light'],
      roughness: tokens['material.enamel.roughness'],
      clearcoat: tokens['material.enamel.clearcoat'],
      clearcoatRoughness: tokens['material.enamel.clearcoat-roughness'],
      emissive: tokens['color.light'],
    }),
    enamelInside: createPlainMaterial({
      color: tokens['color.paper.light'],
      roughness: tokens['material.shade-inside.roughness'],
      side: DoubleSide,
      emissive: tokens['color.light'],
    }),
    bulb: createPlainMaterial({ color: tokens['color.paper.light'], roughness: tokens['material.bulb.roughness'], emissive: tokens['color.light'] }),
    halo: createHaloMaterial(tokens['color.light']),
    brassRing: createPlainMaterial({ color: tokens['color.brass.base'], metalness: tokens['material.brass.metalness'], roughness: tokens['material.brass.roughness'] }),
    cord: createPlainMaterial({ color: tokens['color.cord'], roughness: tokens['material.cord.roughness'] }),
    felt: createPlainMaterial({
      color: tokens['color.ribbon.dropped'],
      roughness: tokens['material.felt.roughness'],
      normalMap: surfaces.cloth.normal,
      normalScale: new Vector2(0.5, 0.5),
    }),
    feather: feathers.look,
    featherShadow: feathers.shadow,
  }
  for (const material of [all.enamel, all.enamelRim]) {
    material.onBeforeCompile = shareSides
    material.customProgramCacheKey = () => 'enamel'
  }
  /** The counter of a lever with its picture. */
  const counterOf = (area: Area, picture: Texture) => {
    const material = area === 'bookcase' ? all.counter : all.cartCounter
    material.map = picture
    material.needsUpdate = true
    return material
  }
  /** The colors are values of the materials, so nothing compiles again. */
  const paintWalls = ({ wall, lowerWall }: WallColors) => {
    all.wall.color.set(wall)
    all.wainscot.color.set(lowerWall)
  }
  return {
    materials: { ...all, shelves, counterOf, paintWalls, featherBend: feathers.bend },
    finish: () => {
      baker.finish()
    },
    dispose: () => {
      baker.dispose()
      disposeMaterials(all)
    },
  }
}

/** Releases materials and groups of materials. */
export function disposeMaterials(all: Record<string, Material | Record<string, Material>>) {
  for (const value of Object.values(all)) {
    const materials = value instanceof Material ? [value] : Object.values(value)
    for (const material of materials) material.dispose()
  }
}
