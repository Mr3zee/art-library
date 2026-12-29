import { BackSide, DoubleSide, Vector2 } from 'three'
import colors from '../../../design/books.colors.json' with { type: 'json' }
import { tokens } from '../../../design/design.ts'
import { books } from '../../books/books.ts'
import { onlyItems } from '../../books/emptyShelves.ts'
import { addressBookWithLetters } from '../../friends/book.ts'
import { bell } from '../../objects/BellObject.ts'
import { drawers } from '../../objects/CatalogDrawers.ts'
import { crate } from '../../objects/CrateObject.ts'
import { deskBell } from '../../objects/DeskBell.ts'
import { duster } from '../../objects/DusterObject.ts'
import { oldLabels } from '../../objects/LabelRing.ts'
import { buildHolder } from '../../objects/labelForm.ts'
import { lamp } from '../../objects/LampObject.ts'
import { WARM_LIGHT } from '../../objects/lampLight.ts'
import { lever } from '../../objects/LeverObject.ts'
import { lift } from '../../objects/LiftObject.ts'
import { wheelOf } from '../../objects/WheelObject.ts'
import { BOOK_WHEEL } from '../../objects/wheelPlan.ts'
import { wheelSignOf } from '../../objects/WheelSign.ts'
import { note } from '../../objects/PaperSigns.ts'
import { addDoorKnob } from '../../objects/rosette.ts'
import { doors, labels } from '../../objects/ShelfFittings.ts'
import { spareLabel } from '../../objects/SpareLabel.ts'
import { waySign } from '../../objects/WaySigns.ts'
import { PAPER_IN_ROOM } from '../../materials/paintNamed.ts'
import { createSolidMaterial } from '../../materials/solidMaterial.ts'
import { createRoom } from '../../room.ts'
import { t } from '../../../texts/texts.ts'
import type { RoomDescription } from '../RoomDescription.ts'
import { bookWords } from './crateWords.ts'
import { bookShelfWords } from './shelfWords.ts'
import { furniture } from './furniture.ts'
import { readingChair } from './readingChair.ts'
import { paint, wallpaper } from './surfaces.ts'

/** The leather of the chair has a finer grain than the one of the old books. */
const FURNITURE_LEATHER = { width: 34, height: 34 }

/** The room of the books: old wallpaper over painted boards, oak, and brass. */
export const room: RoomDescription = {
  id: 'books',
  wing: 'BOOKS',
  items: books,
  ...onlyItems(false),
  crateWords: bookWords,
  shelfWords: bookShelfWords,
  layout: (shape, tokens) => createRoom(shape, tokens, BOOK_WHEEL),
  look: {
    wall: { surface: wallpaper, color: tokens['color.wall.base'] },
    lowerWall: { surface: paint, color: tokens['color.wall.dark'] },
    floor: tokens['color.floor.base'],
    wood: 'as the desk',
    lampShade: tokens['color.shade.base'],
    label: { holder: buildHolder, metal: 'brass', letters: tokens['size.label-text'] * 1.12, tape: null, spareTape: null },
    doors: { rail: 0.42, addPull: addDoorKnob },
    cratePaint: null,
    bookCloth: tokens['color.ribbon.dropped'],
    // The things of the reading corner.
    paints: {
      leather: ({ surfaces: { leather } }) => createSolidMaterial({ color: colors.leather, roughness: 0.48, normalMap: leather.normal, normalScale: new Vector2(0.2, 0.2) }, { ...leather, tile: FURNITURE_LEATHER }),
      // Old nails are dull. On a smooth one, the window by night is a patch with a hard end, and the round head looks like a small bolt.
      nails: ({ recipes }) => Object.assign(recipes.brass(), { roughness: 0.55 }),
      cover: ({ surfaces: { cloth } }) => createSolidMaterial({ color: colors.cover, roughness: 0.85, normalMap: cloth.normal, normalScale: new Vector2(0.7, 0.7) }, cloth),
      pages: { color: colors.pages, metalness: 0, roughness: 0.95 },
      // One picture has the paint and the steel of the trolley and its papers. Only the papers get the light of a page, and the packing
      // slip gets all of it on its way to the hand, see `TrolleyObject`. The steel lies below the paint.
      // All parts are closed forms, so their shadow needs no shader for both sides.
      trolley: ({ surfaces: { paper }, night }) => {
        const inHand = { value: PAPER_IN_ROOM }
        return Object.assign(createSolidMaterial(
          { color: 'white', roughness: 0.5, side: DoubleSide, shadowSide: BackSide, normalMap: paper.normal, normalScale: new Vector2(0.15, 0.15) },
          { hasPictures: true, isPaperOpaque: true, raised: -0.35, inHand, lightBack: 2.4, tile: paper.tile, night },
        ), { inHand })
      },
    },
    hand: { color: tokens['color.brass.base'], metalness: tokens['material.brass.metalness'], roughness: tokens['material.brass.roughness'] },
    light: WARM_LIGHT,
    nightLight: tokens['light.night'],
  },
  catalog: {
    records: null,
    opens: () => ({ side: null, letters: null }),
    correctsIn: (last) => last,
    added: (shelf, title) => (shelf === null ? t('catalog.added.cart.spoken', { title }) : t('catalog.added.spoken', { shelf, title })),
  },
  shutter: 'slats',
  furniture,
  objects: { lever, wheel: wheelOf(BOOK_WHEEL), lamp, bell, duster, drawers, lift, note, sign: wheelSignOf(BOOK_WHEEL, 'wheel.refusal'), labels, spareLabel, oldLabels, crate, doors, deskBell, waySign },
  friends: addressBookWithLetters,
  lightTable: null,
  fixings: {
    lever: 'cabinet',
    wheel: 'floor',
    lamp: 'ceiling',
    bell: 'wall',
    duster: 'wall',
    drawers: 'cabinet',
    lift: 'cabinet',
    note: 'wall',
    sign: 'cart',
    labels: 'boards',
    spareLabel: 'wall',
    oldLabels: 'wall',
    crate: 'opening',
    delivery: 'cabinet',
    doors: 'boards',
    deskBell: 'cabinet',
    friendsRack: 'cabinet',
    addressBook: 'cabinet',
    letters: 'cabinet',
    waySign: 'wall',
  },
  sounds: { row: 'ratchet', stop: 'stop' },
  visit: {
    colors: { wall: tokens['color.wall.friend'], lowerWall: tokens['color.wall.friend-dark'] },
    hidden: ['deskBell', 'friendsRack', 'addressBook', 'letters', 'duster', 'spareLabel', 'oldLabels', 'crate', 'trolley', 'delivery', 'note', 'waySign'],
    usable: ['lever', 'crank', 'lamp', 'bell'],
  },
  extensions: { left: readingChair, right: readingChair },
  budgets: { lights: 4, textures: 42, texturesOpen: 45, textBytes: 70_000_000, programs: 40, drawCalls: 210, triangles: 860_000 },
}
