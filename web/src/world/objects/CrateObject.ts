import type { BookView, CrateBookView } from 'art-library-client'
import { Box3, BufferAttribute, CatmullRomCurve3, Group, Mesh, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { createPose, type Pose } from '../books/pose.ts'
import type { Room } from '../room.ts'
import { SoftSpring, Spring, type Motor } from '../springs.ts'
import type { KeptBook } from '../books/ItemField.ts'
import type { Place } from '../books/Actor.ts'
import { formats, t } from '../../texts/texts.ts'
import { allThings } from './crateMixes.ts'
import type { CrateWords, ThingWord } from './crateWords.ts'
import { writingOf, type CrateControls } from '../useCrate.ts'
import { SOLID } from '../solidMarks.ts'
import { addScrew, at } from './parts.ts'
import { CRATE, CRATE_BOTTOM_MM, CRATE_LIFT_MM, isWide, LEAN, POST_BELOW_MM, raiseOf, type PlacedInCrate } from './crateForm.ts'
import { GAP_MM, trapBoards, Trapdoor } from './trapdoor.ts'
import { joinGeometries } from './joinGeometries.ts'
import { CARD_MM, createTagCard } from './tagCard.ts'
import { defineObject, type Body, type BodyParts, type ButtonItem, type Hotspot, type RoomItem, type RoomState } from './RoomObject.ts'
import type { Engine } from '../Engine.ts'
import { shareShadow } from './plainShadow.ts'
import { tube } from './shapes.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet } from './TextSheet.ts'

const { back: BACK, depth: DEPTH, board: BOARD, post: POST } = CRATE
/** A shadow doesn't show details that are smaller than this. */
const SHADOW_CELL = 1.5
/** The tag has space for three lines below the loop of its string, and "2 cans and" fits on one of them. It ends before the ring. */
const TAG = { width: 92, height: 55, x: -26, top: 19 }
/** The letters have 11 pixels in a window of 1150 × 650. The name of the crate is larger. */
const LETTERS = { name: 16, words: 14.4 }
/** The tag hangs from its nail: the nail above the upper edge of the tag, and the hole below that edge. All are in millimeters. */
const HANG = { nail: 9.6, hole: 3.4, radius: 1.5, string: 0.6 } as const
/** The nail is this far below the upper edge of the crate, and its middle is this far in front of the boards. */
const NAIL = { below: 9.4, out: 2.6, radius: 1.9 } as const
/** The tag turns around its string in this time. */
const TAG_TURN = { ...tokens['motion.settle'], duration: (tokens['motion.turn'] / 1000) * 1.3 }
/** The ring hangs beside the tag, because the way of a pull has no space below it. */
const RING = { x: 50, y: 50, radius: 15, wire: 2.4, cord: 30 }
/** The eye around the wire of the ring, and the cord that begins in the wire of the eye. */
const EYE = { radius: 2.95, wire: 0.55 }
const CORD = { foot: EYE.radius, radius: 0.7 }
/** The ring hangs this far in front of the crate. Its eye needs the space. */
const RING_OUT_MM = 3.5
/** The hole in the front of the crate where the cord goes in. */
const HOLE_MM = 2.6
/** The ring stays here after the first pull, and here after the second one. */
const PULLED = { first: 20, last: 29 } as const
/** A hand must pull the ring this far. A shorter pull lets it go back. */
const ENOUGH = 0.7
/** The hand finds the crate also a little above and beside it. */
const REACH = { beside: 26, above: 210 }


const REFUSAL_MILLIS = 2600
const willFall = (things: string) => t('crate.tag.will-fall', { things })
const noSpace = (word: ThingWord) => t('crate.tag.no-space', word)
/** All texts of the tag, with the size of the letters. */
const tagTexts = (words: CrateWords) => [
  ...[t('crate.tag'), t('crate.tag.full')].map((text) => ({ text, size: LETTERS.name })),
  ...[...(words.hasCases ? [false, true] : [false]).map((isCase) => noSpace(words.wordOf(isCase))), ...allThings(words).map(willFall)].map((text) => ({ text, size: LETTERS.words })),
]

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
  private readonly sizeOf: BodyParts['sizeOf']
  private sheet: TextSheet | null = null
  /** The tag is two cards, back to back. Each has its words, and only one of them looks to the reader. */
  private paper: Mesh | null = null
  private readonly card = new Group()
  /** Half turns of the tag. */
  private readonly turn = new SoftSpring(0, 0.003, TAG_TURN, tokens['motion.take'])
  private readonly crateWords: CrateWords
  private words = t('crate.tag')
  private shownWords = this.words
  /** The texts in the picture of the tag. */
  texts: readonly string[] = []
  private density = 1
  readonly trap: Trapdoor
  private readonly boards: Mesh[]
  private readonly closed: Mesh
  /** The way of the ring down, in millimeters. */
  private readonly ring = new Spring(0, 0.05, tokens['motion.settle'])
  private readonly ringSwing = new Spring(0, 0.003, tokens['motion.swing'])
  private readonly ringGroup = new Group()
  private readonly ringMesh: Mesh
  /** The points of its cord, and the part of the way of the ring by which each one is above its usual place. */
  private readonly cordPoints: readonly { index: number; y: number; share: number }[]
  private wireLength = 0
  private shownState = ''
  private refusalTimer: ReturnType<typeof setTimeout> | undefined
  private status = { count: 0, isFull: false, falling: '' }
  /** The word for the thing that doesn't fit, while the tag says so. */
  private refused: ThingWord | null = null
  /** The boards hung down, and they aren't back yet. */
  private wasOpen = false
  private ringGoal = 0
  private isReady = false
  /** No book passes in front of the tag, and the strip of the crate isn't on its way. The reader can follow only one paper. */
  canTurn: () => boolean = () => true
  /** The books in the gap are at rest. */
  isGapAtRest: () => boolean = () => true
  onMove: () => void = () => undefined

  constructor({ materials, room, crateWords, sizeOf, motor }: BodyParts) {
    this.crateWords = crateWords
    this.motor = motor
    this.sizeOf = sizeOf
    this.room = room
    this.material = materials.crateTag
    const width = tokens['size.crate-width']
    const height = tokens['size.crate-height']
    this.group.position.set(room.crate.x, room.floor + CRATE_LIFT_MM, BACK)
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
    // The posts are inside of the corners. They go down through the opening in the floor to its beams.
    for (const x of [-1, 1]) {
      for (const z of [BOARD, DEPTH - BOARD - POST]) {
        wood.block({ x: x * (width / 2 - BOARD - POST / 2) - POST / 2, y: -POST_BELOW_MM, z, width: POST, height: height - 4 + POST_BELOW_MM, depth: POST, bevel: 1, grain: 'y', seed: 670 + x + z, tint: 0.92 })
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
    nails.add(new SphereGeometry(NAIL.radius, 18, 10), at(TAG.x, height - NAIL.below, DEPTH + NAIL.out))
    // The cord of the ring comes out of a brass eyelet.
    nails.add(new TorusGeometry(HOLE_MM, 1, 8, 24), at(RING.x, RING.y + RING.cord, DEPTH + 0.8))
    const ring = new SolidBuilder()
    ring.add(new TorusGeometry(RING.radius, RING.wire, 12, 48), at(0, -RING.radius, 0))
    ring.add(new TorusGeometry(EYE.radius, EYE.wire, 8, 24), at(0, 0, 0).makeRotationY(Math.PI / 2))
    // The wire gets longer with the way of the ring. It is a part of the ring, so both are one draw call.
    const { cord } = RING
    ring.add(tube([[0, CORD.foot, 0], [0, cord * 0.4, 0], [0, cord * 0.7, 0], [0, cord - 3.4, 0], [0, cord - 1.2, -0.7], [0, cord - 0.4, -2.6], [0, cord - 0.4, -RING_OUT_MM - 3]], CORD.radius, 5, 8), at(0, 0, 0))
    this.ringMesh = new Mesh(ring.build(), materials.brass)
    this.ringMesh.userData[SOLID] = true
    const points = this.ringMesh.geometry.getAttribute('position')
    // The cord comes out of the hole while the ring goes down: its upper end stays there, and its other points go down with a part of the way.
    this.cordPoints = Array.from({ length: points.count }, (_, index) => ({ index, y: points.getY(index), share: Math.min(1, (points.getY(index) - CORD.foot) / (cord - 4 - CORD.foot)) })).filter(({ y, share }) => y > EYE.radius + EYE.wire && share > 0)
    this.ringGroup.add(this.ringMesh)
    const twine = new SolidBuilder()
    // A loop of twine goes around the nail, through the hole of the tag, and back behind the tag. The nail is the origin.
    const hole = -HANG.nail - HANG.hole
    const loop = [[0, 2.6, 0], [2, 1.7, 0], [2.4, 0, 0], [1.4, -3, 0.2], [0.4, -5.2, 0.6], [0.2, -9, 1.3], [0.1, hole + 0.8, 1.3], [0, hole, 0], [-0.1, hole + 0.8, -1.3], [-0.2, -9, -1.3], [-0.4, -5.2, 0], [-1.4, -3, 0], [-2.4, 0, 0], [-2, 1.7, 0]] as const
    twine.add(new TubeGeometry(new CatmullRomCurve3(loop.map((point) => new Vector3(...point)), true, 'centripetal'), 72, HANG.string, 7, true), at(0, 0, 0))
    twine.add(new SphereGeometry(1.3, 18, 12), at(0, -5.2, 0.4))
    const string = new Mesh(twine.build(), materials.twine)
    this.tag.add(string, this.card)
    this.tag.position.set(TAG.x, height - NAIL.below, DEPTH + NAIL.out)
    const box = [new Mesh(wood.build(), materials.crate), new Mesh(nails.build(), materials.darkBrass)]
    this.group.add(this.closed, ...this.boards, this.ringGroup, ...box, this.tag)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    // The ring and the string of the tag are thin, so they throw no shadow. The bottom throws one: without it, the lamp shines through the crate and makes
    // light spots on the floor under it.
    this.ringMesh.castShadow = string.castShadow = false
    shareShadow(box, SHADOW_CELL)
    for (const board of [this.closed, ...this.boards]) board.userData[SOLID] = true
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
    if (this.paper) {
      this.card.remove(this.paper)
      this.paper.geometry.dispose()
    }
    this.density = density
    const texts = tagTexts(this.crateWords)
    for (const text of [this.shownWords, this.words]) if (!texts.some((each) => each.text === text)) texts.push({ text, size: LETTERS.words })
    this.texts = texts.map(({ text }) => text)
    this.sheet = new TextSheet(texts.map((words) => ({ width: TAG.width, height: TAG.height, ...words, font: 'font.typewriter', lines: 3 })), density * 1.1)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    const sides = [0, Math.PI].map((turn) => createTagCard(TAG.width, TAG.height, this.rectOf(this.shownWords), { below: HANG.hole, radius: HANG.radius }).translate(0, -HANG.nail, CARD_MM).rotateY(turn))
    const geometry = joinGeometries(sides)
    for (const side of sides) side.dispose()
    // The cut edge of the cardboard is darker than its front.
    const [tint, normal] = [geometry.getAttribute('tint'), geometry.getAttribute('normal')]
    for (let index = 0; index < tint.count; index++) tint.setX(index, Math.abs(normal.getZ(index)) < 0.6 ? 0.66 : 1)
    this.paper = new Mesh(geometry, this.material)
    this.paper.userData[SOLID] = true
    this.paper.castShadow = this.paper.receiveShadow = true
    this.card.add(this.paper)
  }

  private rectOf(text: string) {
    return this.sheet?.rectOf(this.texts.indexOf(text)) ?? ([0, 0, 1, 1] as const)
  }

  private get side(): 0 | 1 {
    return Math.round(this.turn.target / Math.PI) % 2 === 0 ? 0 : 1
  }

  /** What the crate says on its tag. */
  private say() {
    const { count, isFull, falling } = this.status
    const words = this.refused ? noSpace(this.refused) : falling ? willFall(falling) : t(isFull && count > 0 ? 'crate.tag.full' : 'crate.tag')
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
    // A crate with more things than fit has them pressed together, and their number has no picture yet.
    if (!this.texts.includes(this.words)) this.print(this.density)
    this.shownWords = this.words
    const rects = this.paper?.geometry.getAttribute('pictureRect')
    if (rects instanceof BufferAttribute) {
      // The first half of the points is the front, and the second one is the back.
      const half = rects.count / 2
      const first = (1 - this.side) * half
      for (let index = first; index < first + half; index++) rects.setXYZW(index, ...(this.rectOf(this.words) as [number, number, number, number]))
      rects.needsUpdate = true
    }
    this.turn.aim(this.turn.target + Math.PI)
    playSound('paper')
  }

  /** The book in the hand is over the crate and doesn't fit. The tag says it. `null` takes the words back. */
  refuse(book: Pick<BookView, 'case'> | null) {
    this.refused = book && this.crateWords.wordOf(Boolean(book.case))
    this.say()
  }

  /** The hand let a book go that doesn't fit. The tag says it a little longer. */
  shake(book: Pick<BookView, 'case'>) {
    playSound('refusal')
    this.rock.push(0.5)
    this.touch(1.2)
    this.refuse(book)
    clearTimeout(this.refusalTimer)
    this.refusalTimer = setTimeout(() => { this.refuse(null) }, REFUSAL_MILLIS)
  }

  /** Shows the state of the crate. The same state again changes nothing. */
  follow(controls: CrateControls, engine: Engine | null) {
    const { books, gap, raisedId, isFull } = controls
    const key = JSON.stringify([books.map(({ book }) => book.itemId), gap, raisedId, isFull])
    if (key === this.shownState) return
    this.shownState = key
    const falling = gap ? controls.nameThings(gap.itemIds) : ''
    if (falling && !this.status.falling) playSound('gap')
    this.status = { count: books.length, isFull, falling }
    this.ringGoal = !gap?.isAll ? 0 : gap.isFinal ? PULLED.last : PULLED.first
    this.say()
    this.restRing()
    engine?.field.liftCrated(liftsOf(controls, this.room), gap?.isAll === true)
  }

  /** The ring goes where the state of the crate has it. */
  restRing() {
    this.aimRing(this.ringGoal)
  }

  /** The place where the tag turns. */
  get tagRegion() {
    const [x, y] = [this.room.crate.x + TAG.x, this.room.floor + tokens['size.crate-height']]
    return { left: x - TAG.width / 2, right: x + TAG.width / 2, bottom: y - TAG.top - TAG.height, top: y }
  }

  /** The place of the tag in the middle of its turn. An edge comes up to the reader there, higher than the crate. */
  get raisedTag() {
    const { top, ...region } = this.tagRegion
    return { ...region, top: top - NAIL.below + TAG.width / 2 }
  }

  /** The part of a book that looks out of the crate. */
  spotOf(book: BookView, pose: Pose): Hotspot {
    const { thickness, height } = this.sizeOf(book)
    const head = pose.x - height * Math.sin(pose.lean)
    return { order: 6, box: new Box3(new Vector3(pose.x, this.room.floor + tokens['size.crate-height'], pose.z - 4), new Vector3(head + thickness, pose.y + height, pose.z)) }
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
    // The ring swings around the hole of its cord.
    this.ringGroup.position.set(RING.x, RING.y + RING.cord, DEPTH + RING_OUT_MM)
    this.ringMesh.position.y = -RING.cord - this.ring.value
    if (this.wireLength !== this.ring.value) {
      this.wireLength = this.ring.value
      const points = this.ringMesh.geometry.getAttribute('position')
      for (const { index, y, share } of this.cordPoints) points.setY(index, y + share * this.ring.value)
      points.needsUpdate = true
    }
    this.ringGroup.rotation.z = this.ringSwing.value * 0.12
  }

  /** The boards follow the books, see `ItemField.trap`. */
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
    const size = this.sizeOf(book)
    const { thickness } = size
    return Object.assign(createPose(), {
      x: this.room.crate.x + x + thickness * (1 - Math.cos(LEAN)),
      y: this.room.floor + CRATE_BOTTOM_MM + 0.2 - thickness * Math.sin(LEAN),
      z: BACK + DEPTH - BOARD - (isWide(size) ? 1 : POST + 1),
      lean: LEAN,
    })
  }

  /** The height where a book passes the upper edge of the crate. */
  get rim(): number {
    return this.room.floor + tokens['size.crate-height'] + 3
  }

  /** Where the hand holds a book over the crate: the left end of its foot. */
  above(book: BookView): { x: number; y: number } {
    return { x: this.room.crate.x - this.sizeOf(book).thickness / 2, y: this.room.floor + tokens['size.crate-height'] + 26 }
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
    // The tag hangs from its nail the whole time. While it turns around its string, it swings up to the reader, so its edges pass the boards.
    this.card.rotation.y = this.turn.value
    this.tag.rotation.set(-Math.atan2((TAG.width / 2) * Math.abs(Math.sin(this.turn.value)), HANG.nail), 0, this.swing.value * 0.16)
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
  const { words, books, gap, isFull } = crate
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
    label: gap?.isAll ? t('crate.ring.again.spoken', { count: gap.itemIds.length, things: crate.nameThings(gap.itemIds) }) : t('crate.ring.spoken'),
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
  const things = crate.nameThings(books.map(({ book }) => book.itemId))
  return [{ role: 'group', name: 'crate', label: isFull && count > 0 ? t('crate.full.spoken', { ...words.kind, things }) : t('crate.spoken', { ...words.kind, count, things }), items }]
}

/** How far each book of the crate is above or below its usual place. */
function liftsOf({ books, raisedId, gap }: CrateControls, room: Room): ReadonlyMap<string, number> {
  const lifts = new Map<string, number>()
  const raised = books.find(({ book }) => book.itemId === raisedId)
  if (raised) lifts.set(raised.book.itemId, raiseOf(room, raised.book.heightMm))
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
