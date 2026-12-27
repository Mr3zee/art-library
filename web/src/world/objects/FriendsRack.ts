import { Box3, Group, Matrix4, Mesh, SphereGeometry, Vector3 } from 'three'
import { t } from '../../texts/texts.ts'
import { BOOK, COVER_WIDTH } from '../friends/bookPlan.ts'
import type { Room } from '../room.ts'
import { hash } from '../../design/noise.ts'
import { joinGeometries } from './joinGeometries.ts'
import { LiveForm, type Patch } from './LiveForm.ts'
import { addScrew, facing, WALL_Z } from './parts.ts'
import { boxesOf, shadowBox, withPlainShadow } from './plainShadow.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { turned } from './turned.ts'
import { addRod, addSolder, addWire } from './wire.ts'

/** The free space between the bell and the rack. The bell shakes. */
const BESIDE_BELL_MM = 42
const WIRE = 2
const ROD = { radius: 1.1, bend: 5, solder: 1.55 }
const FREE = 1.5
/** The space for the letters, beside the one for the book. */
const LETTERS_MM = 90
const DEPTH = BOOK.thickness + 2 * FREE
const BACK_Z = -44
/** The floor of the rack is a row of thin rods from the front to the back. A letter and the book stand across them. */
const TRAY = 2
const FLOOR = { radius: TRAY / 2, gap: 11 }
const HEIGHT = { front: 11, post: 34, back: 46 }
/**
 * The chute for the letters stands on the back posts of the rack: two rails with a sheet of brass behind them. It has no front, so a letter leaves
 * forward. Its upper end is above each window.
 *
 * @property lip the lower edge of the sheet, above the bookcase. The next letter waits on it while the rack is full.
 * @property bands the heights of the bands that hold it at the wall
 */
const CHUTE = { sheet: 1.4, lip: { bottom: 60.2, height: 3.8 }, top: 560, bands: [84, 230, 376, 522], ear: 9, rib: { height: 0.8, width: 2.6 }, foot: { radius: 11, thickness: 1.6, screw: 7.4 } }
/** A rod that carries a band is thin, and the band covers most of it. */
const ROD_FACETS = 12
/** The sheet is as wide as the space for the letters with its two wires. */
const SHEET_WIDTH = LETTERS_MM + 2 * WIRE
/** A box in a round wire is so much smaller at each side, in parts of its thickness. */
const ROUND = 0.15
/** A piece that isn't larger, such as the round end of a wire, throws no shadow of its own. */
const SMALL_MM = 3
const INNER_BOOK = COVER_WIDTH + BOOK.over + 2 * FREE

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
    /** The drops, the rivets, the screws, and the flat plates. Nobody sees their shadow. */
    const small = new SolidBuilder()
    const front = BACK_Z + WIRE + DEPTH
    const half = WIRE / 2
    const [foot, z] = [top + FLOOR.radius, { back: BACK_Z + half, front: front + half }]
    const posts = [left + half, letters.left - half, right - half]
    const [first = left, middle = left, last = right] = posts
    const count = Math.round((last - first) / FLOOR.gap)
    for (let index = 1; index < count; index++) {
      const x = first + ((last - first) * index) / count
      addRod(brass, new Vector3(x, foot, z.back), new Vector3(x, foot, z.front), FLOOR.radius, index)
    }
    for (const depth of [z.back, z.front]) addRod(brass, new Vector3(first, foot, depth), new Vector3(last, foot, depth), FLOOR.radius)
    for (const x of posts) addRod(brass, new Vector3(x, foot, z.back), new Vector3(x, foot, z.front), FLOOR.radius)
    // One wire goes up at the left, over the back, and down at the right.
    const arch = top + HEIGHT.back - half
    addWire(brass, [[first, foot, z.back], [first, arch, z.back], [last, arch, z.back], [last, foot, z.back]], ROD.radius, ROD.bend)
    addWire(brass, [[middle, foot, z.back], [middle, arch, z.back]], ROD.radius)
    // Each side is a wire that comes up at the front and bends to the back.
    const side = top + HEIGHT.post - half
    for (const x of posts) addWire(brass, [[x, foot, z.front], [x, side, z.front], [x, side, z.back]], ROD.radius, ROD.bend)
    const rail = top + HEIGHT.front - half
    for (const depth of [z.back, z.front]) addWire(brass, [[first, rail, depth], [last, rail, depth]], ROD.radius)
    addSolder(small, [...posts.flatMap((x): [number, number, number][] => [[x, rail, z.back], [x, rail, z.front], [x, side, z.back]]), [middle, arch, z.back]], ROD.solder)
    const casters: Box3[] = []
    if (hasChute) casters.push(addChute(brass, small, top, letters))
    const wires = brass.build()
    for (const box of boxesOf(wires)) {
      const size = box.getSize(new Vector3())
      if (Math.max(size.x, size.y, size.z) > SMALL_MM) casters.push(box.expandByScalar(-ROUND * Math.min(size.x, size.y, size.z)))
    }
    const mesh = withPlainShadow(joinGeometries([wires, small.build()]), casters.map(shadowBox), materials.brass)
    mesh.receiveShadow = true
    this.group.add(mesh)
    this.hotspot = {
      order: 1,
      box: new Box3(new Vector3(left - 3, top - 1, BACK_Z), new Vector3(book.x + COVER_WIDTH + 3, book.y + BOOK.height + 3, front + 2)),
    }
  }

  dispose() {
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** @returns the box in the sheet, for its shadow. The box doesn't reach into the ribs, or it would throw a shadow on the flat sheet. */
function addChute(brass: SolidBuilder, small: SolidBuilder, top: number, { left, right, front }: { left: number; right: number; front: number }): Box3 {
  const { sheet, lip, bands, ear, foot: plate } = CHUTE
  const foot = top + HEIGHT.post - WIRE / 2
  const height = top + CHUTE.top - foot
  for (const x of [left - WIRE, right]) {
    brass.block({ x: x + 0.3, y: foot, z: BACK_Z, width: WIRE - 0.6, height, depth: front - BACK_Z - 1, bevel: 0.4, grain: 'y', seed: 8 })
    // The front edge of the sheet is rolled in, so a letter can't cut itself.
    addWire(brass, [[x + WIRE / 2, foot, front - 1], [x + WIRE / 2, top + CHUTE.top, front - 1]], 1.25)
  }
  const behind = BACK_Z - sheet
  const back = pressedSheet(left - WIRE, top + lip.bottom + lip.height / 2, SHEET_WIDTH, CHUTE.top - lip.bottom - lip.height / 2, JOINTS.map((joint) => top + joint))
  small.add(back, new Matrix4(), (x, y) => sheen(y - top) * (1 - 0.3 * Math.exp(-Math.min(x - left + WIRE, right + WIRE - x) / 2.5)), 9)
  back.dispose()
  for (const joint of JOINTS) {
    for (const share of [0.08, 0.37, 0.63, 0.92]) {
      const rivet = new Matrix4().makeScale(1, 1, RIVET.height / RIVET.radius).setPosition(left - WIRE + share * SHEET_WIDTH, top + joint + RIVET.up, BACK_Z)
      small.add(new SphereGeometry(RIVET.radius, 12, 3, 0, 2 * Math.PI, 0, Math.PI / 2).rotateX(Math.PI / 2), rivet, 1.04)
    }
  }
  // The lower edge of the sheet is rolled around a rod, whose ends go through the two sides.
  const [roll, end] = [top + lip.bottom + lip.height / 2, WIRE / 2]
  addWire(brass, [[left - end, roll, BACK_Z + lip.height / 2], [right + end, roll, BACK_Z + lip.height / 2]], lip.height / 2)
  const wide = right - left + 2 * (WIRE + ear)
  for (const y of bands) {
    brass.plate({ x: left - WIRE - ear, y: top + y, z: behind - 1.6, width: wide, height: 8, depth: 1.6, bevel: 0.5, round: 3.9, corners: 6 })
    for (const x of [left - WIRE - ear / 2, right + WIRE + ear / 2]) {
      addScrew(small, x, top + y + 4, behind, 2.1, x)
      // A turned rod carries the band. Its foot is a round plate with two screws in the wall.
      const long = behind - 1.6 - WALL_Z
      // They are two pieces: with the plate, the thin rod would get the facets of a wide one.
      const place = facing(x, top + y + 4, WALL_Z)
      small.add(turned([[plate.radius, 0], [plate.radius, plate.thickness], [0, plate.thickness]]), place)
      brass.add(turned([[3.6, plate.thickness], [3.6, 6], [2.4, 6.6], [2.4, long - 5], [3.2, long - 4.4], [3.2, long]], ROD_FACETS), place)
      for (const side of [-1, 1]) addScrew(small, x, top + y + 4 + side * plate.screw, WALL_Z + plate.thickness, 1.9, x + side)
    }
  }
  return new Box3(new Vector3(left - WIRE, roll, behind + 0.2), new Vector3(right + WIRE, top + CHUTE.top, BACK_Z - 0.3))
}

/** The ribs of the sheet, in parts of its width. */
const RIBS = [0.24, 0.5, 0.76]
const SHEET_ROWS = 4
/**
 * The brush lines go across the sheet. One tile of the brass is as wide as the sheet and about as high as a section, so no stain comes back in it. The
 * values are the sizes of a tile in millimeters, in the texture coordinates before `SolidBuilder.add`.
 */
const BRUSHED = { along: 204, up: 195 }
/** The chute has three sections of sheet. Each upper one ends over the one below it, with a row of low rivets. */
const JOINTS = [230, 376]
const RIVET = { radius: 1.5, height: 0.55, up: 3.2 }

/** A soft line of values without a step and without a period that somebody sees. */
function drift(at: number, salt: number): number {
  const step = Math.floor(at)
  const share = at - step
  const soft = share * share * (3 - 2 * share)
  return hash(step, salt, 23) * (1 - soft) + hash(step + 1, salt, 23) * soft
}

/** The room in the flat sheet: a little lighter and darker over its height, without a band. */
function sheen(y: number): number {
  // The cut edge of an upper section has a light line, and it throws a thin shadow on the section below it.
  const joint = JOINTS.find((each) => Math.abs(y - each) < 2)
  const edge = joint === undefined ? 1 : y >= joint ? 1.14 : 0.5
  return edge * (0.95 + 0.1 * drift(y / 170, 7))
}

/** The back of the chute: a flat brass sheet with three thin pressed ribs, which make it stiff. A letter slides on them. */
function pressedSheet(x: number, y: number, width: number, height: number, joints: readonly number[]) {
  const { sheet, rib } = CHUTE
  const ribs = RIBS.map((share) => share * width)
  const steps = [-1, -0.6, -0.25, 0, 0.25, 0.6, 1]
  const places = [0, 2, ...ribs.flatMap((middle) => steps.map((step) => middle + step * rib.width)), width - 2, width]
  const front = (across: number) => {
    const near = ribs.find((middle) => Math.abs(across - middle) < rib.width)
    return BACK_Z + (near === undefined ? 0 : rib.height * (0.5 + 0.5 * Math.cos(((across - near) / rib.width) * Math.PI)))
  }
  const columns = places.length
  const face = (depth: number, out: number, heights: readonly number[], across: readonly number[] = places): Patch => ({
    columns: across.length, rows: heights.length, out: [0, 0, out],
    at: (column, row, spot) => {
      const from = across[column] ?? 0
      Object.assign(spot, { x: x + from, y: heights[row], z: front(from) - depth })
    },
  })
  /** The heights of one section. Its ends have two rows close together, for the light line and for the shadow. */
  const ends = [y, ...joints, y + height]
  const sections = ends.slice(1).map((end, index) => {
    const from = ends[index] ?? y
    const [low, high] = [index === 0 ? from : from + 0.6, index === joints.length ? end : end - 1.3]
    const between = Array.from({ length: SHEET_ROWS }, (_, row) => low + 2 + ((high - low - 4) * row) / (SHEET_ROWS - 1))
    return [from, ...(index === 0 ? [] : [low]), ...between, ...(index === joints.length ? [] : [high]), end - 0.01]
  })
  const end = (up: number, out: number): Patch => ({
    columns, rows: 2, out: [0, out, 0],
    at: (column, row, spot) => {
      const across = places[column] ?? 0
      Object.assign(spot, { x: x + across, y: up, z: front(across) - row * sheet })
    },
  })
  // On a rib, the brush lines go along it. Across it, they would break its line of light into dots.
  const edges = [0, ...ribs.flatMap((middle) => [middle - rib.width, middle + rib.width]), width]
  const strips = edges.slice(1).map((to, index) => ({ isRib: index % 2 === 1, across: places.filter((at) => at >= (edges[index] ?? 0) - 1e-6 && at <= to + 1e-6) }))
  const pieces = sections.flatMap((heights, section) => strips.map((strip) => ({ ...strip, heights, section })))
  // The back of the sheet looks to the wall, so it has no face.
  const { geometry } = new LiveForm([...pieces.map(({ heights, across }) => face(0, 1, heights, across)), end(y, -1), end(y + height, 1)])
  const [uv, position] = [geometry.getAttribute('uv'), geometry.getAttribute('position')]
  let first = 0
  for (const { heights, across, section, isRib } of pieces) {
    const count = heights.length * across.length
    for (let at = first; at < first + count; at++) {
      const [right, up] = [position.getX(at) - x, position.getY(at) - y]
      uv.setXY(at, (isRib ? up : right) / BRUSHED.along + hash(section, 5, 23), (isRib ? right : up) / BRUSHED.up + hash(section, 9, 23))
    }
    first += count
  }
  return geometry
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
