import { Box3, Group, Mesh, Vector3 } from 'three'
import { t } from '../../texts/texts.ts'
import { BOOK } from '../friends/bookPlan.ts'
import type { Room } from '../room.ts'
import { SOLID } from '../solids.ts'
import { addScrew, WALL_Z } from './parts.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The free space between the bell and the rack. The bell shakes. */
const BESIDE_BELL_MM = 42
const WIRE = 2
const FREE = 1.5
/** The space for the letters, beside the one for the book. */
const LETTERS_MM = 90
const DEPTH = BOOK.thickness + 2 * FREE
const BACK_Z = -44
const TRAY = 2
const HEIGHT = { front: 11, post: 34, back: 46 }
/**
 * The chute for the letters stands on the back posts of the rack: two rails with a sheet of brass behind them. It has no front, so a letter leaves
 * forward. Its upper end is above each window.
 *
 * @property lip the lower edge of the sheet, above the bookcase. The next letter waits on it while the rack is full.
 * @property bands the heights of the bands that hold it at the wall
 */
const CHUTE = { sheet: 1.4, lip: { bottom: 61, height: 3, depth: 3.8 }, top: 560, bands: [84, 230, 376, 522], ear: 9 }
const INNER_BOOK = BOOK.width + 2 * BOOK.over + 2 * FREE

/** The two spaces of the rack in millimeters of the room. */
export function planRack({ deskBell, bookcase }: Pick<Room, 'deskBell' | 'bookcase'>) {
  const left = deskBell.x + BESIDE_BELL_MM
  const book = left + WIRE
  const letters = book + INNER_BOOK + WIRE
  return {
    left,
    right: letters + LETTERS_MM + WIRE,
    floor: bookcase.top + TRAY,
    /** The left lower back corner of the pages of the book. */
    book: { x: book + FREE + BOOK.over, y: bookcase.top + TRAY + BOOK.over, z: BACK_Z + WIRE + FREE },
    /** The space for the letters, see `Letters.ts`. */
    letters: { left: letters, right: letters + LETTERS_MM, back: BACK_Z + WIRE, front: BACK_Z + WIRE + DEPTH },
    /** How far the book rises before it is free of the wire at the front. */
    rise: HEIGHT.front + 5,
    /** The place above the tray where a letter waits in the chute, and the place that is above each window. */
    chute: { lip: CHUTE.lip.bottom + CHUTE.lip.height - TRAY, top: CHUTE.top - 60 },
  }
}

/** The brass rack on top of the bookcase, beside the bell. It has a space for the address book and one for letters. */
export class FriendsRack implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  onMove: () => void = () => undefined

  /** @param hasChute letters come down into this rack */
  constructor({ materials, room }: BodyParts, hasChute: boolean) {
    const { left, right, book, letters } = planRack(room)
    const { top } = room.bookcase
    const brass = new SolidBuilder()
    const bar = (x: number, y: number, z: number, width: number, height: number, depth: number) => {
      brass.block({ x, y, z, width, height, depth, bevel: 0.7, grain: height > width ? 'y' : 'x', seed: 7 })
    }
    const front = BACK_Z + WIRE + DEPTH
    const width = right - left
    bar(left, top, BACK_Z, width, TRAY, DEPTH + 2 * WIRE)
    bar(left, top + HEIGHT.front - WIRE, front, width, WIRE, WIRE)
    for (const y of [HEIGHT.front - WIRE, HEIGHT.back - WIRE]) bar(left, top + y, BACK_Z, width, WIRE, WIRE)
    for (const x of [left, letters.left - WIRE, right - WIRE]) {
      bar(x, top + TRAY, BACK_Z, WIRE, HEIGHT.back - TRAY - WIRE, WIRE)
      bar(x, top + TRAY, front, WIRE, HEIGHT.front - TRAY - WIRE, WIRE)
      bar(x, top + HEIGHT.post - WIRE, BACK_Z + WIRE, WIRE, WIRE, DEPTH)
      bar(x, top + HEIGHT.front, front, WIRE, HEIGHT.post - HEIGHT.front, WIRE)
    }
    if (hasChute) addChute(brass, top, letters)
    const mesh = new Mesh(brass.build(), materials.brass)
    mesh.receiveShadow = true
    // The shadow of so thin a wire isn't visible, and it would cost a draw call in each picture of the shadows.
    mesh.userData[SOLID] = true
    this.group.add(mesh)
    this.hotspot = {
      order: 1,
      box: new Box3(new Vector3(left - 3, top - 1, BACK_Z), new Vector3(book.x + BOOK.width + BOOK.over + 3, book.y + BOOK.height + 3, front + 2)),
    }
  }

  dispose() {
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

function addChute(brass: SolidBuilder, top: number, { left, right, front }: { left: number; right: number; front: number }) {
  const { sheet, lip, bands, ear } = CHUTE
  const height = CHUTE.top - HEIGHT.back
  for (const x of [left - WIRE, right]) brass.block({ x, y: top + HEIGHT.back, z: BACK_Z, width: WIRE, height, depth: front - BACK_Z, bevel: 0.6, grain: 'y', seed: 8 })
  const behind = BACK_Z - sheet
  brass.block({ x: left - WIRE, y: top + lip.bottom, z: behind, width: right - left + 2 * WIRE, height: CHUTE.top - lip.bottom, depth: sheet, bevel: 0.4, grain: 'y', seed: 9, crown: 0.22 })
  brass.block({ x: left, y: top + lip.bottom, z: BACK_Z, width: right - left, height: lip.height, depth: lip.depth, bevel: 1.2, grain: 'x', seed: 10 })
  for (const y of bands) {
    brass.block({ x: left - WIRE - ear, y: top + y, z: behind - 1.6, width: right - left + 2 * (WIRE + ear), height: 6, depth: 1.6, bevel: 0.5, grain: 'x', seed: 11 })
    for (const x of [left - WIRE - ear / 2, right + WIRE + ear / 2]) {
      addScrew(brass, x, top + y + 3, behind, 1.7, x)
      brass.block({ x: x - 2, y: top + y + 1, z: WALL_Z, width: 4, height: 4, depth: behind - 1.6 - WALL_Z, bevel: 0.6, grain: 'x', seed: 12 })
    }
  }
}

const rack = (hasChute: boolean) => defineObject({
  create: (parts) => new FriendsRack(parts, hasChute),
  describe: (body, { addressBook }) => [
    {
      role: 'button',
      name: 'address-book',
      label: t('friends.book.spoken'),
      isExpanded: addressBook.isOpen,
      hotspot: () => body?.hotspot ?? null,
      use: addressBook.open,
    },
  ],
})

export const friendsRack = rack(false)
/** For a room with the role `letters`. */
export const letterRack = rack(true)
