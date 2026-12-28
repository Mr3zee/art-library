import { Color, DoubleSide, MeshBasicMaterial, Vector2, Vector4, type IUniform, type Texture, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'
import { limitVersions } from '../books/smallVersions.ts'
import { Baker } from './bake.ts'
import { createDoorLight, inDoorLight } from './doorMaterials.ts'
import { createEnvironment } from './environment.ts'
import { createEye } from './eye.ts'
import { disposeMaterials, type FurnitureMaterials } from './furnitureMaterials.ts'
import type { ItemMaterials } from './itemMaterials.ts'
import { skipDarkLights } from './lights.ts'
import type { PatientCompiler } from './patience.ts'
import { createRecipes } from './recipes.ts'
import { createFocusMaterial, createShadeMaterial } from './softMaterials.ts'
import { shortenShadows, smoothShadows } from './shadows.ts'
import { blank, createPlainMaterial, createSolidMaterial, NO_END, type InkUniforms, type NightUniforms } from './solidMaterial.ts'
import { bakeSurfaces } from './surfaces.ts'

/** The colors of the papers near the reader are so much brighter, because the lamp is weak at their place. The light of the night isn't. */
const NEAR_LIGHT = 3
/** The address book has small words in gray and in red ink. They need lighter pages. */
const BOOK_LIGHT = 1.16
/** The roughness of wet ink. */
const WET = 0.16

export type SharedMaterials = ReturnType<typeof createSharedMaterials>

/** All materials that the things in a room can have. A room brings its own furniture and items. */
export type Materials = SharedMaterials & FurnitureMaterials & ItemMaterials

/**
 * The light of a paper that goes from the room to the reader. In its rack it is a thing of the room, and it is as dark as the things beside it.
 * In front of the reader it has all the light of the pages. `setShare` tells how much of this light it has, from 0 to 1.
 *
 * @param light how much brighter it is than the other pages
 */
function nightInHand(night: NightUniforms, light = 1) {
  let inHand = 0
  const page = new Color()
  const uniforms: NightUniforms = {
    uNight: { get value() { return night.uNight.value * inHand } },
    uNightPage: { get value() { return page.copy(night.uNightPage.value).multiplyScalar(light) } },
    uDayPage: { get value() { return night.uDayPage.value * light * inHand } },
    uOwnLight: { get value() { return inHand } },
  }
  return { uniforms, setShare: (share: number) => { inHand = share } }
}

/** The light of the night on a page: the color of the moon, a little paler, with the brightness of the token. */
function nightPage(tokens: Tokens): Color {
  const color = new Color(tokens['color.moon']).lerp(new Color(1, 1, 1), 0.2)
  return color.multiplyScalar(tokens['light.night-page'] / (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b))
}

/**
 * Creates the materials that all rooms share: the papers, the desk, the tools of the reader, and the light around the furniture. It starts the
 * shaders of their textures, and `finish` draws the textures when the shaders are ready. See `furnitureMaterials.ts` for the materials of one room.
 *
 * @param isSlow the computer has no graphics card
 */
export function createSharedMaterials(renderer: WebGLRenderer, tokens: Tokens, isSlow: boolean, compiler: PatientCompiler) {
  smoothShadows()
  shortenShadows()
  const baker = new Baker(renderer)
  const surfaces = bakeSurfaces(baker, tokens)
  const environment = createEnvironment(renderer, tokens, compiler)
  skipDarkLights()
  const eye = createEye(renderer, tokens)
  const ink: InkUniforms = { uInk: { value: null }, uInkShare: { value: 1 }, uInkPlace: { value: new Vector4() }, uInkTone: { value: 1 }, uInkSize: { value: [1, 1] } }
  /** The private note has its own picture: while it is folded, it covers another part of the pages than its text. */
  const noteInk: InkUniforms = { ...ink, uInk: { value: null }, uInkShare: { value: 1 }, uInkPlace: { value: new Vector4() } }
  /** The two sides of the bookplate or of the label for friends. Their pictures are as large as the plate. */
  // One picture has both sides of the plate, one below the other.
  const plateInk = { ...ink, uInk: { value: null }, uInkShare: { value: 1 }, uInkSize: { value: [1, 2] as [number, number] } }
  const plateInks: readonly [InkUniforms, InkUniforms] = [{ ...plateInk, uInkPlace: { value: new Vector4() } }, { ...plateInk, uInkPlace: { value: new Vector4() } }]
  const plateOf = (print: InkUniforms) => createSolidMaterial(
    { color: tokens['color.paper.slip'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
    { detail: surfaces.paper.detail, tile: surfaces.paper.tile, ink: print, night },
  )
  const night: NightUniforms = { uNight: { value: 0 }, uNightPage: { value: nightPage(tokens) }, uDayPage: { value: 0 } }
  const nightOfSlip: NightUniforms = { uNight: night.uNight, uNightPage: { value: nightPage(tokens).multiplyScalar(1 / NEAR_LIGHT) }, uDayPage: { value: 0 } }
  /** The light of the cards whose color `setNear` changes. */
  const lowNight: NightUniforms = { uNight: night.uNight, uNightPage: { value: nightPage(tokens) }, uDayPage: { value: 0 } }
  /** The guide cards have another paper by day. By night, all index cards have one tone. */
  const guideNight: NightUniforms = { uNight: night.uNight, uNightPage: { value: nightPage(tokens) }, uDayPage: lowNight.uDayPage }
  const guideTone = new Color(tokens['color.paper.light'])
  const slipTone = new Color(tokens['color.paper.slip'])
  const toGuide = new Color(guideTone.r / slipTone.r, guideTone.g / slipTone.g, guideTone.b / slipTone.b)
  const { uniforms: bookNight, setShare: setBookInHand } = nightInHand(night, BOOK_LIGHT)
  const { uniforms: letterNight, setShare: setLetterInHand } = nightInHand(night)
  let nearness = 1
  /** The shader multiplies the page by the color, so a brighter color needs a darker page. */
  const lightLowPages = () => {
    lowNight.uNightPage.value.copy(nightPage(tokens)).multiplyScalar(1 / nearness)
    guideNight.uNightPage.value.copy(lowNight.uNightPage.value).multiply(toGuide)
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
  const doorLight = createDoorLight(tokens)
  baker.compile(compiler)
  const recipes = createRecipes(surfaces, tokens, night)
  const { wood, brass, paper, message, felt } = recipes

  const all = {
    /** The wood and the brass of the tools in the hand. */
    toolWood: Object.assign(wood(), { normalScale: new Vector2(0.16, 0.16), roughness: tokens['material.wood.roughness'] * 0.62 }),
    toolBrass: brass(),
    /** The desk is near to the reader, so its relief is softer. */
    deskWood: Object.assign(wood(undefined, true), { normalScale: new Vector2(0.45, 0.45) }),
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
    deskLabel: paper(undefined, true),
    /** The hand polishes the key each day, so its reflections are sharper than the ones of the fittings, and the light on it is narrow. */
    keyBrass: Object.assign(brass(undefined, true), { roughness: tokens['material.brass.roughness'] * 0.45, normalScale: new Vector2(0.2, 0.2) }),
    /** The felt behind the brass key: the same color as the lining of the drawer. */
    keyFelt: felt(tokens['color.pad.tin'], true),
    /** The words on the tag of the brass key. */
    keyTag: paper(undefined, true),
    deskTwine: createPlainMaterial({ color: tokens['color.twine'], roughness: tokens['material.cord.roughness'] }, true),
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
      { detail: surfaces.brass.detail, tile: surfaces.brass.tile, hasPictures: true, isOnDesk: true, isMetal: true },
    ),
    deskFelt: felt(new Color(tokens['color.ribbon.dropped']).multiplyScalar(0.62), true),
    /** The folded paper below `bellCard`. It stands on the bookcase, so it has only the light of the room. */
    bellPaper: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile },
    ),
    /** The pages of the address book, and the label on its cover. */
    bookPaper: createSolidMaterial(
      { color: tokens['color.paper.slip'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: bookNight },
    ),
    bookLabel: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: bookNight },
    ),
    /** A letter on its way between the rack of the friends and the reader. */
    letter: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: letterNight },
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
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: guideNight },
    ),
    /** The slip is far in front of the shelves, where the lamp is weak. It looks as light as the other papers. */
    nearSlip: createSolidMaterial(
      { color: new Color(tokens['color.paper.slip']).multiplyScalar(NEAR_LIGHT), roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: nightOfSlip },
    ),
    twine: createPlainMaterial({ color: tokens['color.twine'], roughness: tokens['material.cord.roughness'] }),
    padFelt: felt(tokens['color.pad.felt'], false, true),
    /** The ink fills the felt, so the light is a little stronger on it. */
    padWet: Object.assign(felt(tokens['color.pad.felt'], false, true), { roughness: tokens['material.felt.roughness'] * 0.5 }),
    /** The rubber of the stamp, wet from the ink. */
    padInk: createPlainMaterial({ color: new Color(tokens['color.pad.felt']).multiplyScalar(0.62), roughness: WET }),
    padTin: createSolidMaterial({ shadowSide: null, color: tokens['color.pad.tin'], roughness: tokens['material.tin.roughness'] * 0.55, metalness: 0.35 }),
    /** The hinge pins of the tin, and the places where its paint is gone. */
    padSteel: createSolidMaterial({ shadowSide: null, color: tokens['color.pad.steel'], roughness: tokens['material.tin.roughness'], metalness: 0.9 }),
    /** A ribbon on a roll. Each roll has its own color. */
    roll: createPlainMaterial({ roughness: tokens['material.ribbon.roughness'] }),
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
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, ink: noteInk, night, folds: 0.4 },
    ),
    /** The bookplate or the label: the side for friends, and the side of a hidden item. */
    plateShown: plateOf(plateInks[0]),
    plateHidden: plateOf(plateInks[1]),
    shade: createShadeMaterial(tokens['color.shadow'], tokens['shadow.strength'] * 0.42),
    footShade: createShadeMaterial(tokens['color.shadow'], tokens['shadow.strength'], true),
    /** The dark air behind the book in front of the reader. */
    veil: new MeshBasicMaterial({ color: tokens['color.shadow'], transparent: true, opacity: 0, depthWrite: false }),
    focus: createFocusMaterial(tokens['color.focus']),
    /** The faces of the wheel on the stamp. They are matt, so a reflection never hides a number. */
    wheelFace: createPlainMaterial({ color: tokens['color.brass.base'], metalness: tokens['material.brass.metalness'] * 0.35, roughness: 0.6 }),
    rubber: createPlainMaterial({ color: tokens['color.rubber'], roughness: tokens['material.rubber.roughness'] }),
    /** The rubber works on the pages, so it has their light, also at the lower edge of the window where the lamp is weak. */
    eraser: createSolidMaterial({ color: tokens['color.eraser.base'], roughness: 1 }, { night }),
    eraserSleeve: createSolidMaterial({ color: tokens['color.eraser.sleeve'], roughness: tokens['material.card.roughness'], normalMap: surfaces.paper.normal }, { night }),
    eraserCrumb: createSolidMaterial({ color: tokens['color.eraser.crumb'], roughness: 1 }, { night }),
  }
  return {
    ...all,
    doorLight,
    recipes,
    surfaces,
    environment,
    isSlow,
    eye,
    ink,
    noteInk,
    plateInks,
    night,
    lightPages,
    setNearness,
    bookNight,
    setBookInHand,
    /** The light of the pages of another book that comes to the reader, with its own way to the hand. */
    createBookLight: () => nightInHand(night, BOOK_LIGHT),
    setLetterInHand,
    floorEnd,
    /** Each atlas with the pictures of many items needs this, see `limitVersions`. */
    keepItemsApart: (atlas: Texture) => { limitVersions(renderer, atlas) },
    finish: () => {
      baker.finish()
      environment.finish()
    },
    dispose: () => {
      baker.dispose()
      environment.dispose()
      blank.dispose()
      disposeMaterials(all)
    },
  }
}

/** @param near from 0 for the index cards at the doors to 1 for the cards in front of the books */
export function setNear({ lowCard, lowSlip, setNearness }: SharedMaterials, tokens: Tokens, near: number) {
  const light = 1 + (NEAR_LIGHT - 1) * near
  lowCard.color.set(tokens['color.paper.light']).multiplyScalar(light)
  lowSlip.color.set(tokens['color.paper.slip']).multiplyScalar(light)
  setNearness(light)
}
