import { Color, DoubleSide, MeshBasicMaterial, MeshPhysicalMaterial, Vector2, Vector4, type IUniform, type Material, type Texture, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { Area } from '../books/Actor.ts'
import type { Binding } from '../books/caseGeometry.ts'
import { Baker } from './bake.ts'
import { createBookShadow, createCoverMaterial, createPagesMaterial, createRibbonMaterial, type BookUniforms } from './bookMaterial.ts'
import { createDoorLight, inDoorLight } from './doorMaterials.ts'
import { createEnvironment } from './environment.ts'
import { createEye } from './eye.ts'
import { createFeatherMaterials } from './featherMaterial.ts'
import { skipDarkLights } from './lights.ts'
import type { PatientCompiler } from './patience.ts'
import { createFocusMaterial, createHaloMaterial, createShadeMaterial } from './softMaterials.ts'
import { shortenShadows, smoothShadows } from './shadows.ts'
import { blank, createPlainMaterial, createShelfShadow, createSolidMaterial, NO_END, shareSides, type InkUniforms, type NightUniforms, type ShelfUniforms } from './solidMaterial.ts'
import { bakeSurfaces } from './surfaces.ts'

const SURFACE_OF = { CLOTH: 'cloth', LEATHER: 'leather', PAPER: 'paper' } as const

/** The colors of the papers near the reader are so much brighter, because the lamp is weak at their place. The light of the night isn't. */
const NEAR_LIGHT = 3

export type Materials = ReturnType<typeof createMaterials>

/** The light of the night on a page: the color of the moon, a little paler, with the brightness of the token. */
function nightPage(tokens: Tokens): Color {
  const color = new Color(tokens['color.moon']).lerp(new Color(1, 1, 1), 0.2)
  return color.multiplyScalar(tokens['light.night-page'] / (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b))
}

/**
 * Creates all materials of the room and starts the shaders of their textures. `finish` draws the textures, when the shaders are ready.
 *
 * @param isSlow the computer has no graphics card
 */
export function createMaterials(renderer: WebGLRenderer, tokens: Tokens, isSlow: boolean, compiler: PatientCompiler) {
  smoothShadows()
  shortenShadows()
  const baker = new Baker(renderer)
  const surfaces = bakeSurfaces(baker, tokens)
  const environment = createEnvironment(renderer, tokens, compiler)
  skipDarkLights()
  const eye = createEye(renderer, tokens)
  const shelves: Record<'bookcase' | 'cart', ShelfUniforms> = {
    bookcase: { uRange: { value: [0, 0] }, uRow: { value: [1, 0] } },
    cart: { uRange: { value: [0, 0] }, uRow: { value: [1, 0] } },
  }
  const book: BookUniforms = {
    uAtlas: { value: null },
    uAtlasTexel: { value: [0, 0] },
    uClip: { value: [0, 0, 0, 0] },
    uDrawer: { value: 0 },
    uSpace: { value: 1 },
    uFocus: { value: new Color(tokens['color.focus']).multiplyScalar(1.4) },
  }
  const ink: InkUniforms = { uInk: { value: null }, uInkShare: { value: 1 }, uInkPlace: { value: new Vector4() }, uInkTone: { value: 1 }, uInkSize: { value: [1, 1] } }
  /** The private note has its own picture: while it is folded, it covers another part of the pages than its text. */
  const noteInk: InkUniforms = { ...ink, uInk: { value: null }, uInkShare: { value: 1 }, uInkPlace: { value: new Vector4() } }
  const night: NightUniforms = { uNight: { value: 0 }, uNightPage: { value: nightPage(tokens) }, uDayPage: { value: 0 } }
  const nightOfSlip: NightUniforms = { uNight: night.uNight, uNightPage: { value: nightPage(tokens).multiplyScalar(1 / NEAR_LIGHT) }, uDayPage: { value: 0 } }
  /** The light of the cards whose color `setNear` changes. */
  const lowNight: NightUniforms = { uNight: night.uNight, uNightPage: { value: nightPage(tokens) }, uDayPage: { value: 0 } }
  let nearness = 1
  /** The shader multiplies the page by the color, so a brighter color needs a darker page. */
  const lightLowPages = () => {
    lowNight.uNightPage.value.copy(nightPage(tokens)).multiplyScalar(1 / nearness)
    lowNight.uDayPage.value = night.uDayPage.value / nearness
  }
  /** @param light the light of the lamp, from 0 to 1 */
  const lightPages = (light: number) => {
    night.uDayPage.value = tokens['light.day-page'] * light
    nightOfSlip.uDayPage.value = night.uDayPage.value / NEAR_LIGHT
    lightLowPages()
  }
  /** @param light how much brighter the color of these cards is */
  const setNearness = (light: number) => {
    nearness = light
    lightLowPages()
  }
  /** The floor of the room ends at the desk. Without it, the floor would lie in front of the lower part of the desk. */
  const floorEnd: IUniform<number> = { value: NO_END }
  const feathers = createFeatherMaterials(baker, tokens)
  const doorLight = createDoorLight(tokens)
  baker.compile(compiler)
  /** The covers of the books on the boards. */
  const covers: IUniform<Texture | null> = { value: null }
  const wood = (shelf?: ShelfUniforms, isOnDesk = false) =>
    createSolidMaterial(
      {
        map: surfaces.oak.color,
        normalMap: surfaces.oak.normal,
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
      { detail: surfaces.brass.detail, tile: surfaces.brass.tile, isOnDesk, ...(shelf ? { shelf } : {}) },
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

  const all = {
    wood: wood(),
    shelfWood: { bookcase: wood(shelves.bookcase), cart: wood(shelves.cart) },
    /** The desk is near to the reader, so its relief is softer. */
    deskWood: Object.assign(wood(undefined, true), { normalScale: new Vector2(0.45, 0.45) }),
    brass: brass(),
    deskBrass: brass(undefined, true),
    /** The sliding door in front of the reader. */
    door: {
      wood: inDoorLight(Object.assign(wood(), { normalScale: new Vector2(0.5, 0.5) }), doorLight),
      brass: inDoorLight(brass(), doorLight),
      paper: inDoorLight(
        createSolidMaterial(
          { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
          { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night },
        ),
        doorLight,
      ),
    },
    /** The card with the name of a friend on the bookcase. */
    nameCard: message(),
    darkBrass: createSolidMaterial({ color: tokens['color.brass.dark'], metalness: tokens['material.tarnish.metalness'], roughness: tokens['material.tarnish.roughness'] }),
    shelfBrass: brass(shelves.bookcase),
    label: paper(shelves.bookcase),
    tag: paper(),
    drawerLabel: paper(),
    deskLabel: paper(undefined, true),
    counter: paper(),
    cartCounter: paper(),
    sign: paper(),
    /** The back of the sign. It has the picture of `sign`. */
    refusal: message(),
    note: message(),
    indexCard: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night },
    ),
    /** The papers of the desk have only the light of the desk, as the wood beside them. */
    deskCard: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, isOnDesk: true },
    ),
    /** The plate with the engraved words. */
    deskPlate: createSolidMaterial(
      { color: tokens['color.brass.base'], metalness: tokens['material.brass.metalness'] * 0.6, roughness: tokens['material.brass.roughness'] * 1.5, normalMap: surfaces.brass.normal },
      { detail: surfaces.brass.detail, tile: surfaces.brass.tile, hasPictures: true, isOnDesk: true },
    ),
    deskFelt: createPlainMaterial({ color: new Color(tokens['color.ribbon.dropped']).multiplyScalar(0.62), roughness: 1, normalMap: surfaces.cloth.normal, normalScale: new Vector2(1.4, 1.4) }, true),
    bellCard: paper(),
    /** The folded paper below `bellCard`. It stands on the bookcase, so it has only the light of the room. */
    bellPaper: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile },
    ),
    /** The cover of the address book. */
    bookCloth: createSolidMaterial(
      { color: new Color(tokens['color.ribbon.dropped']).multiplyScalar(0.8), roughness: tokens['material.cloth.roughness'], normalMap: surfaces.cloth.normal },
      { detail: surfaces.cloth.detail, tile: surfaces.cloth.tile },
    ),
    slip: createSolidMaterial(
      { color: tokens['color.paper.slip'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night },
    ),
    /** The index cards that come in front of the books. `setNear` makes them lighter on their way. */
    lowCard: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: lowNight },
    ),
    lowSlip: createSolidMaterial(
      { color: tokens['color.paper.slip'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: lowNight },
    ),
    /** The slip is far in front of the shelves, where the lamp is weak. It looks as light as the other papers. */
    nearSlip: createSolidMaterial(
      { color: new Color(tokens['color.paper.slip']).multiplyScalar(NEAR_LIGHT), roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: nightOfSlip },
    ),
    crateTag: paper(),
    spareLabel: paper(),
    /** Rough boards without wax. */
    crate: createSolidMaterial(
      { map: surfaces.oak.color, color: new Color(tokens['color.crate']).multiplyScalar(1.5), normalMap: surfaces.oak.normal, roughness: tokens['material.crate.roughness'] },
      { hasRoots: true, wear: tokens['texture.wear.strength'] },
    ),
    twine: createPlainMaterial({ color: tokens['color.twine'], roughness: tokens['material.cord.roughness'] }),
    padFelt: createPlainMaterial({
      color: tokens['color.pad.felt'],
      roughness: tokens['material.felt.roughness'],
    }),
    padTin: createPlainMaterial({ color: tokens['color.pad.tin'], roughness: tokens['material.tin.roughness'], metalness: tokens['material.tarnish.metalness'] }),
    /** A ribbon on a roll. Each roll has its own color. */
    roll: createPlainMaterial({ roughness: tokens['material.ribbon.roughness'] }),
    shelfShadow: { bookcase: createShelfShadow(shelves.bookcase), cart: createShelfShadow(shelves.cart) },
    wall: createSolidMaterial(
      { color: tokens['color.wall.base'], roughness: tokens['material.wallpaper.roughness'], normalMap: surfaces.wallpaper.normal },
      { detail: surfaces.wallpaper.detail, tile: surfaces.wallpaper.tile },
    ),
    wainscot: createSolidMaterial(
      { color: tokens['color.wall.dark'], roughness: tokens['material.paint.roughness'], normalMap: surfaces.paint.normal },
      { detail: surfaces.paint.detail, tile: surfaces.paint.tile },
    ),
    floor: createSolidMaterial(
      {
        map: surfaces.oak.color,
        color: new Color(tokens['color.floor.base']).multiplyScalar(1.6),
        normalMap: surfaces.oak.normal,
        roughness: tokens['material.floor.roughness'],
      },
      { hasRoots: true, wear: tokens['texture.wear.strength'], end: floorEnd },
    ),
    endpaper: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal, side: DoubleSide },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, ink, night },
    ),
    /** The paper on the inner side of the cover. */
    pastedown: createSolidMaterial(
      { color: tokens['color.paper.dark'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal, side: DoubleSide },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile },
    ),
    card: createSolidMaterial(
      { color: tokens['color.paper.card'], roughness: tokens['material.card.roughness'], normalMap: surfaces.paper.normal, side: DoubleSide },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, ink, night },
    ),
    /** The folded note of the reader. Each face is an own sheet, because the back has another text. */
    privateNote: createSolidMaterial(
      { color: tokens['color.paper.note'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, ink: noteInk, night },
    ),
    shade: createShadeMaterial(tokens['color.shadow'], tokens['shadow.strength'] * 0.42),
    footShade: createShadeMaterial(tokens['color.shadow'], tokens['shadow.strength'], true),
    /** The dark air behind the book in front of the reader. */
    veil: new MeshBasicMaterial({ color: tokens['color.shadow'], transparent: true, opacity: 0, depthWrite: false }),
    focus: createFocusMaterial(tokens['color.focus']),
    enamel: new MeshPhysicalMaterial({
      color: tokens['color.shade.base'],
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
    /** The faces of the wheel on the stamp. They are matt, so a reflection never hides a number. */
    wheelFace: createPlainMaterial({ color: tokens['color.brass.base'], metalness: tokens['material.brass.metalness'] * 0.35, roughness: 0.6 }),
    cord: createPlainMaterial({ color: tokens['color.cord'], roughness: tokens['material.cord.roughness'] }),
    rubber: createPlainMaterial({ color: tokens['color.rubber'], roughness: tokens['material.rubber.roughness'] }),
    eraser: createPlainMaterial({ color: tokens['color.eraser.base'], roughness: 1 }),
    eraserSleeve: createPlainMaterial({ color: tokens['color.eraser.sleeve'], roughness: tokens['material.card.roughness'], normalMap: surfaces.paper.normal }),
    eraserCrumb: createPlainMaterial({ color: tokens['color.eraser.crumb'], roughness: 1 }),
    felt: createPlainMaterial({
      color: tokens['color.ribbon.dropped'],
      roughness: tokens['material.felt.roughness'],
      normalMap: surfaces.cloth.normal,
      normalScale: new Vector2(0.5, 0.5),
    }),
    feather: feathers.look,
    featherShadow: feathers.shadow,
    cover: {
      CLOTH: createCoverMaterial('CLOTH', surfaces.cloth, book, tokens, covers),
      LEATHER: createCoverMaterial('LEATHER', surfaces.leather, book, tokens, covers),
      PAPER: createCoverMaterial('PAPER', surfaces.paper, book, tokens, covers),
    },
    pages: createPagesMaterial(surfaces.pages, book, tokens),
    ribbon: createRibbonMaterial(book, tokens),
    bookShadow: createBookShadow(book),
  }
  for (const material of [all.enamel, all.enamelRim]) {
    material.onBeforeCompile = shareSides
    material.customProgramCacheKey = () => 'enamel'
  }
  /** A cover for the book in front of the reader, which has its own picture. */
  const createOwnCover = (binding: Binding, cover: IUniform<Texture | null>) =>
    createCoverMaterial(binding, surfaces[SURFACE_OF[binding]], book, tokens, cover)

  /** The counter of a lever with its picture. */
  const counterOf = (area: Area, picture: Texture) => {
    const material = area === 'bookcase' ? all.counter : all.cartCounter
    material.map = picture
    material.needsUpdate = true
    return material
  }
  /** Paints the wall for the own room or for the room of a friend. The colors are values of the materials, so nothing compiles again. */
  const paintWalls = (isFriend: boolean) => {
    all.wall.color.set(tokens[isFriend ? 'color.wall.friend' : 'color.wall.base'])
    all.wainscot.color.set(tokens[isFriend ? 'color.wall.friend-dark' : 'color.wall.dark'])
  }
  return {
    ...all,
    doorLight,
    paintWalls,
    counterOf,
    createOwnCover,
    covers,
    environment,
    isSlow,
    eye,
    ink,
    noteInk,
    night,
    lightPages,
    setNearness,
    book,
    featherBend: feathers.bend,
    shelves,
    floorEnd,
    finish: () => {
      baker.finish()
      environment.finish()
    },
    dispose: () => {
      baker.dispose()
      environment.dispose()
      blank.dispose()
      for (const value of Object.values(all)) {
        const materials = 'isMaterial' in value ? [value] : (Object.values(value) as Material[])
        for (const material of materials) material.dispose()
      }
    },
  }
}

/** @param near from 0 for the index cards at the doors to 1 for the cards in front of the books */
export function setNear({ lowCard, lowSlip, setNearness }: Materials, tokens: Tokens, near: number) {
  const light = 1 + (NEAR_LIGHT - 1) * near
  lowCard.color.set(tokens['color.paper.light']).multiplyScalar(light)
  lowSlip.color.set(tokens['color.paper.slip']).multiplyScalar(light)
  setNearness(light)
}
