import { Box3, Group, Matrix4, Mesh, Vector3 } from 'three'
import { t } from '../../texts/texts.ts'
import { BOOK } from '../friends/bookPlan.ts'
import type { Room } from '../room.ts'
import { SOLID } from '../solids.ts'
import { LiveForm, type Patch } from './LiveForm.ts'
import { addScrew, facing, WALL_Z } from './parts.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'
import { addSolder, addWire } from './wire.ts'

/** The free space between the bell and the rack. The bell shakes. */
const BESIDE_BELL_MM = 42
const WIRE = 2
const ROD = { radius: 1.1, bend: 5, solder: 1.55 }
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
const CHUTE = { sheet: 1.4, lip: { bottom: 61, height: 3, depth: 3.8 }, top: 560, bands: [84, 230, 376, 522], ear: 9, rib: { height: 0.9, width: 5 } }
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
    const front = BACK_Z + WIRE + DEPTH
    const half = WIRE / 2
    const [foot, z] = [top + TRAY - 0.4, { back: BACK_Z + half, front: front + half }]
    const posts = [left + half, letters.left - half, right - half]
    const [first = left, middle = left, last = right] = posts
    brass.block({ x: left, y: top, z: BACK_Z, width: right - left, height: TRAY, depth: DEPTH + 2 * WIRE, bevel: 0.7, grain: 'x', seed: 7, crown: 0.05 })
    // One wire goes up at the left, over the back, and down at the right.
    const arch = top + HEIGHT.back - half
    addWire(brass, [[first, foot, z.back], [first, arch, z.back], [last, arch, z.back], [last, foot, z.back]], ROD.radius, ROD.bend)
    addWire(brass, [[middle, foot, z.back], [middle, arch, z.back]], ROD.radius)
    // Each side is a wire that comes up at the front and bends to the back.
    const side = top + HEIGHT.post - half
    for (const x of posts) addWire(brass, [[x, foot, z.front], [x, side, z.front], [x, side, z.back]], ROD.radius, ROD.bend)
    const rail = top + HEIGHT.front - half
    for (const depth of [z.back, z.front]) addWire(brass, [[first, rail, depth], [last, rail, depth]], ROD.radius)
    addSolder(brass, [...posts.flatMap((x): [number, number, number][] => [[x, rail, z.back], [x, rail, z.front], [x, side, z.back]]), [middle, arch, z.back]], ROD.solder)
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
  const foot = top + HEIGHT.post - WIRE / 2
  const height = top + CHUTE.top - foot
  for (const x of [left - WIRE, right]) {
    brass.block({ x: x + 0.3, y: foot, z: BACK_Z, width: WIRE - 0.6, height, depth: front - BACK_Z - 1, bevel: 0.4, grain: 'y', seed: 8 })
    // The front edge of the sheet is rolled in, so a letter can't cut itself.
    addWire(brass, [[x + WIRE / 2, foot, front - 1], [x + WIRE / 2, top + CHUTE.top, front - 1]], 1.25)
  }
  const behind = BACK_Z - sheet
  const back = pressedSheet(left - WIRE, top + lip.bottom, right - left + 2 * WIRE, CHUTE.top - lip.bottom)
  brass.add(back, new Matrix4(), (x) => 1 - 0.3 * Math.exp(-Math.min(x - left + WIRE, right + WIRE - x) / 2.5), 9)
  back.dispose()
  brass.block({ x: left, y: top + lip.bottom, z: BACK_Z, width: right - left, height: lip.height, depth: lip.depth, bevel: 1.2, grain: 'x', seed: 10, crown: 0.2 })
  const wide = right - left + 2 * (WIRE + ear)
  for (const y of bands) {
    brass.plate({ x: left - WIRE - ear, y: top + y, z: behind - 1.6, width: wide, height: 8, depth: 1.6, bevel: 0.5, round: 3.9, corners: 6 })
    for (const x of [left - WIRE - ear / 2, right + WIRE + ear / 2]) {
      addScrew(brass, x, top + y + 4, behind, 2.1, x)
      // A turned foot on the wall carries the band.
      const long = behind - 1.6 - WALL_Z
      brass.add(turned([[0, 0], [7, 0], [7, 1.2], [5, 2.4], [3, 5], [2.4, 9], [2.4, long - 6], [3.2, long - 2], [3.2, long], [0, long]], 18), facing(x, top + y + 4, WALL_Z))
    }
  }
}

/** The back of the chute: a brass sheet with pressed ribs, which make it stiff. A letter slides on them. */
function pressedSheet(x: number, y: number, width: number, height: number) {
  const { sheet, rib } = CHUTE
  const columns = 65
  const ribs = [0.24, 0.5, 0.76].map((share) => share * width)
  const front = (across: number) => BACK_Z + rib.height * ribs.reduce((sum, middle) => sum + (Math.abs(across - middle) < rib.width ? 0.5 + 0.5 * Math.cos(((across - middle) / rib.width) * Math.PI) : 0), 0)
  const face = (depth: number, out: number): Patch => ({
    columns, rows: 2, out: [0, 0, out],
    at: (column, row, spot) => {
      const across = (column / (columns - 1)) * width
      Object.assign(spot, { x: x + across, y: y + row * height, z: front(across) - depth })
    },
  })
  const end = (up: number, out: number): Patch => ({
    columns, rows: 2, out: [0, out, 0],
    at: (column, row, spot) => {
      const across = (column / (columns - 1)) * width
      Object.assign(spot, { x: x + across, y: up, z: front(across) - row * sheet })
    },
  })
  // `SolidBuilder.add` makes the pattern of the brass larger.
  return new LiveForm([face(0, 1), face(sheet, -1), end(y, -1), end(y + height, 1)], 8).geometry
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
