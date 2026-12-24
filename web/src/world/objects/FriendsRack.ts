import { Box3, Group, Mesh, Vector3 } from 'three'
import { t } from '../../texts/texts.ts'
import { BOOK } from '../friends/bookPlan.ts'
import type { Room } from '../room.ts'
import { SOLID } from '../solids.ts'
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
    /** Empty until the letters of the friends come (step 3 of `docs/friends-room.md`). */
    letters: { left: letters, right: letters + LETTERS_MM, back: BACK_Z + WIRE, front: BACK_Z + WIRE + DEPTH },
    /** How far the book rises before it is free of the wire at the front. */
    rise: HEIGHT.front + 5,
  }
}

/** The brass rack on top of the bookcase, beside the bell. It has a space for the address book and one for letters. */
export class FriendsRack implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  onMove: () => void = () => undefined

  constructor({ materials, room }: BodyParts) {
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

export const friendsRack = defineObject({
  create: (parts) => new FriendsRack(parts),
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
