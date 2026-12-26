import { Box3, CylinderGeometry, Group, LatheGeometry, Matrix4, Mesh, PlaneGeometry, PointLight, Vector3, type BufferGeometry, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t, type PlainName } from '../../texts/texts.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { DESK, LOOK_DOWN, type DeskPlan } from '../deskPlan.ts'
import { SOLID } from '../solids.ts'
import { Spring, type Motor } from '../springs.ts'
import { CARD, CARDS, DeskCards, roundedSheet, smooth, type CardName, type CardsState } from './DeskCards.ts'
import { DeskWalk } from './DeskWalk.ts'
import { engrave, type Engraving } from './engraving.ts'
import { feltCap } from './feltCap.ts'
import { addFrame, addKnob, addScrew, at, facing, points } from './parts.ts'
import { createPaper } from './paperSheet.ts'
import { defineObject, type Body, type GrabPoint, type Hotspot, type RoomItem } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet, widthFor } from './TextSheet.ts'

/** The desk goes on beyond a very wide window, also while the reader is at the keeper's side at its left. */
const LEFT = -1800
const RIGHT = 1500
const TOP = 12
/** A half of the slot in the desk top, and the brass around it. The slot has space for two cards. */
const SLOT = { width: 103, depth: 4.6, rim: 6 }
const LIST = { ...DESK.list, thickness: 0.8, corner: 1.5, lean: 0.14, roll: 0.012 }
/** The desk top starts so far from the reader that nothing of the room is behind it. */
const APRON = { z: 182, depth: 12, bottom: -64 }
const DRAWER = DESK.drawer
/** The felt lies on a second floor, so the front board doesn't hide the things on it. */
const FELT = -42
/** The things in the drawer. */
const BELL = { x: -118, z: 110, radius: 19, size: 0.85 }
const CAP = { x: -66, lift: 24 }
/** The slide: a dark block with a sloped plate at its front. */
const SLIDE = { ...DESK.slide, width: DESK.slide.right - DESK.slide.left, height: 13.6, plate: 15, slope: 0.46 }
/** The three places of the knob: calm, as the device, and lively. */
export const NOTCHES = [2, 57, 112] as const
const LABEL = DESK.label
/** A long text gets a wider label, up to this width. */
const LABEL_WIDEST = 200
/** The drawer is so far out that the desk top isn't above the bell. */
const OUT = 0.9
const GRAIN = 2.1
/** The light of the desk comes from a lamp behind the reader. */
const LIGHT = { x: -210, y: 430, z: 560, power: 4.4, reach: 1300 }

/** Where a paper of the desk is on the window. */
export interface PaperPlace {
  /** The middle of the paper in CSS pixels. */
  x: number
  y: number
  /** One millimeter of the paper to the right, and one millimeter down, in CSS pixels. */
  right: readonly [number, number]
  down: readonly [number, number]
  /** The hidden parts at the upper and at the lower edge, in millimeters. */
  hiddenTop: number
  hiddenBottom: number
}

export type PaperName = CardName | 'list'
type Project = (x: number, y: number, z: number) => { x: number; y: number; scale: number }

/** A thing on the desk top that comes and goes through the card slot. The desk doesn't know what it is. */
export interface DeskGuest {
  /** It is in the slot, or it waits to go in. No card comes up then. */
  readonly needsSlot: boolean
  /** It doesn't stand on the desk top, so the desk can move below it. */
  readonly isLifted: boolean
  readonly isMoving: boolean
  /** The desk calls it first in each step of its motion. */
  step: (seconds: number) => void
  /** The desk calls it last in each step, when everything has its new place. */
  show: () => void
}

/** The front desk with the cards, and its drawer with the switches of the room. */
interface DeskParts {
  materials: SharedMaterials
  motor: Motor
}

export class DeskObject implements Body {
  readonly group = new Group()
  onMove: () => void = () => undefined
  /** The engine sets it. */
  project: Project = () => ({ x: 0, y: 0, scale: 1 })
  readonly cards: DeskCards
  readonly walk = new DeskWalk()
  /** The engine sets it. The camera goes a small part of the walk. */
  onWalk: (x: number) => void = () => undefined
  private guest: DeskGuest | null = null
  /** The back edge of the desk on the window, or `null` while the desk is below it. */
  edge: number | null = null
  /** Everything except the light: a scene with another number of lights would compile its materials again. */
  private readonly furniture = new Group()
  private readonly drawer = new Group()
  private readonly cap: Mesh
  private readonly capShade: Mesh
  private readonly knob = new Group()
  private readonly list: Mesh
  private readonly light: PointLight
  private readonly drawerShade: Mesh
  /** What the closed drawer hides. */
  private readonly inside = new Group()
  private readonly materials: SharedMaterials
  /** The label of the drawer, and the words on the plate of the slide. */
  private printed: Mesh[] = []
  private sheet: TextSheet | null = null
  /** For the tests: the words on the plate of the slide. */
  plate: Engraving | null = null
  private readonly motor: Motor
  private readonly slide = new Spring(0, 0.0006, tokens['motion.travel'])
  /** 0: the felt cap lies beside the bell, and 1: it is on the bell. */
  private readonly cover = new Spring(0, 0.001, { duration: tokens['motion.settle'].duration, bounce: 0 })
  private readonly notch = new Spring(NOTCHES[1], 0.02, tokens['motion.pull'])
  private readonly glow = new Spring(0, 0.004, { duration: tokens['motion.light'] / 1000, bounce: 0 })
  private readonly listeners = new Map<PaperName, (place: PaperPlace) => void>()

  constructor({ materials, motor }: DeskParts) {
    this.motor = motor
    this.materials = materials
    const wood = new SolidBuilder()
    const brass = new SolidBuilder()
    const width = RIGHT - LEFT
    wood.block({ x: LEFT, y: -TOP, z: DESK.back, width, height: TOP, depth: -DESK.back - SLOT.depth, bevel: 1.6, grain: 'x', seed: 811 })
    wood.block({ x: LEFT, y: -TOP, z: SLOT.depth, width, height: TOP, depth: DESK.front - SLOT.depth, bevel: 2.4, grain: 'x', seed: 823 })
    // The slot is open. Beside it, a strip of brass closes the space between the two boards.
    for (const [from, to] of [[LEFT, -SLOT.width], [SLOT.width, RIGHT]] as const) brass.block({ x: from, y: -TOP, z: -SLOT.depth, width: to - from, height: TOP, depth: 2 * SLOT.depth, bevel: 0.3, grain: 'x', seed: 4 })
    for (const z of [-SLOT.depth - SLOT.rim, SLOT.depth]) brass.block({ x: -SLOT.width - 9, y: -0.2, z, width: 2 * SLOT.width + 18, height: 1.7, depth: SLOT.rim, bevel: 0.7, grain: 'x', seed: 9 })
    for (const x of [-1, 1]) for (const z of [-1, 1]) addScrewOnTop(brass, x * (SLOT.width + 4.5), 1.5, z * (SLOT.depth + SLOT.rim / 2))

    const beside = DRAWER.width / 2 + 2
    const front = { z: APRON.z, depth: APRON.depth, bevel: 1.2, grain: 'x' } as const
    for (const [from, to, seed] of [[LEFT, -beside, 831], [beside, RIGHT, 837]] as const) wood.block({ ...front, x: from, y: APRON.bottom, width: to - from, height: -TOP - APRON.bottom, seed })
    wood.block({ ...front, x: -DRAWER.width / 2 - 2, y: APRON.bottom, width: DRAWER.width + 4, height: DRAWER.bottom - 1.4 - APRON.bottom, seed: 839 })

    this.addPen(brass)
    // The desk goes down to the floor.
    wood.block({ x: LEFT, y: -460, z: APRON.z - 8, width, height: 460 + APRON.bottom, depth: APRON.depth, bevel: 1.2, grain: 'x', seed: 843, tint: 0.9 })
    // A box below the slot holds the cards, so nobody sees them through the open drawer.
    wood.block({ x: -DRAWER.width / 2 - 20, y: -170, z: SLOT.depth + 4, width: DRAWER.width + 40, height: 170 - TOP, depth: 6, bevel: 0.8, grain: 'x', seed: 845, tint: 0.3 })
    const { furniture } = this
    furniture.add(new Mesh(fineGrain(wood.build()), materials.deskWood), new Mesh(brass.build(), materials.deskBrass), this.penHolder(materials.rubber))
    // The things on the desk top throw no shadow on the room, and a guest must not go through them.
    for (const mesh of furniture.children) mesh.userData[SOLID] = true

    this.cards = new DeskCards(materials)
    furniture.add(this.cards.shades, ...CARDS.map((name) => this.cards.groups[name]))
    // The shadows of the inkwell and of the pen fall away from the light.
    furniture.add(flatShade(materials.footShade, -140, 0.2, 18, 92, 66, 0.4), flatShade(materials.footShade, -154, 0.25, 32, 50, 52))
    furniture.add(flatShade(materials.footShade, 180, 0.2, 52, 138, 26, 0.5), flatShade(materials.footShade, 177, 0.25, 57, 122, 13, 0.5))
    this.drawerShade = new Mesh(new PlaneGeometry(DRAWER.width + 30, 420).translate(0, -210, 0), materials.shade)
    this.drawerShade.position.set(4, DRAWER.top + 2, APRON.z + APRON.depth + 0.4)
    furniture.add(this.drawerShade)

    const cloth = feltCap(BELL.radius)
    this.cap = new Mesh(cloth, materials.deskFelt)
    this.capShade = flatShade(materials.footShade, CAP.x, FELT + 0.3, BELL.z - 3, 62, 56)
    this.list = new Mesh(roundedSheet(LIST), materials.deskCard)
    this.buildDrawer(materials)

    this.light = new PointLight(tokens['color.light'], 0, LIGHT.reach, 2)
    this.light.position.set(LIGHT.x, LIGHT.y, LIGHT.z)
    this.group.add(furniture, this.light)
    furniture.visible = false
    this.apply()
  }

  /** An inkwell at the left of the card. */
  private addPen(brass: SolidBuilder) {
    brass.add(new LatheGeometry(points([[0, 27], [4, 26.6], [5.4, 24.6], [5, 22.6], [9, 21.4], [12.6, 20.4], [13, 18.6], [12, 17.4]]).reverse(), 40), at(-156, 0, 34))
    // The nib and the ring of the pen that lies at the right.
    const pen = penPose()
    brass.add(new LatheGeometry(points([[0, 13], [1.2, 9], [2, 3], [2.4, 0]]).reverse(), 16), pen.clone().multiply(at(0, 46, 0)))
    brass.add(new CylinderGeometry(3, 3, 3, 24), pen.clone().multiply(at(0, 44, 0)))
  }

  private penHolder(material: MeshStandardMaterial): Mesh {
    const dark = new SolidBuilder()
    // The desk top, the brass lid, and the ring of the pen hide the ends of these two, so they are open there.
    dark.add(new LatheGeometry(points([[16, 0], [17, 1.4], [16.4, 10], [15, 15], [12, 17.6]]), 48), at(-156, 0, 34))
    dark.add(new LatheGeometry(points([[0, -50], [1.8, -49.6], [2.4, -46], [3, 10], [2.8, 43]]), 24), penPose())
    return new Mesh(dark.build(), material)
  }

  private buildDrawer(materials: SharedMaterials) {
    const { drawer } = this
    const wood = new SolidBuilder()
    const brass = new SolidBuilder()
    const { width, top, bottom, back } = DRAWER
    const left = -width / 2
    wood.block({ x: left, y: bottom, z: APRON.z + 2, width, height: top - bottom, depth: 11, bevel: 1.4, grain: 'x', seed: 851 })
    wood.block({ x: left + 7, y: bottom + 5, z: APRON.z + 10, width: width - 14, height: top - bottom - 10, depth: 5, bevel: 2.2, grain: 'x', seed: 853, tint: 1.05 })
    for (const x of [left + 2, -left - 6]) wood.block({ x, y: bottom + 1, z: back, width: 4, height: 29, depth: APRON.z + 3 - back, bevel: 0.8, grain: 'z', seed: 857, tint: 0.95 })
    wood.block({ x: left + 5, y: bottom + 1, z: back, width: width - 10, height: 29, depth: 4, bevel: 0.8, grain: 'x', seed: 859, tint: 0.9 })
    wood.block({ x: left + 5, y: bottom + 1, z: back, width: width - 10, height: 2.6, depth: APRON.z + 3 - back, bevel: 0.4, grain: 'x', seed: 861, tint: 0.85 })
    const face = APRON.z + 15
    addKnob(brass, 0, bottom + 12, face, 4.2)
    const felt = new SolidBuilder()
    felt.block({ x: left + 6, y: FELT - 1.1, z: back + 4, width: width - 12, height: 1, depth: APRON.z - back - 4, bevel: 0.2, grain: 'x', seed: 5 })

    // The bell of the desk.
    const dark = new SolidBuilder()
    dark.add(new CylinderGeometry(BELL.radius + 1, BELL.radius + 1.6, 3, 48).scale(BELL.size, 1, BELL.size), at(BELL.x, FELT + 1.5, BELL.z))
    brass.add(new LatheGeometry(points([[BELL.radius, 4], [BELL.radius + 0.7, 4.8], [BELL.radius - 0.4, 6.6], [16.6, 11], [12.4, 15], [6.6, 17.4], [2.2, 18], [2, 20], [3, 21], [2.8, 22.6], [0, 23.2]]), 56).scale(BELL.size, BELL.size, BELL.size), at(BELL.x, FELT, BELL.z))
    this.cap.position.z = BELL.z

    // The slide with three notches, and its plate.
    const { left: from, width: long, height, z } = SLIDE
    dark.block({ x: from - 3, y: FELT, z: z - 13, width: long + 6, height, depth: 20, bevel: 1.2, grain: 'x', seed: 21 })
    dark.block({ x: from - 3, y: FELT, z: z + 6, width: long + 6, height: height * 0.45, depth: 5, bevel: 0.8, grain: 'x', seed: 25 })
    const rail = FELT + height - 0.4
    brass.block({ x: from, y: rail, z: z - 11, width: long, height: 1.4, depth: 5.6, bevel: 0.4, grain: 'x', seed: 22 })
    brass.block({ x: from, y: rail, z: z + 0.4, width: long, height: 1.4, depth: 5.6, bevel: 0.4, grain: 'x', seed: 23 })
    for (const x of [from + 4, from + long - 4]) for (const side of [-8.2, 3.2]) addScrewOnTop(brass, x, rail + 1.4, z + side)
    for (const x of NOTCHES) for (const side of [-11, 0.4]) dark.block({ x: x - 0.6, y: rail + 0.6, z: z + side, width: 1.2, height: 1, depth: 5.6, bevel: 0.1, grain: 'z', seed: 24 })
    const plate = new SolidBuilder()
    plate.plate({ x: -long / 2 - 2, y: 0, z: 0, width: long + 4, height: SLIDE.plate, depth: 1.2, bevel: 0.4, round: 1.6, crown: 0.02 })
    brass.add(plate.build(), this.platePose)
    for (const x of [from + 1, from + long - 1]) addScrewOn(brass, this.platePose, x - from - long / 2, SLIDE.plate / 2)
    const knob = new SolidBuilder()
    knob.add(new LatheGeometry(points([[0, 0], [2.2, 0], [2.2, 2.4], [5.6, 3.2], [6.2, 5], [5.6, 7.6], [4, 9.4], [0, 10.2]]), 36), at(0, 0, 0))
    this.knob.add(new Mesh(knob.build(), materials.deskBrass))
    this.knob.position.set(NOTCHES[1], rail + 0.6, z - 2.6)

    const { list } = this
    list.rotation.set(-LIST.lean, 0, LIST.roll)
    list.position.set(LIST.x, LIST.bottom + (LIST.height / 2) * Math.cos(LIST.lean) + 0.8, LIST.z - (LIST.height / 2) * Math.sin(LIST.lean))
    this.inside.add(new Mesh(felt.build(), materials.padTin), new Mesh(dark.build(), materials.rubber), this.cap, this.knob, list)
    this.inside.add(this.capShade, flatShade(materials.footShade, BELL.x, FELT + 0.3, BELL.z - 3, 58, 54), flatShade(materials.shade, from + long / 2, FELT + 0.3, z - 8, long + 16, 44), flatShade(materials.shade, LIST.x, FELT + 0.3, LIST.z - 1, LIST.width + 6, 14))
    drawer.add(new Mesh(fineGrain(wood.build()), materials.deskWood), new Mesh(brass.build(), materials.deskBrass), this.inside)
    this.furniture.add(drawer)
  }

  /** The lower edge of the plate, which looks up to the reader. */
  private get platePose(): Matrix4 {
    return at(SLIDE.left + SLIDE.width / 2, FELT + 0.3, SLIDE.front - 0.4).multiply(new Matrix4().makeRotationX(-SLIDE.slope))
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.sheet?.texture.dispose()
    this.plate?.texture.dispose()
    for (const mesh of this.printed) {
      mesh.geometry.dispose()
      this.drawer.remove(mesh)
    }
    const { deskLabel, deskPlate, deskBrass } = this.materials
    const text = t('desk.drawer.label')
    const wide = widthFor({ text, size: LABEL.text, font: 'font.typewriter' }, LABEL.width, LABEL_WIDEST)
    this.sheet = new TextSheet([{ width: wide, height: LABEL.height, text, size: LABEL.text, font: 'font.typewriter', lines: 1 }], density * 2)
    deskLabel.map = this.sheet.texture
    const label = new Mesh(createPaper(wide, LABEL.height, this.sheet.rectOf(0)), deskLabel)
    const frame = new SolidBuilder()
    addFrame(frame, -wide / 2 - 1.2, DRAWER.bottom + 21.4, APRON.z + 15, wide + 2.4, LABEL.height + 2.4, 1.2)
    label.position.set(0, DRAWER.bottom + 22.6 + LABEL.height, APRON.z + 15.6)
    const [width, height] = [SLIDE.width - 6, SLIDE.plate - 2]
    this.plate = engrave(NOTCHES.map((x, index) => ({ text: t(ENGRAVED[index] ?? 'desk.motion.device'), x: x - SLIDE.left - 3 })), SLIDE.text, width, height, density * 2)
    deskPlate.map = this.plate.texture
    for (const material of [deskLabel, deskPlate]) material.needsUpdate = true
    const words = new Mesh(createPaper(width, height, [0, 0, 1, 1]), deskPlate)
    words.applyMatrix4(this.platePose.multiply(at(0, SLIDE.plate - 1, 1.26)))
    this.printed = [label, words, new Mesh(frame.build(), deskBrass)]
    this.drawer.add(...this.printed)
  }

  setPlan(plan: DeskPlan) {
    this.cards.setPlan(plan, window.innerHeight)
    this.apply()
  }

  /** The place of the desk top in front of the camera. The walk moves the desk to the side. */
  place(x: number, y: number, z: number) {
    this.group.position.set(x - this.walk.x, y, z)
    this.group.updateMatrixWorld()
    const edge = this.project(x, y, z + DESK.back).y
    this.edge = edge < window.innerHeight ? edge : null
    // In the library view, nothing of the desk costs a draw call.
    this.furniture.visible = this.edge !== null
    this.report()
  }

  setGuest(guest: DeskGuest | null) {
    this.guest = guest
    this.start()
  }

  /** Goes along the desk to a place of the board. @param isInstant the window has a new size */
  walkTo(x: number, isInstant = false) {
    if (isInstant) {
      this.walk.jump(x)
      this.onWalk(x)
    } else this.walk.goTo(x)
    this.start()
  }

  setCards(state: CardsState) {
    if (this.cards.set(state)) this.start()
  }

  renewCard(show: () => void) {
    this.cards.renew(show)
    this.start()
  }

  dragCard(distance: number, canLeave: boolean) {
    this.cards.drag(distance, canLeave)
    this.start()
  }

  dropCard() {
    this.cards.drop()
    this.start()
  }

  pushCard() {
    this.cards.push()
    this.start()
  }

  setDrawer(isOpen: boolean) {
    if (this.slide.target === Number(isOpen)) return
    playSound(isOpen ? 'slide-out' : 'put-back', { weight: 0.7 })
    this.slide.aim(Number(isOpen))
    this.start()
  }

  /** @param isMuffled the cap is on the bell. @param notch the place of the knob, from 0 to 2 */
  setSwitches(isMuffled: boolean, notch: number) {
    const x = NOTCHES[notch] ?? NOTCHES[1]
    if (this.cover.target === Number(isMuffled) && this.notch.target === x) return
    this.cover.aim(Number(isMuffled))
    this.notch.aim(x)
    this.start()
  }

  setLight(level: number) {
    if (this.glow.target === level) return
    this.glow.aim(level)
    this.start()
  }

  /** Starts the motion again, for a change of the guest. */
  start() {
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const { cards, guest, walk } = this
    guest?.step(seconds)
    const isFree = cards.isAllGone && this.slide.value === 0 && (guest?.isLifted ?? true)
    if (walk.step(seconds, isFree)) this.onWalk(walk.x)
    // The slot must be in front of the reader before a card comes up.
    cards.isSlotTaken = !walk.isHome || (guest?.needsSlot ?? false)
    cards.step(seconds)
    for (const spring of this.free()) spring.step(seconds)
    this.apply()
    this.report()
    this.onMove()
    this.motor.redraw()
    return this.isMoving || !this.glow.isAtRest
  }

  /** The springs that can move now. The other ones wait, because their part would go through another part. */
  private free(): Spring[] {
    const { slide, cover, notch, glow } = this
    const free = [notch, glow]
    const isCapInAir = cover.value > 0.001 && cover.value < 0.999
    if (slide.target === 1 || !isCapInAir) free.push(slide)
    // The cap goes higher than the desk top, so it moves only in front of the desk.
    if (slide.value > OUT) free.push(cover)
    else if (slide.value < 0.5) cover.jump(cover.target)
    return free
  }

  private apply() {
    this.cards.apply()
    this.guest?.show()
    const slide = this.slide.value
    this.drawer.position.z = slide * DRAWER.travel
    this.inside.visible = slide > 0
    this.drawerShade.visible = slide > 0.02
    this.drawerShade.scale.y = Math.max(0.01, slide)
    const cover = this.cover.value
    const { cap } = this
    cap.position.x = CAP.x + (BELL.x - CAP.x) * smooth(0.25, 0.75, cover)
    cap.position.y = FELT + CAP.lift * smooth(0, 0.3, cover) * (1 - smooth(0.7, 1, cover)) + 1.8 * smooth(0.7, 1, cover)
    // The felt is soft: beside the bell, the cap lies flat, and on the bell it takes the form of the bell.
    const full = smooth(0.05, 0.45, cover)
    const wide = BELL.size * (1.12 - 0.12 * full)
    cap.scale.set(wide, BELL.size * (0.46 + 0.54 * full), wide)
    cap.rotation.y = 0.5 * (1 - full)
    this.capShade.position.x = cap.position.x
    this.knob.position.x = this.notch.value
    const { x, y, z, power } = LIGHT
    // The lamp is behind the reader, so it goes along the desk too.
    this.light.position.x = x + this.walk.x
    this.light.intensity = power * Math.max(0, this.glow.value) * (x * x + y * y + z * z)
  }

  listen(name: PaperName, listener: (place: PaperPlace) => void): () => void {
    this.listeners.set(name, listener)
    this.report()
    return () => {
      this.listeners.delete(name)
    }
  }

  private report() {
    this.group.updateMatrixWorld()
    for (const [name, listener] of this.listeners) listener(this.placeOf(name))
  }

  placeOf(name: PaperName): PaperPlace {
    const paper = name === 'list' ? this.list : this.cards.groups[name]
    const size = name === 'list' ? LIST : CARD
    const middle = name === 'list' ? 0 : CARD.height / 2
    const [dx, dy, front] = [size.width / 2, size.height / 2, size.thickness / 2]
    const look = (x: number, y: number) => {
      const point = new Vector3(x, y + middle, front).applyMatrix4(paper.matrixWorld)
      return this.project(point.x, point.y, point.z)
    }
    const [center, left, right, top, bottom] = [look(0, 0), look(-dx, 0), look(dx, 0), look(0, dy), look(0, -dy)]
    const place = {
      x: center.x,
      y: center.y,
      right: [(right.x - left.x) / size.width, (right.y - left.y) / size.width],
      down: [(bottom.x - top.x) / size.height, (bottom.y - top.y) / size.height],
    } as const
    if (name !== 'list') {
      const hidden = this.edge === null ? { top: 0, bottom: CARD.height } : this.cards.hiddenOf(name)
      return { ...place, hiddenTop: hidden.top, hiddenBottom: hidden.bottom }
    }
    // The desk top hides the card until the drawer is out.
    const { x, y, z } = this.group.position
    const edge = this.project(x, y - TOP, z + DESK.front)
    const isUnder = this.drawer.position.z + LIST.z > DESK.front
    return { ...place, hiddenTop: isUnder ? Math.max(0, Math.min(LIST.height, (edge.y - top.y) / place.down[1])) : LIST.height, hiddenBottom: 0 }
  }

  private spot(x: number, y: number, z: number, width: number, height: number, depth: number, order: number): Hotspot {
    const low = new Vector3(x, y, z).add(this.group.position)
    return { order, box: new Box3(low, low.clone().add(new Vector3(width, height, depth))) }
  }

  /** The brass around the slot takes the card. */
  get slotSpot(): Hotspot {
    return this.spot(-SLOT.width - 9, -4, -SLOT.depth - SLOT.rim, 2 * SLOT.width + 18, 7, 2 * (SLOT.depth + SLOT.rim), 22)
  }

  /** The front of the drawer. */
  get drawerSpot(): Hotspot {
    const { width, top, bottom } = DRAWER
    return this.spot(-width / 2, bottom, APRON.z + 12 + this.drawer.position.z, width, top - bottom, 6, 23)
  }

  get bellSpot(): Hotspot {
    const left = BELL.x - BELL.radius - 5
    const right = (this.cover.target === 1 ? BELL.x : CAP.x) + BELL.radius + 5
    return this.spotBelow(left, right, BELL.z, 22, 20)
  }

  get slideSpot(): Hotspot {
    return this.spotBelow(SLIDE.left - 5, SLIDE.right + 5, SLIDE.front - 6, 25, 9)
  }

  /** A thing in the drawer. The reader looks at it from above, so its front edge is lower on the window than its middle. */
  private spotBelow(left: number, right: number, z: number, height: number, radius: number): Hotspot {
    const low = radius * LOOK_DOWN
    return this.spot(left, FELT - low, this.drawer.position.z + z, right - left, height + low, 1, 24)
  }

  /** The nearest notch to a point of the window, from 0 to 2. */
  notchAt(x: number): number {
    const { x: left, y, z } = this.group.position
    const distances = NOTCHES.map((notch) => Math.abs(this.project(left + notch, y + FELT + 10, z + this.drawer.position.z + SLIDE.z).x - x))
    return distances.indexOf(Math.min(...distances))
  }

  get isMoving(): boolean {
    return this.cards.isMoving || this.walk.isMoving || (this.guest?.isMoving ?? false) || [this.slide, this.cover, this.notch].some((spring) => !spring.isAtRest)
  }

  /** For the tests: the solid parts that move. */
  get parts() {
    return { ...this.cards.groups, drawer: this.drawer, cap: this.cap, knob: this.knob }
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.plate?.texture.dispose()
    this.light.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** A soft shadow on a level place. @param turn the angle around the vertical axis, in radians */
export function flatShade(material: SharedMaterials['shade'], x: number, y: number, z: number, width: number, depth: number, turn = 0): Mesh {
  const shade = new Mesh(new PlaneGeometry(width, depth).rotateX(-Math.PI / 2), material)
  shade.position.set(x, y, z)
  shade.rotation.y = turn
  return shade
}

/** A screw on the sloped plate. */
function addScrewOn(brass: SolidBuilder, pose: Matrix4, x: number, y: number) {
  const screw = new SolidBuilder()
  addScrew(screw, 0, 0, 0, 1.1, x)
  brass.add(screw.build(), pose.clone().multiply(at(x, y, 1.2)), 1)
}

/** The pen lies on the desk top, a little turned. */
function penPose(): Matrix4 {
  return at(178, 3.1, 58).multiply(new Matrix4().makeRotationY(0.5)).multiply(new Matrix4().makeRotationZ(Math.PI / 2 - 0.012))
}

/** A screw that looks up. */
function addScrewOnTop(brass: SolidBuilder, x: number, y: number, z: number) {
  const screw = new SolidBuilder()
  addScrew(screw, 0, 0, 0, 1.3, x)
  brass.add(screw.build(), at(x, y, z).multiply(facing(0, 0, 0).invert()), 1)
}

/** The desk is nearer than the bookcase, and its wood has the same grain on the window. */
function fineGrain(geometry: BufferGeometry): BufferGeometry {
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * GRAIN, uv.getY(index) * GRAIN)
  return geometry
}

const SPEEDS = ['REDUCED', 'SYSTEM', 'FULL'] as const
/** The words on the slide, and its spoken values. */
const ENGRAVED: readonly PlainName[] = ['desk.motion.calm', 'desk.motion.device', 'desk.motion.lively']
const SPEED_TEXTS = ['desk.motion.calm.spoken', 'desk.motion.device', 'desk.motion.lively.spoken'] as const satisfies readonly PlainName[]

/** The names of the items at the desk. The other ones wait while the reader is there. */
export const isDeskItem = (name: string) => name.startsWith('desk')

export const desk = defineObject({
  isMover: true,
  create: (parts) => new DeskObject(parts),
  update: (body, { desk, settings }) => {
    const { cards, isDrawerOpen, view } = desk
    const state = isDrawerOpen ? 'tip' : !desk.isCardUp ? 'gone' : desk.isSending ? 'sending' : 'up'
    body.setCards({ state, ...cards })
    body.setDrawer(isDrawerOpen)
    body.setSwitches(!settings.isSoundOn, notchOf(settings.motion))
    body.setLight(Number(view !== 'library'))
  },
  describe: (body, { desk, settings, settingsModel, announce }): RoomItem[] => {
    const { view, isDrawerOpen, isCardUp, isAtKeeper, hasForm } = desk
    // In the library, the bell on the bookcase stands for the desk. The slot and the drawer aren't at the keeper's side.
    if (view === 'library' || isAtKeeper) return []
    const spot = (find: (body: DeskObject) => Hotspot) => () => (body ? find(body) : null)
    const items: RoomItem[] = []
    if (isCardUp) {
      items.push({ role: 'button', name: 'desk-slot', label: t(hasForm ? 'desk.slot.hand-in.spoken' : 'desk.slot.put-back.spoken'), hotspot: spot((each) => each.slotSpot), use: desk.handIn })
    }
    items.push({
      role: 'button',
      name: 'desk-drawer',
      label: t('desk.drawer.spoken'),
      isExpanded: isDrawerOpen,
      hotspot: spot((each) => each.drawerSpot),
      use: () => {
        desk.setDrawer(!isDrawerOpen)
      },
    })
    if (!isDrawerOpen) return items
    const notch = notchOf(settings.motion)
    const setNotch = (value: number) => {
      const speed = SPEEDS[value]
      if (speed === undefined || value === notch) return
      playSound('ratchet')
      settingsModel.setMotion(speed)
      announce(t(SPEED_TEXTS[value] ?? 'desk.motion.device'))
    }
    items.push(
      {
        role: 'switch',
        name: 'desk-bell',
        label: t('desk.sounds.spoken'),
        isOn: settings.isSoundOn,
        hotspot: spot((each) => each.bellSpot),
        use: desk.toggleSound,
      },
      {
        role: 'slider',
        name: 'desk-slide',
        label: t('desk.motion.spoken'),
        value: notch,
        last: SPEEDS.length - 1,
        valueText: t(SPEED_TEXTS[notch] ?? 'desk.motion.device'),
        hotspot: spot((each) => each.slideSpot),
        set: setNotch,
        grab: () => {
          const follow = (point: GrabPoint) => {
            if (body) setNotch(body.notchAt(body.project(point.x, point.y, 0).x))
          }
          return { move: follow, end: follow }
        },
      },
    )
    return items
  },
})

function notchOf(motion: string): number {
  return Math.max(0, SPEEDS.findIndex((speed) => speed === motion))
}
