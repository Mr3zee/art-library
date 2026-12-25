import { getCanStandMm, getStackRules, type BookView } from 'art-library-client'
import { Color, type IUniform, type Texture } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { formats, t } from '../../texts/texts.ts'
import { createItems } from '../books/createItems.ts'
import { frontMarksOf, frontParts, type FrontMarks } from '../books/frontMarks.ts'
import type { ItemBox, ItemKind, PartOfKind } from '../books/itemKind.ts'
import { clearSpine, stickerOf } from '../books/paintSpine.ts'
import { ratingText, statusName } from '../books/text.ts'
import { createCanMaterial } from '../materials/bookMaterial.ts'
import { disposeMaterials } from '../materials/furnitureMaterials.ts'
import { createItemMaterials, type CanMaterials, type ItemMaterials } from '../materials/itemMaterials.ts'
import { BAND, canBoxes, rimBox, STAND, TAPE } from './canForm.ts'
import { createShelfCan, createStand } from './canGeometry.ts'
import { restOf, tapeOf, weightOf } from './canStyle.ts'
import { bandColors, drawLabel, forgetBands, paintBand, planBand } from './paintBand.ts'
import { PulledCan } from './PulledCan.ts'

function cansOf({ can }: ItemMaterials): CanMaterials {
  if (!can) throw new Error('This room has no materials for film cans.')
  return can
}

const stackRules = getStackRules()

/** The tape hangs from the upper end of the lid, and the sticker is on its right lower part, inside of the round edge. */
const frontMarks: FrontMarks = {
  cloth: (_, { thickness, height }) => [[thickness, height - 34, -height / 2 - 7], [thickness + 0.6, height - 1, -height / 2 + 7]],
  sticker: (_, { height }) => ({ y: height * 0.17, across: height * 0.715 }),
  printedAt: (film) => film.heightMm / 2 + BAND.rating - stickerOf(film).height / 2,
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
  opensAs: 'tag',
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
    const sticker = film.shelfRating ? stickerOf(film) : null
    const angleOf = (down: number) => -down / (size.height / 2)
    const tape: ItemBox = rimBox(size, TAPE.angle - TAPE.half, TAPE.angle + TAPE.half, [0, size.thickness])
    return {
      status: film.ribbon ? tape : null,
      rating: sticker && rimBox(size, angleOf(BAND.rating + sticker.height / 2), angleOf(BAND.rating - sticker.height / 2), [(size.thickness - sticker.width) / 2, (size.thickness + sticker.width) / 2]),
    }
  },
  edge: {
    widest: 27,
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
    const pictures: CanMaterials['pictures'] = { hand: { value: null }, tag: { value: null } }
    const create = (picture: IUniform<Texture | null>) => createCanMaterial(shared.surfaces.brass, materials.book, colors.tin, picture)
    const own = { shelf: create(materials.covers), hand: create(pictures.hand), tag: create(pictures.tag) }
    return {
      materials: { ...materials, can: { ...own, pictures } },
      dispose: () => {
        dispose()
        disposeMaterials(own)
      },
    }
  },
  create: (all) => createItems(films, all, ({ atlas, covers, field }) => new PulledCan(all, cansOf(all.materials), atlas, covers, field)),
}

/** The words for a screen reader: all that is on the band and on the lid, and what the marks mean. */
export function describeFilm(film: BookView): string {
  return [
    film.year === null || film.year === undefined ? film.title : t('film.title-year.spoken', { title: film.title, year: String(film.year) }),
    film.authors.length > 0 && t('film.by.spoken', { names: formats().list(film.authors) }),
    film.runtimeMinutes !== null && film.runtimeMinutes !== undefined && t('film.minutes.spoken', { count: film.runtimeMinutes }),
    film.ribbon && (film.ribbon.name ?? filmStatus(film)),
    film.shelfRating && t('film.rating.spoken', { rating: ratingText(film.shelfRating) }),
  ].filter(Boolean).join(', ')
}

const FILM_STATUSES: Partial<Record<string, () => string>> = {
  NOT_STARTED: () => t('film.status.not-started'),
  IN_PROGRESS: () => t('film.status.in-progress'),
  FINISHED: () => t('film.status.finished'),
}

const filmStatus = ({ ribbon }: BookView) => (ribbon ? (FILM_STATUSES[ribbon.status ?? '']?.() ?? statusName(ribbon)) : '')
