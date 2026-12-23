import type { BookView } from 'art-library-client'
import { Box3, CatmullRomCurve3, Group, Mesh, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { createPose, type Pose } from '../books/pose.ts'
import type { Room } from '../room.ts'
import { Spring, type Motor } from '../springs.ts'
import { addScrew, at } from './furniture.ts'
import { createPaper } from './PaperSigns.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet } from './TextSheet.ts'

/** The crate stands between the bookcase and the cart. Its front is behind the veil of an open book, so it gets dark too. */
const BACK = -122
const DEPTH = 198
const BOARD = 5
const POST = 9
const TAG = { width: 62, height: 25 }
/** The hand finds the crate also a little above and beside it. */
const REACH = { beside: 26, above: 210 }

/** The books lean a little to the right, on the side of the crate or on each other. */
const LEAN = -0.045
const BETWEEN_BOOKS = 0.3
/** The upper side of the bottom, from the floor of the room. */
export const CRATE_BOTTOM_MM = 0.8 + 2 + BOARD
/** A book that is wider than this stands between the posts and not in front of them. */
const BETWEEN_POSTS = DEPTH - 2 * (BOARD + POST) - 2

/** The right and the lower edge of the counter and of the arm of the lever, from its axis. */
const LEVER_PARTS = [{ x: 43, y: -65 }, { x: 62, y: -45 }] as const

/** A book in the crate. */
export interface CrateBook {
  itemId: string
  thickness: number
  /** The left end of its foot. */
  x: number
  isSinking: boolean
}

/** The front of the crate with its tag, for the papers that must not cover it. */
export function crateFront({ crate, floor }: Room) {
  const half = tokens['size.crate-width'] / 2
  return { box: { left: crate.x - half, right: crate.x + half, bottom: floor, top: floor + tokens['size.crate-height'] }, z: BACK + DEPTH + 4 }
}

/** A wooden crate for the books that the user gives away. Each book stands in it for its 8 seconds. */
export class CrateObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  /** The part of the room where the crate takes a book from the hand. */
  readonly reach: Box3
  private readonly tag = new Group()
  private readonly rock = new Spring(0, 0.0006, tokens['motion.swing'])
  private readonly swing = new Spring(0, 0.003, tokens['motion.swing'])
  private readonly material: MeshStandardMaterial
  private readonly motor: Motor
  private readonly room: Room
  private sheet: TextSheet | null = null
  private paper: Mesh | null = null
  private isReady = false
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.room = room
    this.material = materials.crateTag
    const width = tokens['size.crate-width']
    const height = tokens['size.crate-height']
    this.group.position.set(room.crate.x, room.floor + 0.8, BACK)
    const wood = new SolidBuilder()
    const nails = new SolidBuilder()
    const rows = 3
    const gap = 5
    const slat = (height - gap * rows) / rows
    const jitter = (index: number) => ((index * 37) % 7) / 7 - 0.5
    for (let row = 0; row < rows; row++) {
      const y = 3 + row * (slat + gap)
      for (const [side, z] of [[0, DEPTH - BOARD], [1, 0]] as const) {
        const seed = 600 + row * 7 + side
        wood.block({ x: -width / 2 + jitter(seed), y: y + jitter(seed + 1), z, width, height: slat, depth: BOARD, bevel: 1.1, grain: 'x', seed })
        if (side === 1) continue
        for (const end of [-1, 1]) for (const part of [0.28, 0.72]) addScrew(nails, end * (width / 2 - POST / 2 - 2), y + slat * part, DEPTH, 1.1, row + part)
      }
      for (const side of [-1, 1]) {
        const seed = 640 + row * 5 + side
        wood.block({ x: side * (width / 2 - BOARD / 2) - BOARD / 2, y: y + jitter(seed), z: BOARD, width: BOARD, height: slat, depth: DEPTH - 2 * BOARD, bevel: 1.1, grain: 'z', seed })
      }
    }
    // The posts are inside of the corners.
    for (const x of [-1, 1]) {
      for (const z of [BOARD, DEPTH - BOARD - POST]) {
        wood.block({ x: x * (width / 2 - BOARD - POST / 2) - POST / 2, y: 0, z, width: POST, height: height - 4, depth: POST, bevel: 1, grain: 'y', seed: 670 + x + z, tint: 0.92 })
      }
    }
    for (let part = 0; part < 3; part++) {
      const breadth = (width - 2 * BOARD) / 3
      wood.block({ x: -width / 2 + BOARD + part * breadth, y: 2, z: BOARD, width: breadth - 1.5, height: BOARD, depth: DEPTH - 2 * BOARD, bevel: 0.8, grain: 'z', seed: 690 + part, tint: 0.8 })
    }
    // The nail that holds the tag.
    nails.add(new SphereGeometry(1.9, 18, 10), at(0, height - 14 + 4.6, DEPTH + 2.6))
    const twine = new SolidBuilder()
    // A loop of twine goes from the nail through the eyelet of the tag.
    const loop = [[0, 5.2], [1.5, 4], [1.9, 1], [1.3, -3], [0.4, -8], [-0.6, -8], [-1.4, -3], [-1.8, 1], [-1.3, 4]].map(([x = 0, y = 0]) => new Vector3(x, y, 0.9))
    twine.add(new TubeGeometry(new CatmullRomCurve3(loop, true), 40, 0.72, 7, true), at(0, 0, 0))
    twine.add(new SphereGeometry(1.5, 14, 10), at(0.2, -4.6, 1.3))
    twine.add(new TorusGeometry(1.9, 0.6, 8, 24), at(0, -8.2, 0.5), 0.7)
    this.tag.add(new Mesh(twine.build(), materials.twine))
    this.tag.position.set(0, height - 14, DEPTH + 2.2)
    this.group.add(new Mesh(wood.build(), materials.crate), new Mesh(nails.build(), materials.darkBrass), this.tag)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    const low = new Vector3(room.crate.x - width / 2, room.floor, BACK)
    const high = new Vector3(room.crate.x + width / 2, room.floor + height, BACK + DEPTH)
    this.hotspot = {
      order: 5,
      box: new Box3(low, high),
      onHover: (isHovered) => {
        if (isHovered) this.touch(0.4)
      },
    }
    this.reach = new Box3(low.clone().sub(new Vector3(REACH.beside, 40, 0)), high.clone().add(new Vector3(REACH.beside, REACH.above, 0)))
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.sheet?.texture.dispose()
    if (this.paper) {
      this.tag.remove(this.paper)
      this.paper.geometry.dispose()
    }
    this.sheet = new TextSheet([{ ...TAG, text: 'Give away', size: tokens['size.tag-text'], font: 'font.typewriter', lines: 1 }], density * 1.1)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    this.paper = new Mesh(createPaper(TAG.width, TAG.height, this.sheet.rectOf(0)).translate(0, -5, 0), this.material)
    this.paper.castShadow = true
    this.paper.receiveShadow = true
    this.tag.add(this.paper)
  }

  /**
   * Finds the place for one more book. The books stand side by side from the right to the left, like in a box of records,
   * and a high book looks out of the crate. Without space for all, the oldest ones must go.
   *
   * @param inside the books that are there, from the oldest to the newest one
   */
  placeFor(book: BookView, inside: readonly CrateBook[]): { pose: Pose; leaving: string[] } {
    const { thicknessMm: thickness, widthMm } = book
    const isWide = widthMm > BETWEEN_POSTS
    const half = tokens['size.crate-width'] / 2 - BOARD
    const rim = tokens['size.crate-height'] - CRATE_BOTTOM_MM
    const right = this.room.crate.x + half - (isWide ? POST + 1 : 0) - rim * Math.tan(-LEAN) - BETWEEN_BOOKS
    const foot = this.room.floor + CRATE_BOTTOM_MM
    // A high book passes beside the lever on its way over the edge of the crate, and its head leans away from it.
    const top = this.rim + book.heightMm + 4
    const left = Math.max(
      this.room.crate.x - half + (isWide ? POST + 1 : 1),
      ...LEVER_PARTS.filter(({ y }) => top > this.room.lever.y + y).map(({ x, y }) => this.room.lever.x + x - (this.room.lever.y + y - foot) * Math.tan(-LEAN)),
    )
    const leaving: string[] = []
    let staying = inside.filter(({ isSinking }) => !isSinking)
    const findPlace = (others: readonly CrateBook[]) => {
      let end = right
      for (const other of [...others].sort((a, b) => b.x - a.x)) {
        if (end - other.x - other.thickness >= thickness + 2 * BETWEEN_BOOKS) break
        end = Math.min(end, other.x - BETWEEN_BOOKS)
      }
      return end - thickness >= left ? end - thickness : null
    }
    let x = findPlace(inside)
    // A book that goes down already makes room soon.
    if (x === null) x = findPlace(staying)
    while (x === null && staying.length > 0) {
      leaving.push(staying[0]?.itemId ?? '')
      staying = staying.slice(1)
      x = findPlace(staying)
    }
    const pose = Object.assign(createPose(), {
      x: (x ?? right - thickness) + thickness * (1 - Math.cos(LEAN)),
      y: this.room.floor + CRATE_BOTTOM_MM + 0.2 - thickness * Math.sin(LEAN),
      z: BACK + DEPTH - BOARD - (isWide ? 1 : POST + 1),
      lean: LEAN,
    })
    return { pose, leaving }
  }

  /** The height where a book passes the upper edge of the crate. */
  get rim(): number {
    return this.room.floor + tokens['size.crate-height'] + 3
  }

  /** Where the hand holds a book over the crate: the left end of its foot. */
  above(book: BookView): { x: number; y: number } {
    return { x: this.room.crate.x - book.thicknessMm / 2, y: this.room.floor + tokens['size.crate-height'] + 26 }
  }

  /** The crate together with the book that looks out of it. */
  spotWith(book: BookView): Hotspot {
    const box = this.hotspot.box.clone()
    box.max.y = Math.max(box.max.y, this.room.floor + CRATE_BOTTOM_MM + book.heightMm)
    return { ...this.hotspot, box }
  }

  /** A book in the hand is over the crate. */
  setReady(isReady: boolean) {
    if (this.isReady === isReady) return
    this.isReady = isReady
    if (isReady) this.touch(1)
  }

  /** @param weight of the book that lands, from 0 to 1 */
  land(weight: number) {
    playSound('crate', { weight })
    this.rock.push(0.22 + weight * 0.3)
    this.touch(1.4)
  }

  touch(strength: number) {
    this.swing.push(strength * 2.4)
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isRocking = this.rock.step(seconds)
    const isSwinging = this.swing.step(seconds)
    this.group.rotation.z = this.rock.value * 0.05
    this.tag.rotation.z = this.swing.value * 0.3
    this.onMove()
    return isRocking || isSwinging
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const crate = defineObject({
  create: (parts) => new CrateObject(parts),
  update: (body, { engine, undo, given, isReady }) => {
    // The time to take the book back is over, or the user removed something else.
    if (undo.slip?.removed !== 'BOOK') engine?.field.sinkGiven()
    else if (isReady && given?.place && !engine?.field.given) engine?.field.standInCrate(given.place, body.placeFor(given.place.book, []).pose, body.rim)
  },
  describe: (body, { undo, undoModel, given, announce, isReady }) => {
    if (!isReady) return []
    const hasBook = undo.slip?.removed === 'BOOK'
    const takeBack = () => {
      if (hasBook) {
        announce('It is back.')
        undoModel.undo()
        return
      }
      body?.touch(1)
      announce('The crate is empty. Lift a book with Space, and press Delete to give it away.')
    }
    return [
      {
        role: 'button',
        name: 'crate',
        label: hasBook ? `Take ${given?.title ?? 'the book'} back out of the crate` : 'Crate for books to give away',
        hotspot: () => {
          if (!body) return null
          const book = given?.place?.book
          return book ? body.spotWith(book) : body.hotspot
        },
        use: takeBack,
      },
    ]
  },
})
