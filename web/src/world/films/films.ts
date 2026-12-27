import { getCanStandMm, getStackRules, type BookView } from 'art-library-client'
import { BackSide, Color, FrontSide, type IUniform, type Texture } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { tokens as design } from '../../design/design.ts'
import { formats, t } from '../../texts/texts.ts'
import { createItems } from '../books/createItems.ts'
import { FRONT_STICKER_MM, frontMarksOf, frontSticker, type FrontMarks } from '../books/frontMarks.ts'
import type { ItemBox, ItemKind, PartOfKind, PositionsOfKind } from '../books/itemKind.ts'
import { clearSpine } from '../books/paintSpine.ts'
import { ratingText } from '../books/text.ts'
import { createCanMaterial, createTravelCaseMaterial } from '../materials/bookMaterial.ts'
import { disposeMaterials } from '../materials/furnitureMaterials.ts'
import { createSolidMaterial } from '../materials/solidMaterial.ts'
import { createItemMaterials, type CanMaterials, type ItemMaterials } from '../materials/itemMaterials.ts'
import { BAND, canBoxes, frontFoot, LEAN_BACK, lidTape, LYING_BAND, rimBox, STAND, STAND_RISE, TAPE } from './canForm.ts'
import { createShelfCan, createStand, STAND_TRIANGLES } from './canGeometry.ts'
import { planCan } from './canPlan.ts'
import { restOf, tapeOf, weightOf } from './canStyle.ts'
import { bandColors, canSticker, drawLabel, forgetBands, paintBand, planBand, STICKER_CORNER_MM, STICKER_MM } from './paintBand.ts'
import { createFilmMaterial } from './filmMaterial.ts'
import { filmStatus } from './filmText.ts'
import { OpenFilmItem } from './OpenFilmItem.ts'
import { forgetCases, paintCase, planCase, stickerOnPanel } from './paintCase.ts'
import { bucklesOf, caseBoxes, isCaseSize, PANEL, panelSize, strapBox, strapOnSide } from './travelCaseForm.ts'
import { createTravelCase } from './travelCaseGeometry.ts'

function cansOf({ can }: ItemMaterials): CanMaterials {
  if (!can) throw new Error('This room has no materials for film cans.')
  return can
}

const stackRules = getStackRules()

/** The front shows the sticker of the edge larger. */
const CORNER_MM = (STICKER_CORNER_MM * FRONT_STICKER_MM) / STICKER_MM

/** The tape goes from the band onto the lid, and the sticker is on the right lower corner of the label, inside of the rings. */
const frontMarks: FrontMarks = {
  cloth: (_, size) => lidTape(size),
  sticker: (_, { height }) => ({ y: height * 0.19, across: height * 0.645 }),
  printed: canSticker,
  printedAt: (film) => {
    const { width, height } = canSticker(film)
    return { x: (film.thicknessMm - width) / 2, y: film.heightMm / 2 + BAND.rating - height / 2 }
  },
  corner: CORNER_MM,
}

/** The strap goes around a travel case, so its front needs no cloth of its own. The sticker is on the lower corner of the poster. */
const caseMarks: FrontMarks = {
  cloth: (_, size) => strapOnSide(size),
  sticker: () => ({ y: 20, across: 119 }),
  printed: stickerOnPanel,
  // The year can be at the left of it, so it isn't in the middle.
  printedAt: stickerOnPanel,
  corner: CORNER_MM,
}
const marksOnFront = (item: BookView) => (item.case ? caseMarks : frontMarks)
const anyFrontMarks: FrontMarks = {
  cloth: (item, size) => marksOnFront(item).cloth(item, size),
  sticker: (item, size) => marksOnFront(item).sticker(item, size),
  printed: (item) => marksOnFront(item).printed(item),
  printedAt: (item) => marksOnFront(item).printedAt(item),
  corner: CORNER_MM,
}

/** Each item is a can or a travel case, and never both. */
const onlyCans = (part: PartOfKind): PartOfKind => ({ ...part, of: (item, size) => (item.case ? null : part.of(item, size)) })

const travelCase: PartOfKind = {
  name: 'travel case',
  createGeometry: createTravelCase,
  triangles: 136,
  materialOf: (materials) => cansOf(materials).case,
  hasPictures: true,
  of: (series, size) => (series.case
    ? { size: [size.thickness, size.height, size.depth], offset: [0, 0, 0], color: new Color(bandColors(series).paper), traits: [series.variation / 10_000, bucklesOf(series.case.cans.length), tapeOf(series)] }
    : null),
}

const canParts: readonly PartOfKind[] = [
  {
    name: 'can',
    createGeometry: createShelfCan,
    triangles: 380,
    materialOf: (materials) => cansOf(materials).shelf,
    hasPictures: true,
    of: (film, { thickness, height, depth }) => ({ size: [thickness, height, depth], offset: [0, 0, 0], color: new Color(bandColors(film).paper), traits: [film.variation / 10_000, 0, tapeOf(film)] }),
  },
  {
    name: 'stand',
    createGeometry: createStand,
    triangles: STAND_TRIANGLES,
    materialOf: (materials) => cansOf(materials).shelf,
    isStand: true,
    shownOn: 'front',
    of: (_, { thickness }) => {
      const [[left, bottom, back], [right, top, front]] = STAND
      const foot = frontFoot(thickness)
      return { size: [thickness + right - left, top - foot, front - back], offset: [left, foot, front], traits: [0, 0, 0], legs: bottom - foot }
    },
  },
]
const parts: readonly PartOfKind[] = [...canParts.map(onlyCans), { ...frontSticker(anyFrontMarks), isOnlyWithFront: true }, travelCase]

const canPositions: PositionsOfKind = {
  // The rim is 3 mm down in the groove, so the can goes up before it comes out.
  standing: { widthOf: ({ thickness }) => thickness, rise: -3, back: 0, lift: 7, hover: { isTipping: false, out: 0, up: 4 } },
  lying: { widthOf: ({ height }) => height, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
  'face-out': { widthOf: getCanStandMm, rise: STAND_RISE, back: LEAN_BACK, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
}

/** A travel case stands on the board and slides out of its place. It never lies (MF22). */
const casePositions: PositionsOfKind = {
  standing: { widthOf: ({ thickness }) => thickness, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
  lying: null,
  'face-out': { widthOf: ({ depth }) => depth, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
}

/**
 * The film cans: one diameter, and three thicknesses for short, usual, and long films. A series is a travel case, as wide as its seasons need. The client gives
 * the sizes (`CanLook.kt` in `shared/client`).
 */
export const films: ItemKind = {
  name: 'film can',
  opensAs: 'film',
  // The case of a series opens with its own step.
  canOpen: ({ kind }) => kind === 'FILM' || kind === 'SERIES',
  // The slip lies on the can, so the reader still sees the card with the line that failed.
  slipArea: (width, height) => {
    const { can, card } = planCan(width, height)
    return can.x < card.left ? { width: card.left, height } : { width, height: card.top }
  },
  sizeOf: (film) => ({ thickness: film.thicknessMm, height: film.heightMm, depth: film.widthMm }),
  weightOf,
  restOf,
  positionsOf: (size) => (isCaseSize(size) ? casePositions : canPositions),
  stack: { most: stackRules.most, air: stackRules.airMm },
  canLean: false,
  parts,
  boxesOf: (size) => (isCaseSize(size) ? caseBoxes(size) : canBoxes(size)),
  marksOf: (film, size, position) => {
    if (position === 'face-out') return frontMarksOf(film, size, anyFrontMarks)
    if (film.case) {
      const { x, y, width, height } = stickerOnPanel(film)
      return {
        status: strapBox(size),
        rating: film.shelfRating ? [[PANEL.side + x, PANEL.to - y - height, -PANEL.front], [PANEL.side + x + width, PANEL.to - y, -PANEL.front]] : null,
      }
    }
    const sticker = film.shelfRating ? canSticker(film) : null
    const angleOf = (down: number) => -down / (size.height / 2)
    const tape: ItemBox = rimBox(size, TAPE.angle - TAPE.half, TAPE.angle + TAPE.half, [0, size.thickness])
    const { rating } = position === 'lying' ? LYING_BAND : BAND
    return {
      status: film.ribbon ? tape : null,
      rating: sticker && rimBox(size, angleOf(rating + sticker.height / 2), angleOf(rating - sticker.height / 2), [(size.thickness - sticker.width) / 2, (size.thickness + sticker.width) / 2]),
    }
  },
  edge: {
    widest: 40,
    sizeOf: (film) => (film.case ? panelSize(film.thicknessMm) : { width: film.thicknessMm, height: film.heightMm }),
    plan: (context, film) => (film.case ? planCase : planBand)(context, film),
    clear: clearSpine,
    paint: (context, film) => { (film.case ? paintCase : paintBand)(context, film) },
    forget: () => {
      forgetBands()
      forgetCases()
    },
  },
  front: { width: 112, height: 168, drawTitle: drawLabel },
  // Tin on wood gets its own sounds later. Until then, a can sounds like a thin book.
  sounds: { lift: 'lift', land: 'thud', plunge: 'plunge' },
  describe: (item) => (item.case ? describeSeries(item) : describeFilm(item)),
  describeRow: (name, count) => (name === null ? t('film.cart.spoken', { count }) : t('film.shelf.spoken', { name, count })),
  createMaterials: (shared, tokens) => {
    const { materials, dispose } = createItemMaterials(shared, tokens)
    const poster: IUniform<Texture | null> = { value: null }
    const create = (picture: IUniform<Texture | null>, uniforms = materials.book) => createCanMaterial(shared.surfaces.brass, uniforms, colors.tin, picture)
    const seasonPrint: IUniform<Texture | null> = { value: null }
    const ofSeasons = { ...materials.book, uAtlas: seasonPrint }
    const casePrint: IUniform<Texture | null> = { value: null }
    const createCase = (uniforms = materials.book) => createTravelCaseMaterial(shared.surfaces.leather, uniforms, colors.case, materials.covers)
    const { paper, leather, cloth } = shared.surfaces
    // The things in the can share the shader of all solid things, so an opening compiles nothing.
    const own = {
      shelf: create(materials.covers),
      hand: create(poster),
      case: createCase(),
      caseHand: createCase({ ...materials.book, uAtlas: casePrint }),
      season: create(poster, ofSeasons),
      seasonHand: create(poster, ofSeasons),
      strip: createSolidMaterial({ roughness: design['material.paper.roughness'], normalMap: paper.normal, side: FrontSide }, { detail: paper.detail, tile: paper.tile, isTinted: false, hasPictures: true, night: shared.night }),
      stripBack: createSolidMaterial({ color: colors.strip.fold, roughness: 0.95, side: BackSide }, { isTinted: false }),
      tag: createSolidMaterial({ roughness: design['material.paper.roughness'] }, { isTinted: false, hasPictures: true, night: shared.night }),
      leather: createSolidMaterial({ color: colors.case.leather, roughness: 0.7, normalMap: leather.normal, shadowSide: null }, { detail: leather.detail, tile: leather.tile }),
      strap: createSolidMaterial({ roughness: 0.95, normalMap: cloth.normal, shadowSide: null }, { detail: cloth.detail, tile: cloth.tile }),
      tip: createSolidMaterial({ color: colors.strip.next, roughness: 0.6 }, { isTinted: false, night: shared.night }),
      // Without the detail of the brass, whose spots of tarnish aren't on steel.
      reel: createSolidMaterial({ color: colors.tin.light, metalness: 0.75, roughness: 0.38, normalMap: shared.surfaces.brass.normal, shadowSide: null }, { tile: shared.surfaces.brass.tile, isMetal: true }),
      film: createSolidMaterial({ color: colors.acetate, roughness: 0.34 }),
      leader: createFilmMaterial(),
      clip: createSolidMaterial({ color: design['color.brass.base'], metalness: design['material.brass.metalness'], roughness: design['material.brass.roughness'], shadowSide: null }, { isTinted: false, isMetal: true }),
    }
    return {
      materials: { ...materials, can: { ...own, poster, seasonPrint, casePrint } },
      dispose: () => {
        dispose()
        disposeMaterials(own)
      },
    }
  },
  create: (all) => createItems(films, all, ({ atlas, covers, field }) => new OpenFilmItem(all, cansOf(all.materials), atlas, covers, field)),
}

/** The words for a screen reader: all that is on the band and on the lid, and what the marks mean. */
export function describeFilm(film: BookView): string {
  return [
    film.year === null || film.year === undefined ? film.title : t('film.title-year.spoken', { title: film.title, year: String(film.year) }),
    film.authors.length > 0 && t('film.by.spoken', { names: formats().list(film.authors) }),
    film.runtimeMinutes !== null && film.runtimeMinutes !== undefined && t('film.minutes.spoken', { count: film.runtimeMinutes }),
    filmStatus(film),
    film.shelfRating && t('film.rating.spoken', { rating: ratingText(film.shelfRating) }),
  ].filter(Boolean).join(', ')
}

/** The words for a travel case: what is on its front, and how many seasons the user saw. */
function describeSeries(series: BookView): string {
  const { seasons = 0, seen = 0, count = 1 } = series.case ?? {}
  return [
    series.year == null ? series.title : t('film.title-year.spoken', { title: series.title, year: String(series.year) }),
    series.authors.length > 0 && t('film.by.spoken', { names: formats().list(series.authors) }),
    seasons > 0 && t('series.seasons', { count: seasons }),
    count > 1 && t('series.cases.spoken', { count }),
    seen > 0 && t('series.seen.spoken', { count: seen }),
    filmStatus(series),
    series.shelfRating && t('film.rating.spoken', { rating: ratingText(series.shelfRating) }),
  ].filter(Boolean).join(', ')
}
