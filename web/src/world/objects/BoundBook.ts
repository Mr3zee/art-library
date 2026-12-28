import { Group, Mesh, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { smooth } from '../books/pose.ts'
import type { Side } from '../friends/bookPlan.ts'
import { isFront, type Quad } from '../friends/quad.ts'
import type { TurningLeaf } from '../friends/TurningLeaf.ts'
import { outlineOf, type Point } from '../papers/cutOut.ts'
import { SOLID } from '../solidMarks.ts'
import { blockOf, buildBoards, foldDepth, PageStack, Spine, type BookSize } from './bookForms.ts'
import { Handled } from './handled.ts'
import type { LiveForm } from './LiveForm.ts'

const OPEN_ANGLE = Math.PI
const COVER = { duration: (tokens['motion.open'] / 1000) * 0.75, bounce: 0 }
const TURN = { duration: (tokens['motion.turn'] / 1000) * 0.72, bounce: 0 }
/** The next turn waits for this one, so this one plays faster. */
const HURRY = 2.2
/** The leaf that turns lies so far above the page below it, in front of the cards there. */
const LEAF_MM = 0.45
const ENDPAPER_MM = 0.3
/** The part of their height that papers have below a leaf. */
const PRESSED = 0.12

const mix = (from: number, to: number, share: number) => from + (to - from) * share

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

export type PageSide = 'left' | 'right'
export type Project = (x: number, y: number, z: number) => Point

/** Where the parts of the book are now, for the things that a book has besides its boards and pages. */
export interface Opening {
  isShut: boolean
  /** The thickness of the pages on the cover. */
  left: number
  /** The plane of the pages above the back of the book. */
  plane: number
}

/**
 * The parts of a bound book that opens: its boards, its spine, its pages, and the leaf that turns. The cover takes the pages of the left side with it, so
 * the closed book has always the same thickness. The owner of the book brings it to its place, and it has the form for the shut book.
 */
export class BoundBook {
  /** The lower end of the fold is the origin, and the back of the book is the plane Z = 0. */
  readonly group = new Group()
  /** It turns around the fold, in the plane of the pages. */
  readonly cover = new Group()
  readonly opened = new Handled(0, 0.0004, COVER, 0.05)
  private readonly size: BookSize
  private readonly paper: MeshStandardMaterial
  private readonly wax: MeshStandardMaterial | null
  private readonly back: Mesh
  private readonly board: Mesh
  private readonly spine: Spine
  private readonly spineMesh: Mesh
  private readonly pages: Record<PageSide, PageStack>
  private readonly stacks: Record<PageSide, Mesh>
  private leaf: TurningLeaf | null = null
  /** The left page lies on its back in a closed book. */
  private readonly holders: Record<PageSide, Group>
  private readonly faces: Record<PageSide, { mesh: Mesh; form: LiveForm }[]> = { left: [], right: [] }
  private readonly turn = new Handled(0, 0.0006, TURN, 0.07)
  private onTurned: (() => void) | null = null
  private isHurried = false
  /** The part of the pages at the left side, before and after the turn. */
  private share = { from: 0, to: 0 }

  constructor(size: BookSize, { cloth, paper, wax = null }: { cloth: MeshStandardMaterial; paper: MeshStandardMaterial; wax?: MeshStandardMaterial | null }) {
    this.size = size
    this.paper = paper
    this.wax = wax
    const boards = buildBoards(size)
    this.board = new Mesh(boards.front, cloth)
    this.back = new Mesh(boards.back, cloth)
    this.spine = new Spine(size)
    this.spineMesh = new Mesh(this.spine.geometry, cloth)
    this.pages = { left: new PageStack(size, true), right: new PageStack(size, false) }
    this.stacks = { left: new Mesh(this.pages.left.geometry, paper), right: new Mesh(this.pages.right.geometry, paper) }
    this.holders = { left: new Group(), right: new Group() }
    this.holders.left.rotation.y = Math.PI
    this.cover.add(this.board, this.stacks.left, this.holders.left)
    this.group.add(this.back, this.spineMesh, this.stacks.right, this.cover, this.holders.right)
    this.stacks.right.userData[SOLID] = true
  }

  get isTurning(): boolean {
    return this.onTurned !== null
  }

  /**
   * @param faces the cards and the tabs of the two pages that lie. The book disposes them, and the leaf too.
   * @param leaf the leaf that turns, or `null` when no leaf turns. Its script loads with the pages, so the first view doesn't wait for it.
   * @param share the part of the pages at the left side
   * @param seals the wax on the papers of the two pages
   */
  setPages(faces: Readonly<Record<PageSide, LiveForm | null>>, leaf: TurningLeaf | null, share: number, seals: Readonly<Record<PageSide, LiveForm | null>> = { left: null, right: null }) {
    for (const side of ['left', 'right'] as const) this.setFace(side, [[faces[side], this.paper], [seals[side], this.wax]])
    this.leaf?.dispose()
    this.leaf = leaf
    if (leaf) this.group.add(leaf.mesh)
    if (this.onTurned === null) this.share = { from: share, to: share }
  }

  private setFace(side: PageSide, forms: readonly (readonly [LiveForm | null, MeshStandardMaterial | null])[]) {
    for (const { form, mesh } of this.faces[side]) {
      form.dispose()
      mesh.removeFromParent()
    }
    this.faces[side] = forms.flatMap(([form, material]) => (form && material ? [{ form, mesh: this.addFace(side, form, material) }] : []))
  }

  private addFace(side: PageSide, form: LiveForm, material: MeshStandardMaterial): Mesh {
    const mesh = new Mesh(form.geometry, material)
    // The papers are so near to their page that a shadow map draws dashes along their edges. Their shadows are a part of their form, see `shade`.
    mesh.receiveShadow = true
    mesh.userData[SOLID] = true
    this.holders[side].add(mesh)
    return mesh
  }

  /** Turns the leaf of `setPages`. @param isForward from the right side to the left one */
  turnLeaf(isForward: boolean, share: number, onTurned: () => void) {
    this.onTurned = onTurned
    this.share = { from: this.share.to, to: share }
    this.turn.jump(isForward ? 0 : 1)
    this.turn.aim(isForward ? 1 : 0)
  }

  /** Another turn waits for this one. */
  hurry(isHurried: boolean) {
    this.isHurried = isHurried
  }

  /** Moves the leaf. @param isClosing the book waits for the leaf before it closes */
  stepTurn(seconds: number, isClosing: boolean) {
    const isTurning = this.turn.step(seconds * (this.isHurried || isClosing ? HURRY : 1))
    if (isTurning || !this.onTurned) return
    const { onTurned } = this
    this.onTurned = null
    this.share.from = this.share.to
    onTurned()
  }

  /** The parts at this moment. The inner side of the cover has a sheet of paper. The shut book has all pages in one block. */
  get opening(): Opening {
    const block = blockOf(this.size)
    const isShut = this.opened.value === 0
    const left = isShut ? 0 : Math.max(ENDPAPER_MM, block * mix(this.share.from, this.share.to, this.turnedShare))
    return { isShut, left, plane: this.size.board + Math.max(ENDPAPER_MM, block - left) }
  }

  /** Brings the parts to their places in the book. */
  place() {
    const { cover, leaf, pages, size } = this
    const opened = this.opened.value
    const { isShut, left, plane } = this.opening
    const right = plane - size.board
    const angle = OPEN_ANGLE * opened
    const depth = foldDepth(size, left, right, opened)
    this.stacks.right.position.z = size.board
    leaf?.mesh.position.setZ(plane + LEAF_MM)
    leaf?.place(this.turn.value, depth)
    const light = this.lightOn(angle)
    pages.right.set(right, opened, depth, light.right)
    pages.left.set(Math.max(0.01, left), opened, depth, light.left)
    // The leaf that lies on a page presses its cards and its pocket flat, so they don't come through it.
    const turned = this.onTurned === null ? null : this.turn.value
    const high = { right: turned === null ? 1 : mix(PRESSED, 1, smooth(0.12, 0.4, turned)), left: turned === null ? 1 : mix(1, PRESSED, smooth(0.6, 0.88, turned)) }
    for (const side of ['left', 'right'] as const) {
      for (const { form, mesh } of this.faces[side]) {
        form.dim(light[side])
        mesh.scale.setZ(high[side])
      }
    }
    this.board.position.z = left
    cover.position.z = plane
    cover.rotation.y = -angle
    this.holders.right.position.z = plane
    if (!isShut) this.spine.set(plane, left, angle)
    // The shut book throws the shadow of its pages too.
    this.stacks.right.castShadow = !isShut
    for (const part of [this.back, this.board, this.spineMesh, this.stacks.left, ...Object.values(this.holders)]) part.visible = !isShut
    if (leaf) leaf.mesh.visible = !isShut
  }

  /** The shadow of the leaf that turns, and the one of the cover while it opens, on the two pages. */
  private lightOn(cover: number): Record<PageSide, ((x: number) => number) | null> {
    const { leaf, size: { coverWidth } } = this
    if (this.onTurned === null && this.opened.value === 1) return { left: null, right: null }
    const turning = leaf && this.onTurned ? [leaf.tip] : []
    const lid = this.opened.value < 1 ? [{ x: coverWidth * Math.cos(cover), z: coverWidth * Math.sin(cover) }] : []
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
  private quadOf(project: Project, holder: Group, isLeftHand: boolean): Quad {
    const { width, height } = this.size
    const [from, to] = isLeftHand ? [-width, 0] : [0, width]
    const seen = (x: number, y: number) => this.seen(project, holder, x, y)
    return [seen(from, height), seen(to, height), seen(from, 0), seen(to, 0)]
  }

  private seen(project: Project, holder: Group, x: number, y: number, z = 0): Point {
    const point = holder.localToWorld(this.corner.set(x, y, z))
    return project(point.x, point.y, point.z)
  }

  /** The outline of the cover on the window. A board that stands up shows its edge too, so all of its corners count. */
  private lid(project: Project): Point[] {
    const { cover, board, size } = this
    const [low, high] = [-size.over, size.height + size.over]
    return outlineOf([0, board.position.z + size.board].flatMap((z) => [0, size.coverWidth].flatMap((x) => [this.seen(project, cover, x, low, z), this.seen(project, cover, x, high, z)])))
  }

  /** The strips of a side of the leaf that turns, from the left edge of its page to the right one. */
  private stripsOf(project: Project, leaf: TurningLeaf, isBack: boolean): Quad[] {
    const seams = leaf.seams(isBack).map(({ x, z }) => {
      const at = (y: number) => {
        const point = leaf.mesh.localToWorld(this.corner.set(x, y, z))
        return project(point.x, point.y, point.z)
      }
      return [at(this.size.height), at(0)] as const
    })
    if (isBack) seams.reverse()
    return seams.slice(1).flatMap((to, index): Quad[] => {
      const from = seams[index]
      return from ? [[from[0], to[0], from[1], to[1]]] : []
    })
  }

  /**
   * Where the pages are on the window, for their words.
   *
   * @param covered the outlines of the things in front of the book
   * @param rubber the outline of the rubber, or `null` when it is away
   */
  sides(project: Project, covered: readonly (readonly Point[])[], rubber: readonly Point[] | null): Record<Side, SidePlace> {
    const { holders } = this
    const quads = { left: this.quadOf(project, holders.left, true), right: this.quadOf(project, holders.right, false) }
    const isOpening = this.opened.value > 0.001
    const turning = this.onTurned === null ? null : this.leaf
    const strips = { front: turning ? this.stripsOf(project, turning, false) : [], back: turning ? this.stripsOf(project, turning, true) : [] }
    const leaf = turning ? [outlineOf(strips.front.flat())] : []
    // The cover is over the right page until it stands up.
    const lid = this.opened.value < 1 ? [this.lid(project)] : []
    return {
      left: { quad: quads.left, isVisible: isOpening && isFront(quads.left), holes: [...leaf, ...covered], rubber },
      right: { quad: quads.right, isVisible: isOpening, holes: [...lid, ...leaf, ...covered], rubber },
      front: { quad: strips.front[0] ?? quads.right, strips: strips.front, isVisible: isOpening && strips.front.some(isFront), holes: [...lid, ...covered], rubber: null },
      back: { quad: strips.back[0] ?? quads.left, strips: strips.back, isVisible: isOpening && strips.back.some(isFront), holes: covered, rubber: null },
    }
  }
}

/** The part of the light on a page. @param away from the edge of the sheet above it. @param high how far this edge is above the page */
const lightBeside = (away: number, high: number) => 1 - (0.5 - 0.0045 * high) * (1 - smooth(0, 1, away / (5 + high * 0.5)))
