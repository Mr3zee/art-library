import { tokens } from '../../../design/design.ts'
import { books } from '../../books/books.ts'
import { addressBook } from '../../objects/AddressBook.ts'
import { friendsRack } from '../../objects/FriendsRack.ts'
import { oldLabels } from '../../objects/LabelRing.ts'
import { note, sign } from '../../objects/PaperSigns.ts'
import { doors, labels } from '../../objects/ShelfFittings.ts'
import { spareLabel } from '../../objects/SpareLabel.ts'
import type { RoomDescription } from '../RoomDescription.ts'
import { withoutItems } from './emptyShelves.ts'
import { furniture } from './furniture.ts'
import { layOutFilmRoom } from './layout.ts'
import { cartLever, lever } from './lever.ts'
import { HAND_TAPE, ORANGE, PAINTS, TAPE } from './paints.ts'
import { phone } from './PhoneObject.ts'
import { speaker } from './SpeakerObject.ts'
import { arches, plaster } from './surfaces.ts'
import { buildTapeHolder, crate, drawers, duster, lamp } from './things.ts'
import { waySign } from './WaySign.ts'

/** The room of the films and the series, of about 1970: a sand wall with large arches, walnut, brass, and orange for the hand. */
export const room: RoomDescription = {
  id: 'films',
  wing: 'VIDEO',
  // The cans and the cases of the films come with their own kind of item. Until then, the shelves are empty.
  items: books,
  library: withoutItems,
  crated: () => [],
  layout: layOutFilmRoom,
  look: {
    wall: { surface: arches, color: '#c9ab78' },
    lowerWall: { surface: plaster, color: '#23484c' },
    floor: '#3a2114',
    wood: { light: '#7b452a', base: '#59301c', dark: '#35190d', grain: '#1a0b06' },
    lampShade: ORANGE,
    label: { holder: buildTapeHolder, metal: PAINTS.chrome, letters: 12.8, tape: TAPE, spareTape: HAND_TAPE },
    cratePaint: PAINTS.ivory.color,
    bookCloth: ORANGE,
    paints: PAINTS,
    hand: { color: ORANGE, metalness: 0, roughness: 0.3 },
    // The walnut and the black tape are darker than the things of the first room.
    nightLight: tokens['light.night'] * 1.7,
  },
  shutter: 'curtain',
  furniture,
  objects: { lever, cartLever, lamp, bell: speaker, duster, drawers, note, sign, labels, spareLabel, oldLabels, crate, doors, deskBell: phone, friendsRack, addressBook, waySign },
  fixings: {
    lever: 'cabinet',
    cartLever: 'cart',
    lamp: 'ceiling',
    bell: 'cabinet',
    duster: 'wall',
    drawers: 'cabinet',
    note: 'wall',
    sign: 'cart',
    labels: 'boards',
    spareLabel: 'wall',
    oldLabels: 'wall',
    crate: 'floor',
    doors: 'boards',
    deskBell: 'wall',
    friendsRack: 'cabinet',
    addressBook: 'cabinet',
    waySign: 'wall',
  },
  sounds: { row: 'ratchet', stop: 'stop' },
  visit: {
    colors: { wall: '#b9a98a', lowerWall: '#3a3f44' },
    hidden: ['deskBell', 'friendsRack', 'addressBook', 'duster', 'spareLabel', 'oldLabels', 'crate', 'note', 'waySign'],
    usable: ['lever', 'cart-lever', 'lamp', 'bell'],
  },
  extensions: { left: null, right: null },
  budgets: { lights: 4, textures: 44, textBytes: 70_000_000, programs: 40, drawCalls: 195, triangles: 360_000 },
}
