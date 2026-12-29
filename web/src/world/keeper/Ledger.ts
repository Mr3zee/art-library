import { BufferAttribute, BufferGeometry, Color, Group, Matrix4, Mesh, Vector2, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { createSolidMaterial } from '../materials/solidMaterial.ts'
import { playSound } from '../../sound/player.ts'
import { smooth } from '../books/pose.ts'
import { TurningLeaf } from '../friends/TurningLeaf.ts'
import type { Side } from '../friends/bookPlan.ts'
import type { Point } from '../papers/cutOut.ts'
import type { LiveForm } from '../objects/LiveForm.ts'
import { BoundBook, type Project, type SidePlace } from '../objects/BoundBook.ts'
import { Handled } from '../objects/handled.ts'
import { blockOf, buildLabel, buildShut, PageStack } from '../objects/bookForms.ts'
import { joinNamed } from '../joinPieces.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { buildHolder, labelPaper, paperInFrame } from '../objects/labelForm.ts'
import { createPaper } from '../objects/paperSheet.ts'
import { at } from '../objects/parts.ts'
import type { PaperText, TextSheet } from '../objects/TextSheet.ts'
import { BEFORE_DESK } from '../deskPlan.ts'
import { SOLID } from '../solidMarks.ts'
import { buildStand, buildStandShade, LEDGER_BOOK, LIP, onSlope, STAND, TITLE_MM } from './ledgerForm.ts'
import { COVER, LEDGER, planLedger } from './ledgerPlan.ts'
import { poseInHand, poseOnStand, poseOnWay, type RoomView } from './ledgerWay.ts'
import { buildBlanks, buildRack, buildRackShade, buildStampFoot, buildWaxStick, RACK } from './rackForm.ts'
import { buildCardBlock, LIBRARY_CARD } from './libraryCardForm.ts'
import { buildSignArm, buildSignShade, SIGN } from './signForm.ts'
import { buildBoxBrass, buildBoxShade, buildBoxWood } from './box/boxForm.ts'
import { BOX } from './box/boxPlan.ts'
import { buildCabinetBrass, buildCabinetShade, buildCabinetWood } from './cabinet/cabinetForm.ts'
import { CABINET } from './cabinet/cabinetPlan.ts'
import { buildLedgerFace, buildLedgerWax, leafOfLedger, type LedgerFaces, type Rise } from './papers/ledgerFaces.ts'
import { Letters } from './papers/Letters.ts'
import { ledgerTitle } from './words.ts'

/** The part of the pages that are blank leaves before the first strip, and after the last one. They cover the joint of the cloth at the fold. */
const BLANK_LEAVES = 0.12
/** The pages of the shut book go down so far at the fold, in millimeters. In the middle of the joint, that is a third of it, so they are below the cloth of the groove. */
const AT_JOINT = 4
/** The strips below a deleted one move up. */
const RISE = { duration: (tokens['motion.turn'] / 1000) * 1.2, bounce: 0 }
const WAY = { duration: (tokens['motion.turn'] / 1000) * 1.35, bounce: 0 }

/** What the words of the ledger need from it. */
export interface LedgerListener {
  onPlace: (places: Record<Side, SidePlace>, isStill: boolean) => void
  /** The two pages lie open in front of the reader. */
  onOpen: () => void
  /** The closed ledger lies on its stand again. */
  onHome: () => void
}

/**
 * The ledger "Readers" at the keeper's side. On its stand, all of its papers are one mesh, so it needs only a few drawings. On its way to the hand, the
 * book has its own papers, and the slip stays in the holder of the stand.
 */
export class Ledger {
  readonly group = new Group()
  /** The closed book. The lower end of its fold is the origin, and its back is the plane Z = 0. */
  private readonly book = new Group()
  /** From 0 on the stand to 1 in the hand. */
  private readonly way = new Handled(0, 0.0004, WAY, 0.02)
  /** How much of the light of the pages in the hand the ledger has, from 0 on the stand to 1. */
  private readonly setLight: (share: number) => void
  private readonly cloth: ReturnType<typeof createSolidMaterial>
  private readonly paper: SharedMaterials['deskLabel']
  /** The block of the pages in the book. */
  private readonly block: BufferGeometry
  /** All papers of the ledger on its stand: the pages, the title on the cover, and the slip in the holder. */
  private readonly together: Mesh
  /** The same papers while the book is away from the stand. */
  private readonly apart: { book: Mesh; slip: Mesh }
  private readonly cover: Mesh
  /** The boards and the pages of the open book. The closed book has one mesh for its cloth and one for its papers. */
  private readonly bound: BoundBook
  /** The paper of the pages and of the strips, with the light of the ledger. A strip in the hand has it too, so it doesn't change its color. */
  readonly leafPaper: ReturnType<typeof createSolidMaterial>
  private readonly title: Mesh
  /** The paper of an envelope in the hand. */
  readonly envelopePaper: ReturnType<typeof createSolidMaterial>
  /** The red wax for an envelope in the hand, in the light of the ledger. */
  readonly waxInHand: ReturnType<typeof createSolidMaterial>
  /** The red wax for the envelopes. */
  private readonly wax: ReturnType<typeof createSolidMaterial>
  private isWanted = false
  /** The cover opens only on pages that are there. */
  private hasPages = false
  private hasOpened = false
  private listener: LedgerListener | null = null
  /** The sealed envelopes behind the strips. */
  readonly letters = new Letters()
  /** The strips, the envelopes, and the seals on the two pages that lie. */
  private lying: readonly LiveForm[] = []
  private rising: { rise: Rise; way: Handled; onRise: (value: number) => void; onDone: () => void } | null = null
  /** The outlines of the strip in the hand on the window. The words of the pages have holes there. */
  private covered: readonly (readonly Point[])[] = []
  private rubber: readonly Point[] | null = null
  private readonly project: Project
  private readonly meshes: readonly Mesh[]

  /** @param project the place of a point of the room on the window */
  constructor(project: Project, { deskWood, deskBrass, footShade, surfaces, recipes, createBookLight }: Pick<SharedMaterials, 'deskWood' | 'deskBrass' | 'footShade' | 'surfaces' | 'recipes' | 'createBookLight'>) {
    this.project = project
    const { uniforms, setShare } = createBookLight()
    this.setLight = setShare
    // On its stand, it has the light of the desk.
    const night = { ...uniforms, uOwnLight: { value: 1 } }
    this.cloth = createSolidMaterial(
      { color: new Color(tokens['color.ribbon.postponed']).multiplyScalar(0.5), roughness: tokens['material.cloth.roughness'], normalMap: surfaces.cloth.normal, normalScale: new Vector2(0.3, 0.3) },
      { detail: surfaces.cloth.detail, tile: surfaces.cloth.tile, night },
    )
    this.paper = recipes.paper(undefined, true, night)
    const { cloth, casters } = buildShut(LEDGER_BOOK)
    for (const caster of casters) caster.dispose()
    const pages = new PageStack(LEDGER_BOOK, false)
    pages.set(blockOf(LEDGER_BOOK), 0, AT_JOINT, null)
    this.block = pages.geometry.translate(0, 0, LEDGER.board)
    this.together = new Mesh(new BufferGeometry(), this.paper)
    this.apart = { book: new Mesh(new BufferGeometry(), this.paper), slip: new Mesh(new BufferGeometry(), this.paper) }
    this.cover = new Mesh(cloth, this.cloth)
    // The same paper as the one of the closed book. Nothing is printed on it, so it has no picture.
    this.leafPaper = createSolidMaterial(
      { color: tokens['color.paper.base'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night },
    )
    this.envelopePaper = createSolidMaterial(
      { color: new Color(tokens['color.paper.base']).lerp(new Color(tokens['color.paper.light']), 0.35), roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night },
    )
    const red = new Color(tokens['color.ink.stamp']).multiplyScalar(0.55)
    // The same shader as the one of the pages.
    this.waxInHand = createSolidMaterial({ color: red, roughness: 0.42, normalMap: surfaces.paper.normal, normalScale: new Vector2(0.08, 0.08) }, { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night })
    this.wax = createSolidMaterial({ color: red, roughness: 0.5 }, { isOnDesk: true })
    this.bound = new BoundBook(LEDGER_BOOK, { cloth: this.cloth, paper: this.leafPaper, wax: this.waxInHand })
    this.title = new Mesh(new BufferGeometry(), this.paper)
    this.bound.cover.add(this.title)
    const [stand, holder] = [new Mesh(together({ 'ledger stand': buildStand(), 'envelope rack': buildRack(), 'card block': buildCardBlock(), 'signal box': buildBoxWood(), 'key cabinet': buildCabinetWood() }), deskWood), new Mesh(together({ 'ledger stand': buildHolder().applyMatrix4(HOLDER), 'envelope rack': buildStampFoot(), 'sign arm': buildSignArm(), 'signal box': buildBoxBrass(), 'key cabinet': buildCabinetBrass() }), deskBrass)]
    const stick = new Mesh(buildWaxStick().applyMatrix4(BESIDE), this.wax)
    const solids = [stand, holder, this.cover, this.together, this.apart.book, this.apart.slip, stick]
    for (const mesh of solids) mesh.userData[SOLID] = true
    this.meshes = [...solids, new Mesh(together({ 'ledger stand': buildStandShade(), 'envelope rack': buildRackShade(), 'sign arm': buildSignShade(), 'signal box': buildBoxShade(), 'key cabinet': buildCabinetShade() }), footShade)]
    this.book.add(this.cover, this.apart.book, this.bound.group)
    this.group.add(...this.meshes.filter((mesh) => mesh.parent === null), this.book)
    this.group.position.set(STAND.x, 0, STAND.front)
    this.rest()
  }

  listen(listener: LedgerListener): () => void {
    this.listener = listener
    return () => {
      if (this.listener === listener) this.listener = null
    }
  }

  get isHome(): boolean {
    return !this.isWanted && this.way.value === 0
  }

  /** Another turn waits for this one. */
  hurry(isHurried: boolean) {
    this.bound.hurry(isHurried)
  }

  /** The hand takes the ledger, or puts it back. */
  setInHand(isInHand: boolean) {
    this.isWanted = isInHand
  }

  /**
   * @param faces the strips on the two pages that lie, and on the leaf between them. `front` and `back` are `null` when no leaf turns.
   * @param share the part of the pages at the left side
   */
  setPages(faces: LedgerFaces, share: number) {
    const { left, right, front, back } = faces
    const building = { isDone: false }
    const leaf = front || back ? new TurningLeaf(LEDGER_BOOK, leafOfLedger(faces, building), this.leafPaper, this.waxInHand) : null
    building.isDone = true
    const forms = { left: left && buildLedgerFace(left), right: right && buildLedgerFace(right) }
    const seals = { left: left && buildLedgerWax(left), right: right && buildLedgerWax(right) }
    this.lying = [forms.left, forms.right, seals.left, seals.right].filter((form) => form !== null)
    this.bound.setPages(forms, leaf, withBlankLeaves(share), seals)
    this.hasPages = true
  }

  /** Turns the leaf of `setPages`. @param isForward from the right side to the left one */
  turnLeaf(isForward: boolean, share: number, onTurned: () => void) {
    this.bound.turnLeaf(isForward, withBlankLeaves(share), onTurned)
    playSound('paper')
  }

  /**
   * The strips of `setPages` with this `rise` move up.
   *
   * @param onRise called in each frame, for the words
   */
  rise(rise: Rise, onRise: (value: number) => void, onDone: () => void) {
    const way = new Handled(0, 0.002, RISE, 0.05)
    way.aim(1)
    this.rising = { rise, way, onRise, onDone }
    playSound('paper')
  }

  setCovered(outlines: readonly (readonly Point[])[]) {
    this.covered = outlines
  }

  /** The rubber works on a strip in the hand. @param outline `null` when it is away */
  setRubber(outline: readonly Point[] | null) {
    this.rubber = outline
  }

  private stepRise(seconds: number) {
    const { rising } = this
    if (!rising) return
    const isMoving = rising.way.step(seconds)
    rising.rise.value = rising.way.value
    for (const form of this.lying) form.update()
    rising.onRise(rising.way.value)
    if (isMoving) return
    this.rising = null
    rising.onDone()
  }

  get isMoving(): boolean {
    if (this.rising || this.letters.isMoving) return true
    const goal = Number(this.isWanted)
    return this.way.value !== goal || this.bound.opened.value !== Number(this.isWanted && this.hasPages) || !this.way.isAtRest || !this.bound.opened.isAtRest || this.bound.isTurning
  }

  /** The book comes to the hand first, and then it opens. It closes before it goes back, and a leaf on its way lies down before that. */
  step(seconds: number) {
    const { way, bound, isWanted } = this
    const { opened } = bound
    bound.stepTurn(seconds, !isWanted)
    this.stepRise(seconds)
    if (this.letters.step(seconds)) for (const form of this.lying) form.update()
    if (isWanted) {
      if (way.target === 0) {
        way.aim(1)
        playSound('slide-out', { weight: 0.2 })
      }
      if (this.hasPages && way.value > 0.93 && opened.target === 0) {
        opened.aim(1)
        playSound('open', { weight: 0.2 })
      }
    } else if (!bound.isTurning) {
      if (opened.target === 1) opened.aim(0)
      if (opened.value < 0.02 && way.target === 1) {
        way.aim(0)
        playSound('put-back', { weight: 0.2, delay: WAY.duration * 0.8 })
      }
    }
    const wasAway = way.value > 0
    way.step(seconds)
    opened.step(seconds)
    if (opened.value === 1 && isWanted && !this.hasOpened) {
      this.hasOpened = true
      this.listener?.onOpen()
    }
    if (!isWanted) this.hasOpened = false
    if (wasAway && this.isHome) this.listener?.onHome()
  }

  /** Brings the book to its place between the stand and the hand. @param desk the middle of the desk top in the room */
  place(view: RoomView, desk: { x: number; y: number; z: number }) {
    const { value } = this.way
    if (value === 0) {
      this.rest()
      return
    }
    this.setTogether(false)
    this.setLight(smooth(0, 0.8, value))
    const { bound } = this
    const { isShut, left, plane } = bound.opening
    this.cover.visible = this.apart.book.visible = isShut
    bound.group.visible = !isShut
    if (!isShut) {
      bound.place()
      this.title.position.z = left + LEDGER.board
    }
    const window = { width: innerWidth, height: innerHeight }
    const pose = poseOnWay(value, poseOnStand(desk), poseInHand(planLedger(window.width, window.height), view, window, desk.z, bound.opened.value, plane))
    // The keeper's side goes along with the desk, and the pose is a place in the room.
    this.book.position.set(pose.x - desk.x - STAND.x, pose.y - desk.y, pose.z - desk.z - STAND.front)
    this.book.rotation.x = pose.tilt
    this.book.scale.setScalar(pose.size)
    this.book.updateWorldMatrix(true, true)
    this.listener?.onPlace(bound.sides(this.project, this.covered, this.rubber), this.hasOpened && !this.isMoving)
  }

  /** The depth of the open pages in the room. */
  get pageDepth(): number {
    const { bound, book } = this
    return this.depth + book.position.z + bound.opening.plane * book.scale.x
  }

  /** The corners of the closed book on its stand, in millimeters of the desk top. */
  readonly corners = [0, COVER].flatMap((x) => [0, LEDGER.height].flatMap((y) => [0, LEDGER.thickness].map((z) => new Vector3(x, y, z).applyMatrix4(inBook(0, 0, 0)).add(new Vector3(STAND.x, 0, STAND.front)))))

  /** A paper at this depth of the room is in front of all things on the desk. */
  get depthBeforeDesk(): number {
    return this.depth - STAND.front + BEFORE_DESK
  }

  /** The depth of the front of the stand in the room. */
  private get depth(): number {
    return this.group.position.z + (this.group.parent?.position.z ?? 0)
  }

  private rest() {
    this.setTogether(true)
    this.setLight(0)
    this.cover.visible = true
    this.bound.group.visible = false
    inBook(0, 0, 0).decompose(this.book.position, this.book.quaternion, this.book.scale)
  }

  private setTogether(isTogether: boolean) {
    this.together.visible = isTogether
    this.apart.book.visible = this.apart.slip.visible = !isTogether
  }

  /** The title on the cover, and the slip in the holder of the stand. */
  get texts(): PaperText[] {
    const { label: { width, height } } = LEDGER_BOOK
    const text = ledgerTitle()
    return [{ text, width, height, size: TITLE_MM, font: 'font.typewriter', lines: 1 }, { text, ...labelPaper(), size: tokens['size.label-text'], font: 'font.label', lines: 1 }]
  }

  /** @param picture has `texts` at its start */
  setPicture(picture: TextSheet) {
    const { label } = LEDGER_BOOK
    const slip = labelPaper()
    this.paper.map = picture.texture
    this.paper.needsUpdate = true
    // On the board. The closed book has it above all pages.
    const parts = [createPaper(label.width, label.height, picture.rectOf(0)), buildLabel(label)].map((part) => part.translate(label.x, LEDGER.height - label.top, label.thick))
    const title = joinGeometries(parts)
    const onBook = title.clone().translate(0, 0, LEDGER.thickness)
    const ofBook = joinGeometries([this.block, onBook])
    onBook.dispose()
    const ofStand = withPicture(paperInFrame(slip.width, slip.height), picture.rectOf(1)).applyMatrix4(HOLDER).translate(0, 0, 0.8)
    const onDesk = together({ 'ledger stand': ofStand, 'envelope rack': buildBlanks() })
    for (const part of parts) part.dispose()
    const onStand = ofBook.clone().applyMatrix4(inBook(0, 0, 0))
    for (const [mesh, geometry] of [[this.together, joinGeometries([onStand, onDesk])], [this.apart.book, ofBook], [this.apart.slip, onDesk], [this.title, title]] as const) {
      mesh.geometry.dispose()
      mesh.geometry = geometry
    }
    onStand.dispose()
  }

  dispose() {
    this.cloth.dispose()
    this.paper.dispose()
    this.leafPaper.dispose()
    this.wax.dispose()
    this.block.dispose()
    for (const mesh of this.meshes) mesh.geometry.dispose()
    this.bound.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

const withBlankLeaves = (share: number) => BLANK_LEAVES + (1 - 2 * BLANK_LEAVES) * share

/** The place of the label holder on the lip of the stand. */
const HOLDER = at(0, LIP.middle, LIP.face)

/** The place of the rack with the blank envelopes, as the stand sees it. */
const BESIDE = at(RACK.x - STAND.x, 0, RACK.front - STAND.front)

/** The places of the things that share the meshes of the stand, as the stand sees them. */
const PLACES = {
  'ledger stand': at(0, 0, 0),
  'envelope rack': BESIDE,
  'sign arm': at(SIGN.x - STAND.x, 0, SIGN.z - STAND.front),
  'card block': at(LIBRARY_CARD.x - STAND.x, 0, LIBRARY_CARD.z - STAND.front),
  'signal box': at(BOX.x - STAND.x, 0, BOX.z - STAND.front),
  'key cabinet': at(CABINET.x - STAND.x, 0, CABINET.z - STAND.front),
} as const
type Fixed = keyof typeof PLACES

/** The things of one material that never move are one mesh, so they need no drawings of their own. This moves all parts to their places and disposes them. */
function together(things: Partial<Record<Fixed, BufferGeometry>>): BufferGeometry {
  const parts = (Object.entries(things) as [Fixed, BufferGeometry][]).map(([name, geometry]) => ({ name, geometry: geometry.applyMatrix4(PLACES[name]) }))
  const whole = joinNamed(parts)
  for (const { geometry } of parts) geometry.dispose()
  return whole
}

/** The place of a point of the closed book on the stand. The lower end of the fold is the origin of the book. */
const inBook = (x: number, y: number, z: number): Matrix4 => onSlope().multiply(at(x - COVER / 2, y, z))

/** All points of the geometry show their place in one part of the picture. */
function withPicture(geometry: BufferGeometry, rect: readonly [number, number, number, number]): BufferGeometry {
  const { count } = geometry.getAttribute('position')
  return geometry.setAttribute('pictureRect', new BufferAttribute(Float32Array.from({ length: count * 4 }, (_, index) => rect[index % 4 as 0]), 4))
}
