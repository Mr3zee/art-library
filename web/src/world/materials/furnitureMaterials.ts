import { Color, DoubleSide, MeshPhysicalMaterial, Vector2, Material, type Texture, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'
import ways from '../../design/ways.colors.json' with { type: 'json' }
import type { Area } from '../books/Actor.ts'
import type { PaintLook, RoomLook, WallColors } from '../rooms/RoomDescription.ts'
import { Baker } from './bake.ts'
import { createFeatherMaterials } from './featherMaterial.ts'
import type { SharedMaterials } from './materials.ts'
import type { PatientCompiler } from './patience.ts'
import { createHaloMaterial } from './softMaterials.ts'
import { createPlainMaterial, createShelfShadow, createSolidMaterial, shareSides, type ShelfUniforms, type NightUniforms } from './solidMaterial.ts'
import { bakeOak, bakeSurface } from './surfaces.ts'

export type FurnitureMaterials = ReturnType<typeof createFurnitureMaterials>['materials']

/** The way from the bulb to the rim along the inner side of a shade. */
const SHADE_MM = 110

/**
 * Creates the materials of the furniture and of the objects of one room, with the pictures that only this room has. They live as long as the
 * room stands. `finish` draws the pictures, when the shaders are ready.
 */
export function createFurnitureMaterials(renderer: WebGLRenderer, tokens: Tokens, look: RoomLook, shared: SharedMaterials, compiler: PatientCompiler) {
  const { surfaces, recipes, floorEnd, bookNight, night } = shared
  const baker = new Baker(renderer)
  const [upper, lower] = [bakeSurface(baker, look.wall.surface), bakeSurface(baker, look.lowerWall.surface)]
  const grain = look.wood === 'as the desk' ? surfaces.oak : bakeOak(baker, tokens, look.wood)
  const boards = typeof look.floor === 'string' ? surfaces.oak : bakeOak(baker, tokens, look.floor)
  const feathers = createFeatherMaterials(baker, tokens)
  baker.compile(compiler)
  const shelves: Record<Area, ShelfUniforms> = {
    bookcase: { uRange: { value: [0, 0] }, uRow: { value: [1, 0] } },
    cart: { uRange: { value: [0, 0] }, uRow: { value: [1, 0] } },
  }
  const { wood, brass, paper, message, felt } = recipes
  const createHand = () => {
    const { color, metalness, roughness } = look.hand
    return Object.assign(brass(), { color: new Color(color), metalness, roughness })
  }

  const paint = ({ color, metalness, roughness, isBrushed = false, isMetal = false }: PaintLook, shelf?: ShelfUniforms) =>
    createSolidMaterial(
      { color, metalness, roughness, ...(isBrushed ? { normalMap: surfaces.brass.normal } : {}) },
      { isMetal, ...(isBrushed ? { detail: surfaces.brass.detail, tile: surfaces.brass.tile } : {}), ...(shelf ? { shelf } : {}) },
    )
  const { tape, metal } = look.label
  /** The words on a label. The picture has the color of the tape, so the material is white. */
  const label = (shelf?: ShelfUniforms) =>
    tape ? createSolidMaterial({ color: 'white', roughness: tape.roughness, side: DoubleSide }, { hasPictures: true, ...(shelf ? { shelf } : {}) }) : paper(shelf)
  /** The night light of the card beside the bell. It is weaker than on a paper in the hand, so the card doesn't glow beside the other things of the room. */
  const dimPage = new Color()
  const bellNight: NightUniforms = {
    uNight: night.uNight,
    uNightPage: { get value() { return dimPage.copy(night.uNightPage.value).multiplyScalar(0.5) } },
    uDayPage: night.uDayPage,
  }
  /** A label with a light of its own. */
  const card = (light: NightUniforms) =>
    tape
      ? createSolidMaterial({ color: 'white', roughness: tape.roughness, side: DoubleSide }, { hasPictures: true, night: light })
      : createSolidMaterial(
          { color: tokens['color.paper.base'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal, side: DoubleSide },
          { detail: surfaces.paper.detail, tile: surfaces.paper.tile, hasPictures: true, night: light },
        )
  const holderOf = (shelf?: ShelfUniforms) => (metal === 'brass' ? brass(shelf) : paint(metal, shelf))

  /** A tape that the user types on. Paper in the hand has the material of the other papers. */
  const blankTape = tape && createSolidMaterial({ color: tape.ground, roughness: tape.roughness })

  /** Glass that melted on steel: it shines, and it is a little uneven. */
  const glaze = { roughness: 0.2, normalMap: surfaces.paper.normal, normalScale: new Vector2(0.1, 0.1) }
  const createWayLamp = () => createSolidMaterial({ color: ways.arrow, roughness: 0.46, emissive: ways.lamp, emissiveIntensity: 0 })

  const all = {
    wood: wood(undefined, false, grain),
    shelfWood: { bookcase: wood(shelves.bookcase, false, grain), cart: wood(shelves.cart, false, grain) },
    darkBrass: createSolidMaterial({ color: tokens['color.brass.dark'], metalness: tokens['material.tarnish.metalness'], roughness: tokens['material.tarnish.roughness'] }, { isMetal: true }),
    brass: brass(),
    /** What the hand uses: a cord, a bell, a grip. */
    hand: createHand(),
    shelfBrass: brass(shelves.bookcase),
    label: label(shelves.bookcase),
    /** The holder of a label, on a shelf and everywhere else. */
    shelfHolder: holderOf(shelves.bookcase),
    holder: holderOf(),
    tag: paper(),
    drawerLabel: label(),
    counter: paper(),
    cartCounter: paper(),
    sign: label(),
    /** The back of the sign. It has the picture of `sign`. */
    refusal: message(),
    note: message(),
    /** The card beside the bell. By night, it keeps enough light to show its fold and its cut edges. */
    bellCard: card(bellNight),
    /** The cover of the address book. Its threads are fine, so their relief is low. */
    bookCloth: createSolidMaterial(
      { color: new Color(look.bookCloth).multiplyScalar(0.8), roughness: tokens['material.cloth.roughness'], normalMap: surfaces.cloth.normal, normalScale: new Vector2(0.3, 0.3) },
      { detail: surfaces.cloth.detail, tile: surfaces.cloth.tile, night: bookNight },
    ),
    /** The word on its cover. It has the picture of `bellCard`. */
    bookCard: card(bookNight),
    crateTag: paper(),
    spareLabel: label(),
    /** The words on the signs of the ways. The picture has the color of the enamel. */
    waySign: createSolidMaterial({ ...glaze, color: 'white', side: DoubleSide }, { hasPictures: true, tile: surfaces.paper.tile, raised: 0.35 }),
    wayEnamel: createSolidMaterial({ ...glaze, color: ways.enamel }, { tile: surfaces.paper.tile }),
    /** The arrow of each sign has a lamp behind it. */
    wayLamp: { left: createWayLamp(), right: createWayLamp() },
    /** Rough boards without wax. */
    crate: look.cratePaint
      ? createSolidMaterial({ color: look.cratePaint, normalMap: surfaces.oak.normal, roughness: tokens['material.paint.roughness'] })
      : createSolidMaterial(
          { map: surfaces.oak.color, color: new Color(tokens['color.crate']).multiplyScalar(1.5), normalMap: surfaces.oak.normal, roughness: tokens['material.crate.roughness'] },
          { hasRoots: true, wear: tokens['texture.wear.strength'] },
        ),
    paints: Object.fromEntries(Object.entries(look.paints).map(([name, each]) => [name, typeof each === 'function' ? each(shared) : paint(each)])),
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
        map: boards.color,
        color: typeof look.floor === 'string' ? new Color(look.floor).multiplyScalar(1.6) : 'white',
        normalMap: boards.normal,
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
    enamelInside: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: tokens['material.shade-inside.roughness'], side: DoubleSide, emissive: tokens['color.light'], shadowSide: null },
      { isTinted: false, glowEnd: SHADE_MM },
    ),
    bulb: createPlainMaterial({ color: tokens['color.paper.light'], roughness: tokens['material.bulb.roughness'], emissive: tokens['color.light'] }),
    halo: createHaloMaterial(look.light.color),
    brassRing: createSolidMaterial(
      { color: tokens['color.brass.base'], metalness: tokens['material.brass.metalness'], roughness: tokens['material.brass.roughness'], shadowSide: null },
      { isTinted: false, isMetal: true },
    ),
    cord: createPlainMaterial({ color: tokens['color.cord'], roughness: tokens['material.cord.roughness'] }),
    felt: felt(tokens['color.ribbon.dropped']),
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
    materials: { ...all, blankTape, shelves, counterOf, paintWalls, featherBend: feathers.bend },
    finish: () => {
      baker.finish()
    },
    dispose: () => {
      baker.dispose()
      disposeMaterials(all)
      blankTape?.dispose()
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
