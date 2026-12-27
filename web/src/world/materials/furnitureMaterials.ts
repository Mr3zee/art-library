import { Color, DoubleSide, MeshPhysicalMaterial, Vector2, Material, type Texture, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'
import ways from '../../design/ways.colors.json' with { type: 'json' }
import type { Area } from '../books/Actor.ts'
import type { PaintLook, RoomLook, WallColors } from '../rooms/RoomDescription.ts'
import { Baker } from './bake.ts'
import { createFeatherMaterials } from './featherMaterial.ts'
import type { SharedMaterials } from './materials.ts'
import type { PatientCompiler } from './patience.ts'
import { createHaloMaterial } from './softMaterials.ts'
import { createPlainMaterial, createShelfShadow, createSolidMaterial, shareSides, type NightUniforms, type ShelfUniforms } from './solidMaterial.ts'
import { bakeOak, bakeSurface } from './surfaces.ts'

export type FurnitureMaterials = ReturnType<typeof createFurnitureMaterials>['materials']

/** The light of the tag of the crate by night, in parts of the light on a page in the hand. */
const TAG_AT_NIGHT = 0.6
/**
 * The light at night on the ring of old labels when the reader is near: `share` of the light of the wall changes into a light that is `page` times as
 * strong as on a page in the hand. It gets the tone of the night, so it is weaker on the screen. The brass reflects `brass` times more.
 */
const NEAR_AT_NIGHT = { share: 0.25, page: 2.2, brass: 0.8 }
/** The way from the bulb to the rim along the inner side of a shade. */
const SHADE_MM = 110
/** The tool presses the letters out of a tape. */
const EMBOSSED_MM = 0.3

/**
 * The soft and long light on enamel. A bright wall opposite is in the glaze, and its picture follows the curve of the metal. It is as bright as the light
 * around the thing, so by night it is dark too.
 */
function shineLikeEnamel(shader: WebGLProgramParametersWithUniforms) {
  shareSides(shader)
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
    vec3 facing = transformDirectionByInverseViewMatrix(normal, viewMatrix);
    float across = (facing.x + 0.3) / 0.3;
    float along = (facing.y - 0.65) / 0.075;
    float away = across * across + along * along;
    // Glass has a bright core with a clear edge, and only a weak light around it.
    outgoingLight += getIBLIrradiance(normal) * RECIPROCAL_PI * (0.42 * exp(-away) + 2.6 * smoothstep(0.42, 0.2, away)) * smoothstep(0.0, 0.3, facing.z);
    #include <opaque_fragment>`)
}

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
  /** Polished brass without the picture of a brushed sheet. That picture is made for a wide plate, and its long lines look like wood on a small bar. */
  const plainBrass = (shelf?: ShelfUniforms) => paint({ color: tokens['color.brass.base'], metalness: 0.9, roughness: 0.32, isMetal: true }, shelf)
  const { tape, metal } = look.label
  /** The words on a label. The picture has the color of the tape, so the material is white. */
  const label = (shelf?: ShelfUniforms, light?: NightUniforms) =>
    tape
      ? createSolidMaterial(
          { color: 'white', roughness: tape.roughness, side: DoubleSide, normalMap: surfaces.paper.normal, normalScale: new Vector2(0.2, 0.2) },
          { hasPictures: true, tile: surfaces.paper.tile, raised: EMBOSSED_MM, ...(shelf ? { shelf } : {}), ...(light ? { night: light } : {}) },
        )
      : paper(shelf, false, light)
  /** The night light of the card beside the bell. It is weaker than on a paper in the hand, so the card doesn't glow beside the other things of the room. */
  const dimPage = new Color()
  const bellNight: NightUniforms = {
    uNight: night.uNight,
    uNightPage: { get value() { return dimPage.copy(night.uNightPage.value).multiplyScalar(0.5) } },
    uDayPage: night.uDayPage,
  }
  /** The old labels hang on the wall, and the reader comes to them. From 0 for the light of the wall to 1 for the light of a page in the hand. */
  const near = { value: 0 }
  // By night, only a part of the light of the wall changes. So the papers keep their shadows and the tone of the night, and they don't glow.
  const nearNight = { get value() { return shared.night.uNight.value * near.value * NEAR_AT_NIGHT.share } }
  const nearLight: NightUniforms = {
    uNight: nearNight,
    uNightPage: { value: shared.night.uNightPage.value.clone().multiplyScalar(NEAR_AT_NIGHT.page) },
    uDayPage: { get value() { return shared.night.uDayPage.value * near.value } },
    uOwnLight: { value: 0 },
  }
  const ringBrass = brass()
  const brassTone = ringBrass.color.clone()
  /** The hook and the ring get the same light as the papers on them. Metal has no light of its own, so it reflects more of the light around it. */
  const lightBrass = () => {
    ringBrass.color.copy(brassTone).multiplyScalar(1 + NEAR_AT_NIGHT.brass * near.value * shared.night.uNight.value)
  }
  /** The label between its place on the wall and the hand. From 0 for the light of the wall to 1 for the light of a page in the hand. */
  const inHand = { value: 1 }
  const [onWall, byHand] = [new Color(tokens['color.paper.base']), new Color(tokens['color.paper.light'])]
  const handLight: NightUniforms = {
    uNight: { get value() { return shared.night.uNight.value * inHand.value } },
    uNightPage: shared.night.uNightPage,
    uDayPage: { get value() { return shared.night.uDayPage.value * inHand.value } },
    uOwnLight: inHand,
  }
  const flyingLabel = tape
    ? createSolidMaterial({ color: tape.ground, roughness: tape.roughness })
    : createSolidMaterial(
        { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
        { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: handLight },
      )
  /** A paper has one light at each place, so it gets the light of the wall before it is there. @param share from 0 on the wall to 1 in the hand */
  const lightLabel = (share: number) => {
    inHand.value = share
    if (!tape) flyingLabel.color.lerpColors(onWall, byHand, share)
  }
  /** The tag of the crate. By night, its cardboard stays lighter than its ink, but it is darker than a page in the hand. */
  const tagNight = { uNight: shared.night.uNight, uNightPage: { value: shared.night.uNightPage.value.clone().multiplyScalar(TAG_AT_NIGHT) }, uDayPage: shared.night.uDayPage }
  const crateTag = Object.assign(
    createSolidMaterial(
      { color: tokens['color.paper.base'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal, side: DoubleSide },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, hasPictures: true, night: tagNight },
    ),
    { night: tagNight },
  )
  const holderOf = (shelf?: ShelfUniforms) => (metal === 'brass' ? brass(shelf) : paint(metal, shelf))

  /** Glass that melted on steel. It has a soft gloss, because a harder one shows the moon as a spot that looks like a smudge. */
  const glaze = { roughness: 0.44, normalMap: surfaces.paper.normal, normalScale: new Vector2(0.02, 0.02) }
  const createWayLamp = () => createSolidMaterial({ color: ways.arrow, roughness: 0.46, emissive: ways.lamp, emissiveIntensity: 0 })

  const all = {
    wood: wood(undefined, false, grain),
    /** A thin polished veneer around a small box: the same wood, with its pores almost closed. */
    veneer: Object.assign(wood(undefined, false, grain), { normalScale: new Vector2(0.22, 0.22) }),
    shelfWood: { bookcase: wood(shelves.bookcase, false, grain), cart: wood(shelves.cart, false, grain) },
    darkBrass: createSolidMaterial({ color: tokens['color.brass.dark'], metalness: tokens['material.tarnish.metalness'], roughness: tokens['material.tarnish.roughness'] }, { isMetal: true }),
    brass: brass(),
    /** What the hand uses: a cord, a bell, a grip. */
    hand: createHand(),
    plainBrass: plainBrass(),
    /** What the boards of the cart hang on. It is there only between the two ends of the posts, as the boards are. */
    cartCarrier: plainBrass(shelves.cart),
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
    bellCard: label(undefined, bellNight),
    /** The cover of the address book. Its threads are fine, so their relief is low. */
    bookCloth: createSolidMaterial(
      { color: new Color(look.bookCloth).multiplyScalar(0.8), roughness: tokens['material.cloth.roughness'], normalMap: surfaces.cloth.normal, normalScale: new Vector2(0.3, 0.3) },
      { detail: surfaces.cloth.detail, tile: surfaces.cloth.tile, night: bookNight },
    ),
    crateTag,
    /** The word on its cover. It has the picture of `bellCard`. */
    bookCard: label(undefined, bookNight),
    spareLabel: label(),
    /** The papers of the ring. They have the picture of `spareLabel`. */
    oldLabel: Object.assign(label(undefined, nearLight), { near }),
    /** The hook and the ring. `lightBrass` gives it its light. */
    ringBrass,
    /** The label that goes to the hand and back. `lightLabel` gives it its light. */
    flyingLabel,
    /** The words on the signs of the ways. The picture has the color of the enamel. */
    waySign: createSolidMaterial({ ...glaze, color: 'white', side: DoubleSide }, { hasPictures: true, tile: surfaces.paper.tile, raised: 0.35 }),
    wayEnamel: createSolidMaterial({ ...glaze, color: ways.enamel }, { tile: surfaces.paper.tile }),
    /** The arrow of each sign has a lamp behind it. */
    wayLamp: { left: createWayLamp(), right: createWayLamp() },
    /** Rough boards without wax. */
    crate: look.cratePaint
      ? // The paint fills the grain. With the complete relief, the light along the side boards makes dark lines on them.
        createSolidMaterial({ color: look.cratePaint, normalMap: surfaces.oak.normal, normalScale: new Vector2(0.3, 0.3), roughness: tokens['material.paint.roughness'] })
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
      { hasRoots: true, wear: tokens['texture.wear.strength'], dirt: 1, end: floorEnd },
    ),
    enamel: new MeshPhysicalMaterial({
      color: look.lampShade,
      roughness: tokens['material.enamel.roughness'] * 2.2,
      clearcoat: tokens['material.enamel.clearcoat'],
      clearcoatRoughness: tokens['material.enamel.roughness'] * 1.6,
      side: DoubleSide,
    }),
    enamelRim: new MeshPhysicalMaterial({
      color: tokens['color.paper.light'],
      roughness: tokens['material.enamel.roughness'],
      // The rim glows from inside. A strong coat would show the dark floor at its lower outline, as a thin black line around the light.
      clearcoat: tokens['material.enamel.clearcoat'] * 0.12,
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
    /** The felt of the lift: the color of the lining in the drawer of the desk. */
    darkFelt: felt(tokens['color.pad.tin'], false, true),
    feather: feathers.look,
    featherShadow: feathers.shadow,
  }
  for (const material of [all.enamel, all.enamelRim]) {
    material.onBeforeCompile = shineLikeEnamel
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
    materials: { ...all, lightLabel, lightBrass, shelves, counterOf, paintWalls, featherBend: feathers.bend },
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
