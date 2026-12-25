import { getCanStandMm, getStackRules, type BookView } from 'art-library-client'
import { Color, type IUniform, type Texture } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { tokens as design } from '../../design/design.ts'
import { formats, t } from '../../texts/texts.ts'
import { createItems } from '../books/createItems.ts'
import { frontMarksOf, frontParts, type FrontMarks } from '../books/frontMarks.ts'
import type { ItemBox, ItemKind, PartOfKind } from '../books/itemKind.ts'
import { clearSpine } from '../books/paintSpine.ts'
import { ratingText } from '../books/text.ts'
import { createCanMaterial } from '../materials/bookMaterial.ts'
import { disposeMaterials } from '../materials/furnitureMaterials.ts'
import { createPlainMaterial, createSolidMaterial } from '../materials/solidMaterial.ts'
import { createItemMaterials, type CanMaterials, type ItemMaterials } from '../materials/itemMaterials.ts'
import { BAND, canBoxes, rimBox, STAND, TAPE } from './canForm.ts'
import { createShelfCan, createStand } from './canGeometry.ts'
import { planCan } from './canPlan.ts'
import { restOf, tapeOf, weightOf } from './canStyle.ts'
import { bandColors, canSticker, drawLabel, forgetBands, paintBand, planBand } from './paintBand.ts'
import { createFilmMaterial } from './filmMaterial.ts'
import { filmStatus } from './filmText.ts'
import { OpenCan } from './OpenCan.ts'

function cansOf({ can }: ItemMaterials): CanMaterials {
  if (!can) throw new Error('This room has no materials for film cans.')
  return can
}

const stackRules = getStackRules()

/** The tape hangs from the upper end of the lid, and the sticker is on its right lower part, inside of the round edge. */
const frontMarks: FrontMarks = {
  cloth: (_, { thickness, height }) => [[thickness, height - 34, -height / 2 - 7], [thickness + 0.6, height - 1, -height / 2 + 7]],
  sticker: (_, { height }) => ({ y: height * 0.17, across: height * 0.715 }),
  printed: canSticker,
  printedAt: (film) => film.heightMm / 2 + BAND.rating - canSticker(film).height / 2,
}

const parts: readonly PartOfKind[] = [
  {
    name: 'can',
    createGeometry: createShelfCan,
    triangles: 156,
    materialOf: (materials) => cansOf(materials).shelf,
    hasPictures: true,
    of: (film, { thickness, height, depth }) => ({ size: [thickness, height, depth], offset: [0, 0, 0], color: new Color(bandColors(film).paper), traits: [film.variation / 10_000, 0, tapeOf(film)] }),
  },
  {
    name: 'stand',
    createGeometry: createStand,
    triangles: 60,
    materialOf: (materials) => cansOf(materials).shelf,
    isStand: true,
    shownOn: 'front',
    of: (_, { thickness }) => {
      const [[left, bottom, back], [right, top, front]] = STAND
      return { size: [thickness + right - left, top - bottom, front - back], offset: [left, bottom, front], traits: [0, 0, 0] }
    },
  },
  ...frontParts(frontMarks),
]

/** The film cans: one diameter, and three thicknesses for short, usual, and long films. The client gives the size (`canLook` in `shared/client`). */
export const films: ItemKind = {
  name: 'film can',
  opensAs: 'film',
  // The case of a series opens with its own step.
  canOpen: ({ kind }) => kind === 'FILM',
  // The slip lies on the can, so the reader still sees the card with the line that failed.
  slipArea: (width, height) => {
    const { can, card } = planCan(width, height)
    return can.x < card.left ? { width: card.left, height } : { width, height: card.top }
  },
  sizeOf: (film) => ({ thickness: film.thicknessMm, height: film.heightMm, depth: film.widthMm }),
  weightOf,
  restOf,
  positions: {
    // The rim is 3 mm down in the groove, so the can goes up before it comes out.
    standing: { widthOf: ({ thickness }) => thickness, rise: -3, back: 0, lift: 7, hover: { isTipping: false, out: 0, up: 4 } },
    lying: { widthOf: ({ height }) => height, rise: 0, back: 0, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
    'face-out': { widthOf: getCanStandMm, rise: 7, back: 7, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
  },
  stack: { most: stackRules.most, air: stackRules.airMm },
  canLean: false,
  parts,
  boxesOf: canBoxes,
  marksOf: (film, size, position) => {
    if (position === 'face-out') return frontMarksOf(film, size, frontMarks)
    const sticker = film.shelfRating ? canSticker(film) : null
    const angleOf = (down: number) => -down / (size.height / 2)
    const tape: ItemBox = rimBox(size, TAPE.angle - TAPE.half, TAPE.angle + TAPE.half, [0, size.thickness])
    return {
      status: film.ribbon ? tape : null,
      rating: sticker && rimBox(size, angleOf(BAND.rating + sticker.height / 2), angleOf(BAND.rating - sticker.height / 2), [(size.thickness - sticker.width) / 2, (size.thickness + sticker.width) / 2]),
    }
  },
  edge: {
    widest: 40,
    sizeOf: (film) => ({ width: film.thicknessMm, height: film.heightMm }),
    plan: planBand,
    clear: clearSpine,
    paint: paintBand,
    forget: forgetBands,
  },
  front: { width: 112, height: 168, drawTitle: drawLabel },
  // Tin on wood gets its own sounds later. Until then, a can sounds like a thin book.
  sounds: { lift: 'lift', land: 'thud', plunge: 'plunge' },
  describe: describeFilm,
  describeRow: (name, count) => (name === null ? t('film.cart.spoken', { count }) : t('film.shelf.spoken', { name, count })),
  createMaterials: (shared, tokens) => {
    const { materials, dispose } = createItemMaterials(shared, tokens)
    const poster: IUniform<Texture | null> = { value: null }
    const create = (picture: IUniform<Texture | null>) => createCanMaterial(shared.surfaces.brass, materials.book, colors.tin, picture)
    // The things in the can share the shader of all solid things, so an opening compiles nothing.
    const own = {
      shelf: create(materials.covers),
      hand: create(poster),
      reel: createSolidMaterial({ color: colors.tin.light, metalness: 0.75, roughness: 0.42, normalMap: shared.surfaces.brass.normal, shadowSide: null }, { detail: shared.surfaces.brass.detail, tile: shared.surfaces.brass.tile, isTinted: false }),
      film: createSolidMaterial({ color: colors.acetate, roughness: 0.34 }),
      leader: createFilmMaterial(),
      clip: createPlainMaterial({ color: design['color.brass.base'], metalness: design['material.brass.metalness'], roughness: design['material.brass.roughness'] }),
    }
    return {
      materials: { ...materials, can: { ...own, poster } },
      dispose: () => {
        dispose()
        disposeMaterials(own)
      },
    }
  },
  create: (all) => createItems(films, all, ({ atlas, covers, field }) => new OpenCan(all, cansOf(all.materials), atlas, covers, field)),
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
