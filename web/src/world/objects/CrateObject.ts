import type { BookView, CrateBookView } from 'art-library-client'
import { Box3, BufferAttribute, CatmullRomCurve3, CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { createPose, type Pose } from '../books/pose.ts'
import type { Room } from '../room.ts'
import { Spring, type Motor } from '../springs.ts'
import type { KeptBook } from '../books/BookField.ts'
import type { Place } from '../books/Actor.ts'
import { formats, t } from '../../texts/texts.ts'
import { writingOf, type CrateControls } from '../useCrate.ts'
import { SOLID } from '../solids.ts'
import { addScrew, at } from './furniture.ts'
import { CRATE, isWide, LEAN, type PlacedInCrate } from './crateLayout.ts'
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

/** The upper side of the bottom, from the floor of the room. */
export const CRATE_BOTTOM_MM = 0.8 + 2 + BOARD

const REFUSAL_MILLIS = 2600
/** More thin books don't fit. */
const MOST_BOOKS = 26
const willFall = (count: number) => t('crate.tag.will-fall', { count: Math.min(count, MOST_BOOKS) })
/** A text of the tag with so many letters fits on one line. */
const SHORT = 12
/** All texts of the tag, with the size of the letters. */
const tagTexts = () => [
  ...[t('crate.tag'), t('crate.tag.full')].map((text) => ({ text, share: 1 })),
  ...[t('crate.tag.no-space'), ...Array.from({ length: MOST_BOOKS }, (_, index) => willFall(index + 1))].map((text) => ({ text, share: 0.86 })),
]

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
  private words = t('crate.tag')
  private shownWords = this.words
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
    this.sheet = new TextSheet(tagTexts().map(({ text, share }) => ({ ...TAG, text, size: tokens['size.tag-text'] * share, font: 'font.typewriter', lines: text.length > SHORT ? 2 : 1 })), density * 1.1)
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
    return this.sheet?.rectOf(Math.max(0, tagTexts().findIndex((each) => each.text === text))) ?? ([0, 0, 1, 1] as const)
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
    const words = this.isRefused ? t('crate.tag.no-space') : falling > 0 ? willFall(falling) : t(isFull && count > 0 ? 'crate.tag.full' : 'crate.tag')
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
    const { books, gap, raisedId, isFull } = controls
    const key = JSON.stringify([books.map(({ book }) => book.itemId), gap, raisedId, isFull])
    if (key === this.shownState) return
    this.shownState = key
    const falling = gap?.itemIds.length ?? 0
    if (falling > 0 && this.status.falling === 0) playSound('gap')
    this.status = { count: books.length, isFull, falling }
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

  /** The places of the books. @param placeOf the last place of a book in the room */
  planFor(books: readonly PlacedInCrate[], placeOf: (itemId: string) => Place | undefined): KeptBook[] {
    const left = BOARD - tokens['size.crate-width'] / 2
    return books.map(({ book, offsetMm }) => ({ place: { ...(placeOf(book.itemId) ?? { placed: { leanDegrees: 0 }, row: '', area: 'bookcase', board: 0, x: 0 }), book }, pose: this.poseAt(book, left + offsetMm) }))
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

  /** The height where a book passes the upper edge of the crate. */
  get rim(): number {
    return this.room.floor + tokens['size.crate-height'] + 3
  }

  /** Where the hand holds a book over the crate: the left end of its foot. */
  above(book: BookView): { x: number; y: number } {
    return { x: this.room.crate.x - book.thicknessMm / 2, y: this.room.floor + tokens['size.crate-height'] + 26 }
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

function labelOf(crated: CrateBookView): string {
  const { book: { title, authors }, origin } = crated
  const writing = writingOf(crated)
  return [
    authors.length > 0 ? t('crate.book.by.spoken', { title, authors: formats().list(authors) }) : t('crate.book.spoken', { title }),
    writing && t('crate.book.card.spoken', { writing }),
    !origin ? t('crate.book.shelf-is-gone.spoken') : origin.shelfName ? t('crate.book.from.spoken', { shelf: origin.shelfName }) : t('crate.book.from-cart.spoken'),
  ].filter(Boolean).join(' ')
}

/** The books come first, from the left to the right, and then the ring. */
function describeCrate(body: CrateObject | null, { engine, crate }: RoomState): RoomItem[] {
  const { books, gap, isFull } = crate
  const pull = () => {
    if (books.length === 0) body?.touch(1)
    crate.pull()
    body?.restRing()
  }
  const items: ButtonItem[] = books.toReversed().map((crated) => ({ crated, book: crated.book })).map(({ crated, book }) => ({
    role: 'button',
    name: `crate-book ${book.itemId}`,
    bookId: book.itemId,
    label: labelOf(crated),
    isExpanded: crate.raisedId === book.itemId,
    hotspot: () => {
      const pose = engine?.field.crated(book.itemId)?.pose
      return body && pose ? body.spotOf(book, pose) : null
    },
    use: () => { crate.raise(book.itemId) },
    lift: () => { crate.lift(book.itemId) },
  }))
  items.push({
    role: 'button',
    name: 'crate-ring',
    label: gap?.isAll ? t('crate.ring.again.spoken', { count: gap.itemIds.length }) : t('crate.ring.spoken'),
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
  const count = books.length
  return [{ role: 'group', name: 'crate', label: isFull && count > 0 ? t('crate.full.spoken', { count }) : t('crate.spoken', { count }), items }]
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
  update: (body, { engine, isReady, crate }) => {
    if (isReady || crate.books.length === 0) body.follow(crate, engine)
  },
  describe: (body, state) => (state.isReady ? describeCrate(body, state) : []),
})
