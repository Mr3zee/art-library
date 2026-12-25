import { Group, Mesh, Vector3, type BufferGeometry, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { smooth } from '../books/pose.ts'
import { BEFORE_CRATE_MM } from '../books/shuffle.ts'
import { BOOK, SIDES, TAB, type BookPlan, type Side } from '../friends/bookPlan.ts'
import { isFront, type Quad } from '../friends/quad.ts'
import { outlineOf, type Point } from '../papers/cutOut.ts'
import { Spring, type Motor } from '../springs.ts'
import { planRack } from './FriendsRack.ts'
import { createPaper } from './paperSheet.ts'
import { defineObject, type Body, type BodyParts } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The depth of the pages in front of the reader, as for the open book of the library. */
const READING_Z = 250
/** The part of the way until the book is out of its rack. */
const OUT_WAY = 0.3
const OPEN_ANGLE = Math.PI
const WAY = { duration: (tokens['motion.turn'] / 1000) * 1.5, bounce: 0 }
const COVER = { duration: tokens['motion.open'] / 1000, bounce: 0 }
const TURN = { duration: tokens['motion.turn'] / 1000, bounce: 0 }
/** The next turn waits for this one, so this one plays faster. */
const HURRY = 2.2
const BLOCK = BOOK.thickness - 2 * BOOK.board
/** The leaf that turns lies so far above the page below it, in front of the cards there. */
const LEAF_MM = 0.5
const ENDPAPER_MM = 0.3
/** The tabs come out in this first part of the opening. */
const TABS_OUT = 0.2
/** The end of the ribbon between the pages. It hangs out below them. */
const RIBBON = { x: 4, width: 2.6, height: 9 }
const LABEL = { width: 54, height: 21, top: 14 }

const mix = (from: number, to: number, share: number) => from + (to - from) * share

/** What the words on a side need in each frame. */
export interface SidePlace {
  quad: Quad
  /** The side looks to the reader. */
  isVisible: boolean
  /** The things in front of it, on the window. */
  holes: readonly (readonly Point[])[]
}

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
  private readonly material: MeshStandardMaterial
  /** It turns around the fold, in the plane of the pages. */
  private readonly cover = new Group()
  /** The cloth of the shut book in one mesh, because the book is almost always in its rack. The parts of the open one take its place. */
  private readonly shut: Mesh
  private readonly back: Mesh
  private readonly board: Mesh
  private readonly clasp: Mesh
  private readonly spine: Mesh
  private readonly ribbon: Mesh
  private label: Mesh | null = null
  private readonly stacks: { left: Mesh; right: Mesh }
  private readonly leaf = new Group()
  /** The left hand sides lie on their back in a closed book. */
  private readonly holders: Record<Side, Group>
  private readonly faces: Record<Side, Mesh | null> = { left: null, right: null, front: null, back: null }
  private readonly way = new Spring(0, 0.0004, WAY)
  private readonly opened = new Spring(0, 0.0004, COVER)
  private readonly turn = new Spring(0, 0.0006, TURN)
  private onTurned: (() => void) | null = null
  private isHurried = false
  /** The part of the pages at the left side, before and after the turn. */
  private share = { from: 0, to: 0 }
  private isWanted = false
  private hasOpened = false
  /** The cover opens only on pages that are there. */
  private hasPages = false
  private plan: BookPlan | null = null
  private listener: BookListener | null = null
  /** The card in front of the pages. */
  private covered: readonly (readonly Point[])[] = []
  private slip: readonly (readonly Point[])[] = []
  onMove: () => void = () => undefined
  /** The engine sets these three. */
  view: () => BookView3D = () => ({ x: 0, y: 0, width: 1, height: 1, distance: 1 })
  project: (x: number, y: number, z: number) => Point = () => ({ x: 0, y: 0 })
  canLeave: () => boolean = () => true

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.material = materials.bellCard
    const { book, rise } = planRack(room)
    this.home = book
    this.rise = rise
    const { width, height, board, over } = BOOK
    const cloth = { y: -over, height: height + 2 * over, bevel: 0.5, grain: 'y' } as const
    const back = new SolidBuilder()
    back.block({ ...cloth, x: 0, z: 0, width: width + over, depth: board, seed: 11 })
    const front = new SolidBuilder()
    front.block({ ...cloth, x: 0, z: 0, width: width + over, depth: board, seed: 12 })
    const spine = new SolidBuilder()
    spine.block({ ...cloth, x: -over, z: 0, width: over, depth: 1, bevel: 0.05, seed: 13 })
    const shut = new SolidBuilder()
    shut.block({ ...cloth, x: 0, z: 0, width: width + over, depth: board, seed: 11 })
    shut.block({ ...cloth, x: 0, z: board + BLOCK, width: width + over, depth: board, seed: 12 })
    shut.block({ ...cloth, x: -over, z: 0, width: over, depth: BOOK.thickness, bevel: 0.05, seed: 13 })
    const pages = new SolidBuilder()
    pages.block({ x: 0.3, y: 0, z: 0, width: width - 0.3, height, depth: 1, bevel: 0.02, grain: 'y', seed: 14 })
    const strap = new SolidBuilder()
    strap.block({ x: width - 9, y: height * 0.36, z: board, width: 9 + over + 1.2, height: 7, depth: 1.1, bevel: 0.4, grain: 'x', seed: 15 })
    const sheet = new SolidBuilder()
    sheet.block({ x: 0.3, y: 0, z: -0.15, width: width - 0.3, height, depth: 0.3, bevel: 0.05, grain: 'y', seed: 16 })
    const ribbon = new SolidBuilder()
    ribbon.block({ x: RIBBON.x, y: -RIBBON.height, z: 0, width: RIBBON.width, height: RIBBON.height, depth: 0.3, bevel: 0.05, grain: 'y', seed: 17 })
    const block = pages.build()
    this.board = new Mesh(front.build(), materials.bookCloth)
    this.clasp = new Mesh(strap.build(), materials.brass)
    this.clasp.visible = false
    this.stacks = { left: new Mesh(block, materials.slip), right: new Mesh(block, materials.slip) }
    this.leaf.add(new Mesh(sheet.build(), materials.slip))
    this.leaf.visible = false
    const holder = (parent: Group, isTurned: boolean, z: number) => {
      const group = new Group()
      group.rotation.y = isTurned ? Math.PI : 0
      group.position.z = z
      parent.add(group)
      return group
    }
    this.holders = { left: holder(this.cover, true, 0), right: new Group(), front: holder(this.leaf, false, 0.16), back: holder(this.leaf, true, -0.16) }
    this.cover.add(this.board, this.stacks.left, this.clasp)
    this.spine = new Mesh(spine.build(), materials.bookCloth)
    this.ribbon = new Mesh(ribbon.build(), materials.bookCloth)
    this.ribbon.name = 'ribbon'
    this.shut = new Mesh(shut.build(), materials.bookCloth)
    this.back = new Mesh(back.build(), materials.bookCloth)
    this.group.add(this.shut, this.ribbon, this.back, this.spine, this.stacks.right, this.cover, this.leaf, this.holders.right)
    this.group.traverse((object) => {
      object.castShadow = object.receiveShadow = true
    })
    this.cards = materials.indexCard
    this.place()
  }

  private readonly cards: MeshStandardMaterial

  /** From 0 in the rack to 1 in front of the reader. */
  get progress(): number {
    return this.way.value
  }

  /** From 0 for the closed book to 1 for the open one. */
  get openness(): number {
    return this.opened.value
  }

  get isHome(): boolean {
    return !this.isWanted && this.way.value === 0
  }

  get isStill(): boolean {
    return this.hasOpened && this.isWanted && this.way.isAtRest && this.opened.isAtRest && this.onTurned === null
  }

  /** The word on the cover. It is a part of the picture of the card beside the bell. */
  setLabel(rect: readonly [number, number, number, number]) {
    if (this.label) {
      this.label.geometry.dispose()
      this.label.removeFromParent()
    }
    this.label = new Mesh(createPaper(LABEL.width, LABEL.height, rect), this.material)
    this.label.receiveShadow = true
    this.cover.add(this.label)
    this.place()
  }

  /** The size and the style of the text on the cover. */
  readonly labelText = LABEL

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
   * @param faces the cards and the tabs of each side, or `null` for a side that isn't there. The book disposes them.
   * @param share the part of the pages at the left side
   */
  setPages(faces: Readonly<Record<Side, BufferGeometry | null>>, share: number) {
    this.hasPages = true
    for (const side of SIDES) this.setFace(side, faces[side])
    if (this.onTurned === null) this.share = { from: share, to: share }
    this.leaf.visible = faces.front !== null
    this.place()
    this.onMove()
  }

  private setFace(side: Side, geometry: BufferGeometry | null) {
    const old = this.faces[side]
    old?.geometry.dispose()
    old?.removeFromParent()
    this.faces[side] = null
    if (!geometry || geometry.getAttribute('position').count === 0) {
      geometry?.dispose()
      return
    }
    const mesh = new Mesh(geometry, this.cards)
    mesh.castShadow = mesh.receiveShadow = true
    this.faces[side] = mesh
    this.holders[side].add(mesh)
  }

  /** Turns the leaf of `setPages`. @param isForward from the right side to the left one */
  turnLeaf(isForward: boolean, share: number, onTurned: () => void) {
    this.onTurned = onTurned
    this.share = { from: this.share.to, to: share }
    this.turn.jump(isForward ? 0 : 1)
    this.turn.aim(isForward ? 1 : 0)
    playSound('paper')
    this.place()
    this.motor.start(this.step)
  }

  /** Another turn waits for this one. */
  hurry(isHurried: boolean) {
    this.isHurried = isHurried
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

  private readonly step = (seconds: number): boolean => {
    // The way out of the rack goes through the place of other things.
    if (this.isWanted && this.way.target === 0 && this.way.value === 0) {
      if (!this.canLeave()) return true
      playSound('slide-out', { weight: 0.1 })
      this.way.aim(1)
    }
    const isTurning = this.turn.step(seconds * (this.isHurried || !this.isWanted ? HURRY : 1))
    if (!isTurning && this.onTurned) {
      const { onTurned } = this
      this.onTurned = null
      this.share.from = this.share.to
      onTurned()
    }
    if (this.isWanted) {
      if (this.way.target === 0) this.way.aim(1)
      if (this.hasPages && this.way.value > 0.93 && this.opened.target === 0) {
        this.opened.aim(1)
        playSound('open', { weight: 0.1 })
      }
    } else if (this.onTurned === null) {
      // A leaf on its way lies down first.
      if (this.opened.target === 1) this.opened.aim(0)
      if (this.opened.value < 0.02 && this.way.target === 1) {
        this.way.aim(0)
        playSound('put-back', { weight: 0.1, delay: WAY.duration * 0.8 })
      }
    }
    const isMoving = [this.way.step(seconds), this.opened.step(seconds)].includes(true)
    this.place()
    this.onMove()
    if (this.isWanted && !this.hasOpened && this.opened.value === 1) {
      this.hasOpened = true
      this.listener?.onOpen()
    }
    // With reduced motion, each part of the way needs only one step. The next part is still to come: the book opens, or it goes into its rack.
    const hasNext = this.isWanted ? this.hasPages && this.opened.target === 0 : this.way.target === 1
    const isAtRest = !isMoving && !hasNext && this.onTurned === null && this.way.isAtRest && this.opened.isAtRest
    if (isAtRest && !this.isWanted && this.way.value === 0) this.listener?.onHome()
    if (isAtRest && this.isWanted && !this.hasPages) this.listener?.onWait?.()
    if (isAtRest) this.tell()
    return !isAtRest
  }

  /** Moves the book to its place between the rack and the reader. The camera and the window call it too. */
  readonly place = () => {
    const { home, group, plan, cover, leaf } = this
    const { value } = this.way
    const out = smooth(0, OUT_WAY, value)
    const turn = smooth(OUT_WAY, 1, value)
    const share = mix(this.share.from, this.share.to, this.turnedShare)
    // The inner side of the cover has a sheet of paper.
    const [left, right] = [Math.max(ENDPAPER_MM, BLOCK * share), BLOCK * (1 - share)]
    /** The plane of the pages above the back of the book. */
    const plane = BOOK.board + right
    const opened = this.opened.value
    let [x, y, z, size, deep] = [home.x, home.y + this.rise * out, home.z, 1, 1]
    if (plan && turn > 0) {
      const view = this.view()
      const { innerWidth, innerHeight } = window
      const pixels = ((innerHeight / view.height) * view.distance) / (view.distance - READING_Z)
      const scale = plan.unit / pixels
      const depth = Math.min(scale, (READING_Z - BEFORE_CRATE_MM) / BOOK.thickness)
      // A closed book has its middle where the open one has its fold.
      const fold = plan.hasTwoPages ? plan.fold - (plan.width / 2) * (1 - smooth(0, 1, opened)) : plan.fold
      // It comes in front of the bell and of the cornice before it grows.
      const grown = smooth(0.2, 1, turn)
      size = mix(1, scale, grown)
      deep = mix(1, depth, grown)
      x = mix(x, view.x + (fold - innerWidth / 2) / pixels, grown)
      y = mix(y, view.y - (plan.top + plan.height - innerHeight / 2) / pixels, grown)
      z = mix(z, READING_Z - plane * depth, smooth(0, 0.6, turn))
    }
    group.position.set(x, y, z)
    group.scale.set(size, size, deep)
    this.stacks.right.position.z = BOOK.board
    this.stacks.right.scale.z = Math.max(0.01, right)
    this.stacks.left.scale.z = left
    // The spine lies down below the pages while the cover opens.
    this.spine.scale.z = mix(plane + left + BOOK.board, Math.max(0.2, plane - 0.6), smooth(0, 0.5, opened))
    this.board.position.z = this.clasp.position.z = left
    this.label?.position.set(BOOK.width / 2, BOOK.height - LABEL.top, left + BOOK.board + 0.12)
    cover.position.z = plane
    cover.rotation.y = -OPEN_ANGLE * opened
    this.holders.right.position.z = plane
    // The tabs are behind the cover of a closed book. In the rack, they have no space beside it.
    this.holders.left.position.x = this.holders.right.position.x = -TAB.out * (1 - smooth(0, TABS_OUT, opened))
    leaf.position.z = plane + LEAF_MM
    leaf.rotation.y = -OPEN_ANGLE * this.turn.value
    const isShut = opened === 0
    this.shut.visible = isShut
    for (const part of [this.back, this.board, this.spine, ...Object.values(this.holders)]) part.visible = !isShut
    // The rack covers the edges of the pages.
    this.stacks.left.visible = this.stacks.right.visible = !isShut || value > 0
    // The rack has no space below the book, so the ribbon comes out while the book opens.
    const hanging = smooth(0.1, 0.9, opened)
    this.ribbon.visible = hanging > 0
    this.ribbon.scale.y = Math.max(0.01, hanging)
    this.ribbon.position.z = Math.max(BOOK.board, plane - 0.6)
    group.updateMatrixWorld()
    this.tell()
  }

  /** From 0 at the start of a turn to 1 at its end, in both directions. */
  private get turnedShare(): number {
    return this.turn.target === 1 ? this.turn.value : 1 - this.turn.value
  }

  private readonly corner = new Vector3()

  /**
   * The corners of the text on a side.
   *
   * @param isLeftHand the page lies at the left of the fold
   * @param over the millimeters of a board around the page
   */
  private quadOf(holder: Group, isLeftHand: boolean, over = 0): Quad {
    const at = (x: number, y: number) => {
      const { x: worldX, y: worldY, z } = holder.localToWorld(this.corner.set(x, y, 0))
      return this.project(worldX, worldY, z)
    }
    const [from, to] = isLeftHand ? [-BOOK.width, 0] : [0, BOOK.width + over]
    const [top, bottom] = [BOOK.height + over, -over]
    return [at(from, top), at(to, top), at(from, bottom), at(to, bottom)]
  }

  /** Tells the words where their pages are. */
  private tell() {
    const { listener, holders } = this
    if (!listener) return
    const quads = { left: this.quadOf(holders.left, true), right: this.quadOf(holders.right, false), front: this.quadOf(holders.front, false), back: this.quadOf(holders.back, true) }
    const isOpening = this.opened.value > 0.001
    const isTurning = this.onTurned !== null
    const leaf = isTurning ? [outlineOf(quads.front)] : []
    // The cover is over the right page until it stands up.
    const lid = this.opened.value < 1 ? [outlineOf(this.quadOf(this.cover, false, BOOK.over))] : []
    const covered = [...this.covered, ...this.slip]
    listener.onPlace(
      {
        left: { quad: quads.left, isVisible: isOpening && isFront(quads.left), holes: [...leaf, ...covered] },
        right: { quad: quads.right, isVisible: isOpening, holes: [...lid, ...leaf, ...covered] },
        front: { quad: quads.front, isVisible: isTurning && isOpening && isFront(quads.front), holes: [...lid, ...covered] },
        back: { quad: quads.back, isVisible: isTurning && isOpening && isFront(quads.back), holes: covered },
      },
      this.isStill,
    )
  }

  dispose() {
    this.motor.stop(this.step)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const addressBook = defineObject({
  isMover: true,
  create: (parts) => new AddressBook(parts),
  update: (body, state) => {
    body.setClasped(state.addressBook.isClasped)
  },
})
