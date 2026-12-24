import type { BookView } from 'art-library-client'
import { Box3, BufferAttribute, CatmullRomCurve3, CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { createPose, type Pose } from '../books/pose.ts'
import type { Room } from '../room.ts'
import { Spring, type Motor } from '../springs.ts'
import type { KeptBook } from '../books/BookField.ts'
import type { Place } from '../books/Actor.ts'
import { countOf, willFall, type CrateControls } from '../useCrate.ts'
import { SOLID } from '../solids.ts'
import { addScrew, at } from './furniture.ts'
import { CRATE, isCrateFull, isWide, LEAN, planCrate, type CrateSpace } from './crateLayout.ts'
import { GAP_MM, trapBoards, Trapdoor } from './trapdoor.ts'
import { createPaper } from './PaperSigns.ts'
import { defineObject, type Body, type BodyParts, type ButtonItem, type Hotspot, type RoomItem, type RoomState } from './RoomObject.ts'
import type { Engine } from '../Engine.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet } from './TextSheet.ts'

/** The crate stands between the bookcase and the cart. Its front is behind the veil of an open book, so it gets dark too. */
const { back: BACK, depth: DEPTH, board: BOARD, post: POST } = CRATE
const TAG = { width: 62, height: 25, x: -34 }
/** The tag comes this far to the reader before it turns, so its edges don't touch the boards. */
const TAG_OUT_MM = 14
/** The ring hangs beside the tag, because the way of a pull has no space below it. */
const RING = { x: 50, y: 50, radius: 15, wire: 2.4, cord: 15 }
/** The lower end of the wire in the eyelet of the ring. */
const WIRE_FOOT = 2
/** The ring stays here after the first pull, and here after the second one. */
const PULLED = { first: 20, last: 29 } as const
/** A hand must pull the ring this far. A shorter pull lets it go back. */
const ENOUGH = 0.7
/** The hand finds the crate also a little above and beside it. */
const REACH = { beside: 26, above: 210 }
/** A pressed book stands this much higher. */
const RAISED_MM = 60

const BETWEEN_BOOKS = 0.3
/** The upper side of the bottom, from the floor of the room. */
export const CRATE_BOTTOM_MM = 0.8 + 2 + BOARD

/** The right and the lower edge of the counter and of the arm of the lever, from its axis. */
const LEVER_PARTS = [{ x: 43, y: -65 }, { x: 62, y: -45 }] as const

const REFUSAL_MILLIS = 2600
const WORDS = { empty: 'Give away', full: 'Full', refusal: 'No space for this book' }
/** More thin books don't fit. */
const MOST_BOOKS = 26
const TAG_TEXTS = [WORDS.empty, WORDS.full, WORDS.refusal, ...Array.from({ length: MOST_BOOKS }, (_, index) => `${countOf(index + 1)} will fall`)]

/** The free space in the crate, for `planCrate`. */
export function crateSpace(room: Room): CrateSpace {
  const foot = room.floor + CRATE_BOTTOM_MM
  const entry = room.floor + tokens['size.crate-height'] + 7
  return {
    width: tokens['size.crate-width'] - 2 * BOARD,
    rim: tokens['size.crate-height'] - CRATE_BOTTOM_MM,
    // A high book passes beside the lever on its way over the edge of the crate, and its head leans away from it.
    obstacles: LEVER_PARTS.map(({ x, y }) => ({ over: room.lever.y + y - entry, left: room.lever.x + x - (room.lever.y + y - foot) * Math.tan(-LEAN) - room.crate.x })),
  }
}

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

/** A wooden crate for the books that the user gives away. Its bottom is a trapdoor with a brass ring. */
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
  /** The two sides of the tag. Only one of them has the words of now. */
  private readonly papers: Mesh[] = []
  private readonly card = new Group()
  /** Half turns of the tag. */
  private readonly turn = new Spring(0, 0.003, tokens['motion.settle'])
  private words = WORDS.empty
  private shownWords = WORDS.empty
  readonly trap: Trapdoor
  private readonly boards: Mesh[]
  private readonly closed: Mesh
  /** The way of the ring down, in millimeters. */
  private readonly ring = new Spring(0, 0.05, tokens['motion.settle'])
  private readonly ringSwing = new Spring(0, 0.003, tokens['motion.swing'])
  private readonly ringGroup = new Group()
  private readonly ringMesh: Mesh
  /** The points at the upper end of its wire. */
  private readonly wireEnd: readonly number[]
  private wireLength = 0
  readonly space: CrateSpace
  private shownState = ''
  private refusalTimer: ReturnType<typeof setTimeout> | undefined
  private status = { count: 0, isFull: false, falling: 0 }
  private isRefused = false
  /** The boards hung down, and they aren't back yet. */
  private wasOpen = false
  private ringGoal = 0
  private isReady = false
  /** No book passes in front of the tag. */
  canTurn: () => boolean = () => true
  /** The books in the gap are at rest. */
  isGapAtRest: () => boolean = () => true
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
    this.space = crateSpace(room)
    const boards = trapBoards(room)
    this.trap = new Trapdoor(boards)
    const whole = new SolidBuilder()
    this.boards = boards.map(({ left, right, back, front }, index) => {
      const shape = { width: right - left, height: BOARD, depth: front - back, bevel: 0.8, grain: 'z' as const, seed: 690 + index, tint: 0.8 }
      const [x, y, z] = [left - room.crate.x, 2 + BOARD, back - BACK]
      whole.block({ ...shape, x, y: y - BOARD, z })
      const board = new Mesh(new SolidBuilder().block({ ...shape, x: 0, y: -BOARD, z: 0 }).build(), materials.crate)
      board.position.set(x, y, z)
      board.visible = false
      return board
    })
    this.closed = new Mesh(whole.build(), materials.crate)
    // The nail that holds the tag.
    nails.add(new SphereGeometry(1.9, 18, 10), at(TAG.x, height - 14 + 4.6, DEPTH + 2.6))
    // The cord of the ring comes out of a brass eyelet.
    nails.add(new TorusGeometry(2.6, 1, 10, 22), at(RING.x, RING.y + RING.radius + RING.cord, DEPTH + 1.4))
    const ring = new SolidBuilder()
    ring.add(new TorusGeometry(RING.radius, RING.wire, 14, 44), at(0, -RING.radius, 0))
    ring.add(new TorusGeometry(2.4, 0.9, 8, 18), at(0, 1.8, 0))
    // The wire gets longer with the way of the ring. It is a part of the ring, so both are one draw call.
    ring.add(new CylinderGeometry(0.7, 0.7, RING.cord, 8), at(0, WIRE_FOOT + RING.cord / 2, 0))
    this.ringMesh = new Mesh(ring.build(), materials.brass)
    this.ringMesh.userData[SOLID] = true
    const points = this.ringMesh.geometry.getAttribute('position')
    this.wireEnd = Array.from({ length: points.count }, (_, index) => index).filter((index) => points.getY(index) > WIRE_FOOT + RING.cord - 0.1)
    this.ringGroup.add(this.ringMesh)
    const twine = new SolidBuilder()
    // A loop of twine goes from the nail through the eyelet of the tag.
    const loop = [[0, 5.2], [1.5, 4], [1.9, 1], [1.3, -3], [0.4, -8], [-0.6, -8], [-1.4, -3], [-1.8, 1], [-1.3, 4]].map(([x = 0, y = 0]) => new Vector3(x, y, 0.9))
    twine.add(new TubeGeometry(new CatmullRomCurve3(loop, true), 40, 0.72, 7, true), at(0, 0, 0))
    twine.add(new SphereGeometry(1.5, 14, 10), at(0.2, -4.6, 1.3))
    twine.add(new TorusGeometry(1.9, 0.6, 8, 24), at(0, -8.2, 0.5), 0.7)
    this.tag.add(new Mesh(twine.build(), materials.twine))
    this.card.position.y = -5 - TAG.height / 2
    this.tag.add(this.card)
    this.tag.position.set(TAG.x, height - 14, DEPTH + 2.2)
    this.group.add(this.closed, ...this.boards, this.ringGroup, new Mesh(wood.build(), materials.crate), new Mesh(nails.build(), materials.darkBrass), this.tag)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    // Nobody sees the bottom, and the ring is thin, so they throw no shadow.
    this.ringMesh.castShadow = false
    for (const board of [this.closed, ...this.boards]) {
      board.castShadow = false
      board.userData[SOLID] = true
    }
    this.placeRing()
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

  /** The ring with some space around it for a finger. */
  readonly ringSpot = (): Hotspot => {
    const [x, y, z] = [this.room.crate.x + RING.x, this.room.floor + RING.y - this.ring.value - RING.radius, BACK + DEPTH]
    return { order: 7, box: new Box3(new Vector3(x - 27, y - 26, z), new Vector3(x + 27, y + 32, z + 6)), onHover: (isHovered) => { if (isHovered) this.swingRing(0.5) } }
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.sheet?.texture.dispose()
    for (const paper of this.papers.splice(0)) {
      this.card.remove(paper)
      paper.geometry.dispose()
    }
    this.sheet = new TextSheet(TAG_TEXTS.map((text) => ({ ...TAG, text, size: tokens['size.tag-text'] * (text === WORDS.empty || text === WORDS.full ? 1 : 0.86), font: 'font.typewriter', lines: text === WORDS.empty || text === WORDS.full ? 1 : 2 })), density * 1.1)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    for (const side of [0, 1]) {
      const geometry = createPaper(TAG.width, TAG.height, this.rectOf(this.shownWords)).translate(0, TAG.height / 2, side === 0 ? 0.05 : -0.05)
      const paper = new Mesh(side === 0 ? geometry : geometry.rotateX(Math.PI).translate(0, 0, -0.1), this.material)
      paper.castShadow = side === 0
      paper.receiveShadow = true
      this.papers.push(paper)
      this.card.add(paper)
    }
    this.showSide()
  }

  private rectOf(text: string) {
    return this.sheet?.rectOf(Math.max(0, TAG_TEXTS.indexOf(text))) ?? ([0, 0, 1, 1] as const)
  }

  private get side(): 0 | 1 {
    return Math.round(this.turn.target / Math.PI) % 2 === 0 ? 0 : 1
  }

  /** At rest, only the side with the words is there. */
  private showSide() {
    this.papers.forEach((paper, side) => { paper.visible = !this.turn.isAtRest || side === this.side })
  }

  /** What the crate says on its tag. */
  private say() {
    const { count, isFull, falling } = this.status
    const words = this.isRefused ? WORDS.refusal : falling > 0 ? `${countOf(Math.min(falling, MOST_BOOKS))} will fall` : isFull && count > 0 ? WORDS.full : WORDS.empty
    if (this.words === words) return
    this.words = words
    this.motor.start(this.step)
  }

  /** For the tests: the words that the reader sees. */
  get tagWords(): string {
    return this.shownWords
  }

  /** The tag turns to the other side with new words, when nothing passes in front of it. */
  private turnTag() {
    if (this.words === this.shownWords || !this.turn.isAtRest) return
    if (!this.canTurn()) return
    this.shownWords = this.words
    const hidden = this.papers[1 - this.side]
    const rects = hidden?.geometry.getAttribute('pictureRect')
    if (rects instanceof BufferAttribute) {
      for (let index = 0; index < rects.count; index++) rects.setXYZW(index, ...(this.rectOf(this.words) as [number, number, number, number]))
      rects.needsUpdate = true
    }
    this.turn.aim(this.turn.target + Math.PI)
    playSound('paper')
  }

  /** A book in the hand is over the crate and doesn't fit. The tag says it. */
  refuse(isRefused: boolean) {
    this.isRefused = isRefused
    this.say()
  }

  /** The hand let a book go that doesn't fit. The tag says it a little longer. */
  shake() {
    playSound('refusal')
    this.rock.push(0.5)
    this.touch(1.2)
    this.refuse(true)
    clearTimeout(this.refusalTimer)
    this.refusalTimer = setTimeout(() => { this.refuse(false) }, REFUSAL_MILLIS)
  }

  /** Shows the state of the crate. The same state again changes nothing. */
  follow(controls: CrateControls, engine: Engine | null) {
    const { books, gap, raisedId } = controls
    const key = JSON.stringify([books.map(({ book }) => book.itemId), gap, raisedId])
    if (key === this.shownState) return
    this.shownState = key
    const falling = gap?.itemIds.length ?? 0
    if (falling > 0 && this.status.falling === 0) playSound('gap')
    this.status = { count: books.length, isFull: isCrateFull(books.map(({ book }) => book), this.space), falling }
    this.ringGoal = !gap?.isAll ? 0 : gap.isFinal ? PULLED.last : PULLED.first
    this.say()
    this.restRing()
    engine?.field.liftCrated(liftsOf(controls), gap?.isAll === true)
  }

  /** The ring goes where the state of the crate has it. */
  restRing() {
    this.aimRing(this.ringGoal)
  }

  /** The place where the tag turns. */
  get tagRegion() {
    const [x, y] = [this.room.crate.x + TAG.x, this.room.floor + tokens['size.crate-height']]
    return { left: x - TAG.width / 2, right: x + TAG.width / 2, bottom: y - 40, top: y }
  }

  /** The part of a book that looks out of the crate. */
  spotOf(book: BookView, pose: Pose): Hotspot {
    const head = pose.x - book.heightMm * Math.sin(pose.lean)
    return { order: 6, box: new Box3(new Vector3(pose.x, this.room.floor + tokens['size.crate-height'], pose.z - 4), new Vector3(head + book.thicknessMm, pose.y + book.heightMm, pose.z)) }
  }

  /** The hand pulls the ring. @param down from the start of the pull @returns the part of the first pull */
  dragRing(from: number, down: number): number {
    const value = Math.max(0, Math.min(PULLED.last, from + down))
    this.ring.jump(value)
    this.motor.start(this.step)
    return Math.min(1, value / PULLED.first)
  }

  get ringDown(): number {
    return this.ring.value
  }

  /** The hand pulled far enough for the next step. */
  isPulled(from: number): boolean {
    const goal = from >= PULLED.first * ENOUGH ? PULLED.last : PULLED.first
    return this.ring.value - from >= (goal - from) * ENOUGH
  }

  private aimRing(down: number) {
    if (this.ring.target === down && this.ring.isAtRest) return
    this.ring.aim(down)
    this.motor.start(this.step)
  }

  swingRing(strength: number) {
    this.ringSwing.push(strength * 3)
    this.motor.start(this.step)
  }

  /** The floor is open a little, and the books in it are at rest. */
  get isGapOpen(): boolean {
    return this.isGapAtRest()
  }

  private placeRing() {
    this.ringGroup.position.set(RING.x, RING.y - this.ring.value, DEPTH + RING.wire + 0.6)
    if (this.wireLength !== this.ring.value) {
      this.wireLength = this.ring.value
      const points = this.ringMesh.geometry.getAttribute('position')
      for (const index of this.wireEnd) points.setY(index, WIRE_FOOT + RING.cord + this.ring.value)
      points.needsUpdate = true
    }
    this.ringGroup.rotation.z = this.ringSwing.value * 0.25
  }

  /** The boards follow the books, see `BookField.trap`. */
  showTrap() {
    const { isShut, boards } = this.trap
    if (boards.some(({ angle }) => angle > 0)) this.wasOpen = true
    else if (isShut && this.wasOpen) {
      this.wasOpen = false
      playSound('crate', { weight: 0 })
    }
    this.closed.visible = isShut
    boards.forEach(({ depth, angle }, index) => {
      const board = this.boards[index]
      if (!board) return
      board.visible = !isShut
      board.position.y = 2 + BOARD - depth
      board.rotation.x = angle
    })
  }

  /** The places of all books that stay in the crate. @param placeOf the last place of a book in the room */
  planFor(books: readonly BookView[], placeOf: (itemId: string) => Place | undefined): KeptBook[] {
    const { places } = planCrate(books, this.space)
    return books.map((book, index) => ({ place: placeOf(book.itemId) ?? { book, placed: { leanDegrees: 0 }, row: '', area: 'bookcase', board: 0, x: 0 }, pose: this.poseAt(book, places[index] ?? 0) }))
  }

  /** The place of one more book, or of a book that comes back. @returns `null` when it doesn't fit */
  placeAfter(books: readonly BookView[], book: BookView): Pose | null {
    const index = books.findIndex(({ itemId }) => itemId === book.itemId)
    const { places, isPossible } = planCrate(index < 0 ? [...books, book] : books, this.space)
    return index < 0 && !isPossible ? null : this.poseAt(book, places.at(index) ?? 0)
  }

  /** @param x the left end of the foot, from the middle of the crate */
  private poseAt(book: BookView, x: number): Pose {
    const { thicknessMm: thickness } = book
    return Object.assign(createPose(), {
      x: this.room.crate.x + x + thickness * (1 - Math.cos(LEAN)),
      y: this.room.floor + CRATE_BOTTOM_MM + 0.2 - thickness * Math.sin(LEAN),
      z: BACK + DEPTH - BOARD - (isWide(book) ? 1 : POST + 1),
      lean: LEAN,
    })
  }

  /**
   * Finds the place for one more book. The books stand side by side from the right to the left, like in a box of records,
   * and a high book looks out of the crate. Without space for all, the oldest ones must go.
   *
   * @param inside the books that are there, from the oldest to the newest one
   */
  placeFor(book: BookView, inside: readonly CrateBook[]): { pose: Pose; leaving: string[] } {
    const { thicknessMm: thickness } = book
    const isBetweenPosts = isWide(book)
    const half = tokens['size.crate-width'] / 2 - BOARD
    const rim = tokens['size.crate-height'] - CRATE_BOTTOM_MM
    const right = this.room.crate.x + half - (isBetweenPosts ? POST + 1 : 0) - rim * Math.tan(-LEAN) - BETWEEN_BOOKS
    const foot = this.room.floor + CRATE_BOTTOM_MM
    // A high book passes beside the lever on its way over the edge of the crate, and its head leans away from it.
    const top = this.rim + book.heightMm + 4
    const left = Math.max(
      this.room.crate.x - half + (isBetweenPosts ? POST + 1 : 1),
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
    const pose = this.poseAt(book, (x ?? right - thickness) - this.room.crate.x)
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
    this.ringSwing.push(strength * 1.6)
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isRocking = this.rock.step(seconds)
    const isSwinging = this.swing.step(seconds)
    this.turnTag()
    const isTurning = this.turn.step(seconds)
    const isPulling = [this.ring.step(seconds), this.ringSwing.step(seconds)].includes(true)
    this.group.rotation.z = this.rock.value * 0.05
    this.tag.rotation.z = this.swing.value * 0.3
    this.card.rotation.x = this.turn.value
    this.tag.position.z = DEPTH + 2.2 + TAG_OUT_MM * Math.sin(Math.min(Math.PI, Math.max(0, Math.PI - Math.abs(this.turn.target - this.turn.value))))
    this.showSide()
    this.placeRing()
    this.onMove()
    return isRocking || isSwinging || isTurning || isPulling || this.words !== this.shownWords
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** The items while the crate keeps its books. The books come first, from the left to the right, and then the ring. */
function describeCrate(body: CrateObject | null, { engine }: RoomState, crate: CrateControls): RoomItem[] {
  const { books, gap } = crate
  const isFull = body !== null && isCrateFull(books.map(({ book }) => book), body.space)
  const pull = () => {
    if (books.length === 0) body?.touch(1)
    crate.pull()
    body?.restRing()
  }
  const items: ButtonItem[] = books.toReversed().map(({ book, details, origin }) => ({
    role: 'button',
    name: `crate-book ${book.itemId}`,
    bookId: book.itemId,
    label: [book.authors.length > 0 ? `${book.title} by ${book.authors.join(', ')}` : book.title, details, origin === null ? 'Its shelf is gone' : `From ${origin}`].filter(Boolean).join('. ') + '.',
    isExpanded: crate.raisedId === book.itemId,
    hotspot: () => {
      const pose = engine?.field.crated(book.itemId)?.pose
      return body && pose ? body.spotOf(book, pose) : null
    },
    use: () => { crate.open(book.itemId) },
    lift: () => { crate.lift(book.itemId) },
  }))
  items.push({
    role: 'button',
    name: 'crate-ring',
    label: gap?.isAll ? willFall(gap.itemIds.length) : 'Empty the crate',
    hotspot: () => body?.ringSpot() ?? null,
    use: pull,
    grab: ({ y }) => {
      const from = body?.ringDown ?? 0
      const lower = (share: number) => {
        if (!gap) engine?.field.liftCrated(new Map(books.map(({ book }) => [book.itemId, -GAP_MM * share])), share > 0)
      }
      const letGo = () => {
        lower(0)
        body?.restRing()
      }
      return {
        move: (point) => { if (body && !gap?.isFinal) lower(body.dragRing(from, y - point.y)) },
        end: (_, isClick) => {
          if (isClick || body?.isPulled(from)) pull()
          else letGo()
        },
        cancel: letGo,
      }
    },
  })
  const state = books.length === 0 ? 'empty' : `${isFull ? 'full, ' : ''}${countOf(books.length)}`
  return [{ role: 'group', name: 'crate', label: `Crate for books to give away, ${state}`, items }]
}

/** How far each book of the crate is above or below its usual place. */
function liftsOf({ raisedId, gap }: CrateControls): ReadonlyMap<string, number> {
  const lifts = new Map<string, number>()
  if (raisedId !== null) lifts.set(raisedId, RAISED_MM)
  for (const itemId of gap?.itemIds ?? []) lifts.set(itemId, -GAP_MM)
  return lifts
}

export const crate = defineObject({
  create: (parts) => new CrateObject(parts),
  update: (body, { engine, undo, given, isReady, crate }) => {
    if (crate) {
      if (isReady || crate.books.length === 0) body.follow(crate, engine)
      return
    }
    // The time to take the book back is over, or the user removed something else.
    if (undo.slip?.removed !== 'BOOK') engine?.field.sinkGiven()
    else if (isReady && given?.place && !engine?.field.given) engine?.field.standInCrate(given.place, body.placeFor(given.place.book, []).pose, body.rim)
  },
  describe: (body, state) => {
    const { undo, undoModel, given, announce, isReady, crate } = state
    if (!isReady) return []
    if (crate) return describeCrate(body, state, crate)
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
