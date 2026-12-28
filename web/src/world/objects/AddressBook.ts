import { Group, Mesh, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { smooth } from '../books/pose.ts'
import { BOOK, COVER_WIDTH, type BookPlan, type Side } from '../friends/bookPlan.ts'
import { buildShutTabs } from '../friends/paperSlab.ts'
import type { TurningLeaf } from '../friends/TurningLeaf.ts'
import type { Point } from '../papers/cutOut.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring, type Motor } from '../springs.ts'
import { ADDRESS_BOOK, buildLabel, buildRibbon, buildShut, LABEL } from './bookForms.ts'
import { BoundBook, type PageSide, type SidePlace } from './BoundBook.ts'
import { planRack } from './FriendsRack.ts'
import { Handled } from './handled.ts'
import type { LiveForm } from './LiveForm.ts'
import { createPaper } from './paperSheet.ts'
import { withPlainShadow } from './plainShadow.ts'
import { defineObject, type Body, type BodyParts } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { READING_Z, TABLE_Z } from '../depths.ts'

/** The depth of the pages in front of the reader, as for the open book of the library. */
/** The part of the way until the book is out of its rack. */
const OUT_WAY = 0.3
const WAY = { duration: (tokens['motion.turn'] / 1000) * 1.35, bounce: 0 }
/** The end of the ribbon between the pages. It hangs out below them, and it ends above the floor. */
const RIBBON = { x: 6, width: 2.4, height: 7 }
/** A finger under the pointer lifts the book so far out of its rack. */
const PEEK_MM = 2.6

const mix = (from: number, to: number, share: number) => from + (to - from) * share
const part = (from: number, to: number, value: number) => Math.max(0, Math.min(1, (value - from) / (to - from)))

export interface BookListener {
  /** @param isStill the book lies in front of the reader, so the words have whole pixels */
  onPlace: (places: Readonly<Record<Side, SidePlace>>, isStill: boolean) => void
  onOpen: () => void
  onHome: () => void
  /** The shut book is in front of the reader, and it has no pages yet. */
  onWait?: () => void
}

/** What the engine tells the book about the window. */
export interface BookView3D {
  x: number
  y: number
  width: number
  height: number
  distance: number
}

/**
 * The address book "Friends". The same boards and pages stand in the rack, fly to the reader, and lie open. The cover takes the pages of the left
 * side with it, so the closed book has always the same thickness.
 */
export class AddressBook implements Body {
  readonly group = new Group()
  private readonly motor: Motor
  private readonly home: { x: number; y: number; z: number }
  private readonly rise: number
  /** The material of the word, and the one of the bell's card, which has its picture. */
  private readonly material: MeshStandardMaterial
  private readonly printed: MeshStandardMaterial
  private readonly setInHand: (share: number) => void
  /** Its boards and its pages. */
  private readonly bound: BoundBook
  /** The cloth of the shut book in one mesh, because the book is almost always in its rack. The parts of the open one take its place. */
  private readonly shut: Mesh
  private readonly shutTabs: Mesh
  private readonly clasp: Mesh
  private readonly ribbon: Mesh
  private label: Mesh | null = null
  private readonly way = new Handled(0, 0.0004, WAY, 0.02)
  private readonly peeked = new Spring(0, 0.01, tokens['motion.follow'])
  private isWanted = false
  private hasOpened = false
  /** The cover opens only on pages that are there. */
  private hasPages = false
  private plan: BookPlan | null = null
  private listener: BookListener | null = null
  /** The card in front of the pages. */
  private covered: readonly (readonly Point[])[] = []
  private slip: readonly (readonly Point[])[] = []
  private rubber: readonly Point[] | null = null
  onMove: () => void = () => undefined
  /** The engine sets these three. */
  view: () => BookView3D = () => ({ x: 0, y: 0, width: 1, height: 1, distance: 1 })
  project: (x: number, y: number, z: number) => Point = () => ({ x: 0, y: 0 })
  canLeave: () => boolean = () => true

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.printed = materials.bellCard
    this.material = materials.bookCard
    this.setInHand = materials.setBookInHand
    const { book, rise } = planRack(room)
    this.home = book
    this.rise = rise
    const { width, height, board } = BOOK
    const strap = new SolidBuilder()
    strap.block({ x: width - 9, y: height * 0.36, z: board, width: 9 + COVER_WIDTH - width + 1.2, height: 7, depth: 1.1, bevel: 0.4, grain: 'x', seed: 15 })
    this.bound = new BoundBook(ADDRESS_BOOK, { cloth: materials.bookCloth, paper: materials.bookPaper })
    this.clasp = new Mesh(strap.build(), materials.brass)
    this.clasp.visible = false
    this.bound.cover.add(this.clasp)
    this.ribbon = new Mesh(buildRibbon(RIBBON), materials.bookCloth)
    this.ribbon.name = 'ribbon'
    const shut = buildShut(ADDRESS_BOOK)
    this.shut = withPlainShadow(shut.cloth, shut.casters, materials.bookCloth)
    this.shutTabs = new Mesh(buildShutTabs(), materials.bookPaper)
    this.shutTabs.position.z = board
    this.group.add(this.shut, this.shutTabs, this.ribbon, this.bound.group)
    this.group.traverse((object) => {
      object.castShadow = object.receiveShadow = true
    })
    // The board over the tabs throws their shadow.
    this.shutTabs.castShadow = false
    this.shutTabs.userData[SOLID] = true
    this.labelPaper = materials.bookLabel
    this.place()
  }

  private readonly labelPaper: MeshStandardMaterial

  /** From 0 in the rack to 1 in front of the reader. */
  get progress(): number {
    return this.way.value
  }

  /** From 0 for the closed book to 1 for the open one. */
  get openness(): number {
    return this.bound.opened.value
  }

  get isHome(): boolean {
    return !this.isWanted && this.way.value === 0
  }

  get isStill(): boolean {
    return this.hasOpened && this.isWanted && this.way.isAtRest && this.bound.opened.isAtRest && !this.bound.isTurning
  }

  /** The word on the cover. It is a part of the picture of the card beside the bell. */
  setLabel(rect: readonly [number, number, number, number]) {
    if (this.label) {
      this.label.traverse((part) => { if (part instanceof Mesh) (part as Mesh).geometry.dispose() })
      this.label.removeFromParent()
    }
    this.material.map = this.printed.map
    this.material.needsUpdate = true
    this.label = new Mesh(createPaper(LABEL.width, LABEL.height, rect), this.material)
    this.label.receiveShadow = true
    // The sheet with its printed frame. The word is a picture on it.
    const sheet = new Mesh(buildLabel(LABEL), this.labelPaper)
    sheet.receiveShadow = true
    this.label.add(sheet)
    this.bound.cover.add(this.label)
    this.place()
  }

  /** The size and the style of the text on the cover. */
  readonly labelText = LABEL

  /** The pointer is on the book in its rack, so a finger lifts it a little. */
  peek(isHovered: boolean) {
    this.peeked.aim(isHovered ? PEEK_MM : 0)
    this.motor.start(this.lift)
  }

  private readonly lift = (seconds: number): boolean => {
    const isMoving = this.peeked.step(seconds)
    this.place()
    this.onMove()
    return isMoving
  }

  /** The friends didn't load, so the book doesn't open. */
  setClasped(isClasped: boolean) {
    if (this.clasp.visible === isClasped) return
    this.clasp.visible = isClasped
    this.onMove()
  }

  listen(listener: BookListener): () => void {
    this.listener = listener
    this.place()
    return () => {
      if (this.listener === listener) this.listener = null
    }
  }

  setPlan(plan: BookPlan) {
    this.plan = plan
    this.place()
    this.motor.redraw()
  }

  /**
   * @param faces the cards and the tabs of the two pages that lie. The book disposes them, and the leaf too.
   * @param leaf the leaf that turns, or `null` when no leaf turns
   * @param share the part of the pages at the left side
   */
  setPages(faces: Readonly<Record<PageSide, LiveForm | null>>, leaf: TurningLeaf | null, share: number) {
    this.hasPages = true
    this.bound.setPages(faces, leaf, share)
    this.place()
    this.onMove()
  }

  /** Turns the leaf of `setPages`. @param isForward from the right side to the left one */
  turnLeaf(isForward: boolean, share: number, onTurned: () => void) {
    this.bound.turnLeaf(isForward, share, onTurned)
    playSound('paper')
    this.place()
    this.motor.start(this.step)
  }

  /** Another turn waits for this one. */
  hurry(isHurried: boolean) {
    this.bound.hurry(isHurried)
  }

  open() {
    this.isWanted = true
    this.motor.start(this.step)
  }

  close() {
    if (!this.isWanted) return
    this.isWanted = false
    this.hasOpened = false
    this.motor.start(this.step)
  }

  /** The slip about a problem lies in front of the pages, and of the card or the letter on them. */
  setSlip(outlines: readonly (readonly Point[])[]) {
    this.slip = outlines
    this.tell()
  }

  /** The outline of the card that lies on the pages. Its words are in front of the ones of the pages. */
  setCovered(outlines: readonly (readonly Point[])[]) {
    this.covered = outlines
    this.tell()
  }

  /** The rubber works on a page, or on a card in front of it. @param outline `null` when it is away */
  setRubber(outline: readonly Point[] | null) {
    this.rubber = outline
    this.tell()
  }

  private readonly step = (seconds: number): boolean => {
    const { bound } = this
    const { opened } = bound
    // The way out of the rack goes through the place of other things.
    if (this.isWanted && this.way.target === 0 && this.way.value === 0) {
      if (!this.canLeave()) return true
      playSound('slide-out', { weight: 0.1 })
      this.way.aim(1)
    }
    bound.stepTurn(seconds, !this.isWanted)
    if (this.isWanted) {
      if (this.way.target === 0) this.way.aim(1)
      if (this.hasPages && this.way.value > 0.93 && opened.target === 0) {
        opened.aim(1)
        playSound('open', { weight: 0.1 })
      }
    } else if (!bound.isTurning) {
      // A leaf on its way lies down first.
      if (opened.target === 1) opened.aim(0)
      if (opened.value < 0.02 && this.way.target === 1) {
        this.way.aim(0)
        playSound('put-back', { weight: 0.1, delay: WAY.duration * 0.8 })
      }
    }
    const isMoving = [this.way.step(seconds), opened.step(seconds)].includes(true)
    this.place()
    this.onMove()
    if (this.isWanted && !this.hasOpened && opened.value === 1) {
      this.hasOpened = true
      this.listener?.onOpen()
    }
    // With reduced motion, each part of the way needs only one step. The next part is still to come: the book opens, or it goes into its rack.
    const hasNext = this.isWanted ? this.hasPages && opened.target === 0 : this.way.target === 1
    const isAtRest = !isMoving && !hasNext && !bound.isTurning && this.way.isAtRest && opened.isAtRest
    if (isAtRest && !this.isWanted && this.way.value === 0) this.listener?.onHome()
    if (isAtRest && this.isWanted && !this.hasPages) this.listener?.onWait?.()
    if (isAtRest) this.tell()
    return !isAtRest
  }

  /** Moves the book to its place between the rack and the reader. The camera and the window call it too. */
  readonly place = () => {
    const { home, group, plan, bound } = this
    const { value } = this.way
    const out = smooth(0, OUT_WAY, value)
    // The way itself starts and stops softly, so its parts go on evenly.
    const turn = part(OUT_WAY, 1, value)
    this.setInHand(smooth(0, 0.8, turn))
    const opened = bound.opened.value
    const { isShut, left, plane } = bound.opening
    let [x, y, z, size, deep] = [home.x, home.y + this.peeked.value + (this.rise - this.peeked.value) * out, home.z, 1, 1]
    if (plan && turn > 0) {
      const view = this.view()
      const { innerWidth, innerHeight } = window
      const pixels = ((innerHeight / view.height) * view.distance) / (view.distance - READING_Z)
      const scale = plan.unit / pixels
      const depth = Math.min(scale, (READING_Z - TABLE_Z) / BOOK.thickness)
      // A closed book has its middle where the open one has its fold.
      const fold = plan.hasTwoPages ? plan.fold - ((COVER_WIDTH * plan.unit) / 2) * (1 - smooth(0, 1, opened)) : plan.fold
      // It comes in front of the bell and of the cornice before it grows.
      const grown = 0.5 * (part(0.1, 1, turn) + smooth(0.1, 1, turn))
      // Each part of the way makes it larger by the same factor, as for a thing that comes to the eyes.
      size = scale ** grown
      deep = depth ** grown
      const near = Math.abs(scale - 1) < 0.01 ? grown : (size - 1) / (scale - 1)
      x = mix(x, view.x + (fold - innerWidth / 2) / pixels, near)
      y = mix(y, view.y - (plan.top + plan.height - innerHeight / 2) / pixels, near)
      z = mix(z, READING_Z - plane * depth, smooth(0, 0.6, turn))
    }
    group.position.set(x, y, z)
    group.scale.set(size, size, deep)
    bound.place()
    this.clasp.position.z = left
    this.label?.position.set(LABEL.x, BOOK.height - LABEL.top, left + BOOK.board + LABEL.thick)
    this.shut.visible = this.shutTabs.visible = isShut
    // The rack has no space below the book, so the ribbon slides out of the pages while the book opens.
    const hanging = smooth(0.1, 0.9, opened)
    this.ribbon.visible = hanging > 0
    this.ribbon.position.set(0, (RIBBON.height + 3) * (1 - hanging), Math.max(BOOK.board, plane - 0.9))
    group.updateMatrixWorld()
    this.tell()
  }

  /** Tells the words where their pages are. */
  private tell() {
    this.listener?.onPlace(this.bound.sides(this.project, [...this.covered, ...this.slip], this.rubber), this.isStill)
  }

  dispose() {
    this.motor.stop(this.step)
    this.motor.stop(this.lift)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const addressBook = defineObject({
  isMover: true,
  create: (parts) => new AddressBook(parts),
  update: (body, state) => {
    body.setClasped(state.friends.isClasped)
  },
})
