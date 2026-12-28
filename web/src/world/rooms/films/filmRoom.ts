import { tokens } from '../../../design/design.ts'
import colors from '../../../design/films.colors.json' with { type: 'json' }
import { onlyItems } from '../../books/emptyShelves.ts'
import { films } from '../../films/films.ts'
import { addressBookOnly } from '../../friends/book.ts'
import { rangeOf } from '../../objects/drawerLetters.ts'
import { oldLabels } from '../../objects/LabelRing.ts'
import { lift } from '../../objects/LiftObject.ts'
import { WARM_LIGHT } from '../../objects/lampLight.ts'
import { note, sign } from '../../objects/PaperSigns.ts'
import { doors, labels } from '../../objects/ShelfFittings.ts'
import { spareLabel } from '../../objects/SpareLabel.ts'
import { waySign } from '../../objects/WaySigns.ts'
import { t } from '../../../texts/texts.ts'
import type { RoomDescription } from '../RoomDescription.ts'
import { canWords } from './crateWords.ts'
import { addDoorPull } from './doorPull.ts'
import { filmShelfWords } from './shelfWords.ts'
import { furniture } from './furniture.ts'
import { layOutFilmRoom } from './layout.ts'
import { cartLever, lever } from './lever.ts'
import { HAND_TAPE, ORANGE, PAINTS, TAPE } from './paints.ts'
import { phone } from './PhoneObject.ts'
import { projector } from './projector.ts'
import { speaker } from './SpeakerObject.ts'
import { arches, plaster } from './surfaces.ts'
import { buildTapeHolder, crate, drawers, duster, lamp } from './things.ts'

/** The room of the films and the series, of about 1970: a sand wall with large arches, walnut, brass, and orange for the hand. */
export const room: RoomDescription = {
  id: 'films',
  wing: 'VIDEO',
  items: films,
  ...onlyItems(true),
  crateWords: canWords,
  shelfWords: filmShelfWords,
  layout: layOutFilmRoom,
  look: {
    wall: { surface: arches, color: colors.wall },
    lowerWall: { surface: plaster, color: colors.lowerWall },
    floor: colors.floor,
    wood: colors.wood,
    lampShade: ORANGE,
    label: { holder: buildTapeHolder, metal: PAINTS.chrome, letters: 12.8, tape: TAPE, spareTape: HAND_TAPE },
    // The middle rail ends below the pull, so the groove behind the pull is free.
    doors: { rail: 0.3, addPull: addDoorPull },
    cratePaint: PAINTS.ivory.color,
    // The orange of the hand is a paint. Cloth takes the dye deeper, so the book is not the loudest thing on the wall.
    bookCloth: colors.bookCloth,
    paints: PAINTS,
    hand: { color: ORANGE, metalness: 0, roughness: 0.3 },
    light: WARM_LIGHT,
    // The walnut and the black tape are darker than the things of the first room.
    nightLight: tokens['light.night'] * 1.7,
  },
  catalog: {
    records: 'VIDEO',
    // The orange drawer is for new cards.
    opens: (drawer, count) => (drawer === count - 1 ? { side: 'hand', letters: null } : { side: 'find', letters: rangeOf(drawer, count - 1) }),
    correctsIn: (_, count) => count - 1,
    added: (shelf, title) => (shelf === null ? t('films.added.cart.spoken', { title }) : t('catalog.added.spoken', { shelf, title })),
  },
  shutter: 'curtain',
  furniture,
  objects: { lever, cartLever, lamp, bell: speaker, duster, drawers, lift, note, sign, labels, spareLabel, oldLabels, crate, doors, deskBell: phone, waySign },
  friends: addressBookOnly,
  fixings: {
    lever: 'cabinet',
    cartLever: 'cart',
    lamp: 'ceiling',
    bell: 'cabinet',
    duster: 'wall',
    drawers: 'cabinet',
    lift: 'cabinet',
    note: 'wall',
    sign: 'cart',
    labels: 'boards',
    spareLabel: 'wall',
    oldLabels: 'wall',
    crate: 'opening',
    doors: 'boards',
    deskBell: 'wall',
    friendsRack: 'cabinet',
    addressBook: 'cabinet',
    waySign: 'wall',
  },
  sounds: { row: 'ratchet', stop: 'stop' },
  visit: {
    colors: colors.visit,
    hidden: ['deskBell', 'friendsRack', 'addressBook', 'duster', 'spareLabel', 'oldLabels', 'crate', 'note', 'waySign'],
    usable: ['lever', 'cart-lever', 'lamp', 'bell'],
  },
  extensions: { left: projector, right: projector },
  budgets: { lights: 4, textures: 48, textBytes: 70_000_000, programs: 40, drawCalls: 215, triangles: 800_000 },
}
