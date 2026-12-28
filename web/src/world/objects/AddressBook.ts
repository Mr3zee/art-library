import { Group, Mesh, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { smooth } from '../books/pose.ts'
import { BOOK, COVER_WIDTH, type BookPlan, type Side } from '../friends/bookPlan.ts'
import { buildShutTabs } from '../friends/paperSlab.ts'
import { isFront, type Quad } from '../friends/quad.ts'
import type { TurningLeaf } from '../friends/TurningLeaf.ts'
import { outlineOf, type Point } from '../papers/cutOut.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring, type Motor } from '../springs.ts'
import { BLOCK, buildBoards, buildLabel, buildRibbon, buildShut, foldDepth, LABEL, PageStack, Spine } from './bookForms.ts'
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
const OPEN_ANGLE = Math.PI
const WAY = { duration: (tokens['motion.turn'] / 1000) * 1.35, bounce: 0 }
const COVER = { duration: (tokens['motion.open'] / 1000) * 0.75, bounce: 0 }
const TURN = { duration: (tokens['motion.turn'] / 1000) * 0.72, bounce: 0 }
/** The next turn waits for this one, so this one plays faster. */
const HURRY = 2.2
/** The leaf that turns lies so far above the page below it, in front of the cards there. */
const LEAF_MM = 0.45
const ENDPAPER_MM = 0.3
/** The part of their height that papers have below a leaf. */
const PRESSED = 0.12
/** The end of the ribbon between the pages. It hangs out below them, and it ends above the floor. */
const RIBBON = { x: 6, width: 2.4, height: 7 }
/** A finger under the pointer lifts the book so far out of its rack. */
const PEEK_MM = 2.6

const mix = (from: number, to: number, share: number) => from + (to - from) * share
const part = (from: number, to: number, value: number) => Math.max(0, Math.min(1, (value - from) / (to - from)))

/** What the words on a side need in each frame. */
export interface SidePlace {
  quad: Quad
  /** The words of the leaf that turns bend with it: the places of its flat strips, from the left edge of the page to the right one. */
  strips?: readonly Quad[]
  /** The side looks to the reader. */
  isVisible: boolean
  /** The things in front of it, on the window. */
  holes: readonly (readonly Point[])[]
  /** The rubber on the page. It hides the words, and the reader still reaches the things below it. */
  rubber: readonly Point[] | null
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

type PageSide = 'left' | 'right'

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
  /** It turns around the fold, in the plane of the pages. */
  private readonly cover = new Group()
  /** The cloth of the shut book in one mesh, because the book is almost always in its rack. The parts of the open one take its place. */
  private readonly shut: Mesh
  private readonly shutTabs: Mesh
  private readonly back: Mesh
  private readonly board: Mesh
  private readonly clasp: Mesh
  private readonly spine = new Spine()
  private readonly spineMesh: Mesh
  private readonly ribbon: Mesh
  private label: Mesh | null = null
  private readonly pages = { left: new PageStack(true), right: new PageStack(false) }
  private readonly stacks: Record<PageSide, Mesh>
  private leaf: TurningLeaf | null = null
  /** The left page lies on its back in a closed book. */
  private readonly holders: Record<PageSide, Group>
  private readonly faces: Record<PageSide, { mesh: Mesh; form: LiveForm } | null> = { left: null, right: null }
  private readonly way = new Handled(0, 0.0004, WAY, 0.02)
  private readonly opened = new Handled(0, 0.0004, COVER, 0.05)
  private readonly turn = new Handled(0, 0.0006, TURN, 0.07)
  private readonly peeked = new Spring(0, 0.01, tokens['motion.follow'])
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
    const boards = buildBoards()
    this.board = new Mesh(boards.front, materials.bookCloth)
    this.clasp = new Mesh(strap.build(), materials.brass)
    this.clasp.visible = false
    this.stacks = { left: new Mesh(this.pages.left.geometry, materials.bookPaper), right: new Mesh(this.pages.right.geometry, materials.bookPaper) }
    this.holders = { left: new Group(), right: new Group() }
    this.holders.left.rotation.y = Math.PI
    this.cover.add(this.board, this.stacks.left, this.clasp, this.holders.left)
    this.spineMesh = new Mesh(this.spine.geometry, materials.bookCloth)
    this.ribbon = new Mesh(buildRibbon(RIBBON), materials.bookCloth)
    this.ribbon.name = 'ribbon'
    const shut = buildShut()
    this.shut = withPlainShadow(shut.cloth, shut.casters, materials.bookCloth)
    this.shutTabs = new Mesh(buildShutTabs(), materials.bookPaper)
    this.shutTabs.position.z = board
    this.back = new Mesh(boards.back, materials.bookCloth)
    this.group.add(this.shut, this.shutTabs, this.ribbon, this.back, this.spineMesh, this.stacks.right, this.cover, this.holders.right)
    this.group.traverse((object) => {
      object.castShadow = object.receiveShadow = true
    })
    // The board over the tabs throws their shadow.
    this.shutTabs.castShadow = false
    this.shutTabs.userData[SOLID] = true
    this.stacks.right.userData[SOLID] = true
    this.paper = materials.bookPaper
    this.labelPaper = materials.bookLabel
    this.place()
  }

  private readonly paper: MeshStandardMaterial
  private readonly labelPaper: MeshStandardMaterial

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
      this.label.traverse((part) => { if (part instanceof Mesh) (part as Mesh).geometry.dispose() })
      this.label.removeFromParent()
    }
    this.material.map = this.printed.map
    this.material.needsUpdate = true
    this.label = new Mesh(createPaper(LABEL.width, LABEL.height, rect), this.material)
    this.label.receiveShadow = true
    // The sheet with its printed frame. The word is a picture on it.
    const sheet = new Mesh(buildLabel(), this.labelPaper)
    sheet.receiveShadow = true
    this.label.add(sheet)
    this.cover.add(this.label)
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
    for (const side of ['left', 'right'] as const) this.setFace(side, faces[side])
    this.leaf?.dispose()
    this.leaf = leaf
    if (leaf) this.group.add(leaf.mesh)
    if (this.onTurned === null) this.share = { from: share, to: share }
    this.place()
    this.onMove()
  }

  private setFace(side: PageSide, form: LiveForm | null) {
    const old = this.faces[side]
    old?.form.dispose()
    old?.mesh.removeFromParent()
    this.faces[side] = null
    if (!form) return
    const mesh = new Mesh(form.geometry, this.paper)
    // The papers are so near to their page that a shadow map draws dashes along their edges. Their shadows are a part of their form, see `shade`.
    mesh.receiveShadow = true
    mesh.userData[SOLID] = true
    this.faces[side] = { mesh, form }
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

  /** The rubber works on a page, or on a card in front of it. @param outline `null` when it is away */
  setRubber(outline: readonly Point[] | null) {
    this.rubber = outline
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
    const { home, group, plan, cover, leaf, pages } = this
    const { value } = this.way
    const out = smooth(0, OUT_WAY, value)
    // The way itself starts and stops softly, so its parts go on evenly.
    const turn = part(OUT_WAY, 1, value)
    this.setInHand(smooth(0, 0.8, turn))
    const opened = this.opened.value
    const isShut = opened === 0
    // The inner side of the cover has a sheet of paper. The shut book has all pages in one block.
    const left = isShut ? 0 : Math.max(ENDPAPER_MM, BLOCK * mix(this.share.from, this.share.to, this.turnedShare))
    const right = Math.max(ENDPAPER_MM, BLOCK - left)
    /** The plane of the pages above the back of the book. */
    const plane = BOOK.board + right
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
    const angle = OPEN_ANGLE * opened
    const depth = foldDepth(left, right, opened)
    this.stacks.right.position.z = BOOK.board
    leaf?.mesh.position.setZ(plane + LEAF_MM)
    leaf?.place(this.turn.value, depth)
    const light = this.lightOn(angle)
    pages.right.set(right, opened, depth, light.right)
    pages.left.set(Math.max(0.01, left), opened, depth, light.left)
    this.faces.right?.form.dim(light.right)
    this.faces.left?.form.dim(light.left)
    // The leaf that lies on a page presses its cards and its pocket flat, so they don't come through it.
    const turned = this.onTurned === null ? null : this.turn.value
    this.faces.right?.mesh.scale.setZ(turned === null ? 1 : mix(PRESSED, 1, smooth(0.12, 0.4, turned)))
    this.faces.left?.mesh.scale.setZ(turned === null ? 1 : mix(1, PRESSED, smooth(0.6, 0.88, turned)))
    this.board.position.z = this.clasp.position.z = left
    this.label?.position.set(LABEL.x, BOOK.height - LABEL.top, left + BOOK.board + LABEL.thick)
    cover.position.z = plane
    cover.rotation.y = -angle
    this.holders.right.position.z = plane
    if (!isShut) this.spine.set(plane, left, angle)
    this.shut.visible = this.shutTabs.visible = isShut
    // The shut book throws the shadow of its pages too.
    this.stacks.right.castShadow = !isShut
    for (const part of [this.back, this.board, this.spineMesh, this.stacks.left, ...Object.values(this.holders)]) part.visible = !isShut
    if (leaf) leaf.mesh.visible = !isShut
    // The rack has no space below the book, so the ribbon slides out of the pages while the book opens.
    const hanging = smooth(0.1, 0.9, opened)
    this.ribbon.visible = hanging > 0
    this.ribbon.position.set(0, (RIBBON.height + 3) * (1 - hanging), Math.max(BOOK.board, plane - 0.9))
    group.updateMatrixWorld()
    this.tell()
  }

  /** The shadow of the leaf that turns, and the one of the cover while it opens, on the two pages. */
  private lightOn(cover: number): Record<PageSide, ((x: number) => number) | null> {
    const { leaf } = this
    if (this.onTurned === null && this.opened.value === 1) return { left: null, right: null }
    const turning = leaf && this.onTurned ? [leaf.tip] : []
    const lid = this.opened.value < 1 ? [{ x: COVER_WIDTH * Math.cos(cover), z: COVER_WIDTH * Math.sin(cover) }] : []
    const on = (side: number, tips: typeof turning) => (x: number) => tips.reduce((light, tip) => light * lightBeside(Math.abs(x) - side * tip.x, Math.max(0, tip.z)), 1)
    // The left page is on the cover, so the cover throws no shadow on it.
    return { left: on(-1, turning), right: on(1, [...turning, ...lid]) }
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
   */
  private quadOf(holder: Group, isLeftHand: boolean): Quad {
    const [from, to] = isLeftHand ? [-BOOK.width, 0] : [0, BOOK.width]
    return [this.seen(holder, from, BOOK.height), this.seen(holder, to, BOOK.height), this.seen(holder, from, 0), this.seen(holder, to, 0)]
  }

  private seen(holder: Group, x: number, y: number, z = 0): Point {
    const point = holder.localToWorld(this.corner.set(x, y, z))
    return this.project(point.x, point.y, point.z)
  }

  /** The outline of the cover on the window. A board that stands up shows its edge too, so all of its corners count. */
  private lid(): Point[] {
    const { cover, board } = this
    const [low, high] = [-BOOK.over, BOOK.height + BOOK.over]
    return outlineOf([0, board.position.z + BOOK.board].flatMap((z) => [0, COVER_WIDTH].flatMap((x) => [this.seen(cover, x, low, z), this.seen(cover, x, high, z)])))
  }

  /** The strips of a side of the leaf that turns, from the left edge of its page to the right one. */
  private stripsOf(leaf: TurningLeaf, isBack: boolean): Quad[] {
    const seams = leaf.seams(isBack).map(({ x, z }) => {
      const at = (y: number) => {
        const point = leaf.mesh.localToWorld(this.corner.set(x, y, z))
        return this.project(point.x, point.y, point.z)
      }
      return [at(BOOK.height), at(0)] as const
    })
    if (isBack) seams.reverse()
    return seams.slice(1).flatMap((to, index): Quad[] => {
      const from = seams[index]
      return from ? [[from[0], to[0], from[1], to[1]]] : []
    })
  }

  /** Tells the words where their pages are. */
  private tell() {
    const { listener, holders } = this
    if (!listener) return
    const quads = { left: this.quadOf(holders.left, true), right: this.quadOf(holders.right, false) }
    const isOpening = this.opened.value > 0.001
    const turning = this.onTurned === null ? null : this.leaf
    const strips = { front: turning ? this.stripsOf(turning, false) : [], back: turning ? this.stripsOf(turning, true) : [] }
    const leaf = turning ? [outlineOf(strips.front.flat())] : []
    // The cover is over the right page until it stands up.
    const lid = this.opened.value < 1 ? [this.lid()] : []
    const { rubber } = this
    const covered = [...this.covered, ...this.slip]
    listener.onPlace(
      {
        left: { quad: quads.left, isVisible: isOpening && isFront(quads.left), holes: [...leaf, ...covered], rubber },
        right: { quad: quads.right, isVisible: isOpening, holes: [...lid, ...leaf, ...covered], rubber },
        front: { quad: strips.front[0] ?? quads.right, strips: strips.front, isVisible: isOpening && strips.front.some(isFront), holes: [...lid, ...covered], rubber: null },
        back: { quad: strips.back[0] ?? quads.left, strips: strips.back, isVisible: isOpening && strips.back.some(isFront), holes: covered, rubber: null },
      },
      this.isStill,
    )
  }

  dispose() {
    this.motor.stop(this.step)
    this.motor.stop(this.lift)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** The part of the light on a page. @param away from the edge of the sheet above it. @param high how far this edge is above the page */
const lightBeside = (away: number, high: number) => 1 - (0.5 - 0.0045 * high) * (1 - smooth(0, 1, away / (5 + high * 0.5)))

export const addressBook = defineObject({
  isMover: true,
  create: (parts) => new AddressBook(parts),
  update: (body, state) => {
    body.setClasped(state.friends.isClasped)
  },
})
