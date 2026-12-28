import { Box3, Group, Matrix4, Mesh, PlaneGeometry, PointLight, Shape, ShapeGeometry, BufferAttribute, Vector3, type BufferGeometry } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t, type PlainName } from '../../texts/texts.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { DESK, EDGE_MM, LOOK_DOWN, type DeskPlan } from '../deskPlan.ts'
import { FIGURE_PLACE } from '../figures/figurePlan.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring, type Motor } from '../springs.ts'
import { CARD, CARDS, DeskCards, roundedSheet, smooth, type CardName, type CardsState } from './DeskCards.ts'
import { addSmallBell, SEAM_BEHIND } from './bellForm.ts'
import { addDesk, addField, addNib, addScrewOnTop, addThroat, APRON, buildDrawerShadow, buildTopShadow, fades, FERRULE, fineGrain, FRONT, PEN, SHADOW, SLOT, TOP } from './deskForm.ts'
import { buildCork, buildGlass, buildInk } from './inkBottle.ts'
import { createCork, createEbonite, createGlass, createInk } from './deskPaints.ts'
import { DeskWalk } from './DeskWalk.ts'
import { engrave, type Engraving } from './engraving.ts'
import { buildFeltSheet, capFibers, capPose, capSeam, bellSkin, feltCap, roundShade, shadeBell } from './feltCap.ts'
import { addFrame, addKnob, addScrew, at } from './parts.ts'
import { createPaper } from './paperSheet.ts'
import { RailRun } from './RailRun.ts'
import { addRail } from './railForm.ts'
import { defineObject, type Body, type GrabPoint, type Hotspot, type RoomItem } from './RoomObject.ts'
import { crownNormal, SolidBuilder } from './SolidBuilder.ts'
import { TextSheet, widthFor } from './TextSheet.ts'
import { turned } from './turned.ts'
import { withoutBack } from './withoutBack.ts'

const LIST = { ...DESK.list, thickness: 0.8, corner: 1.5, lean: 0.14, roll: 0.012 }
const DRAWER = DESK.drawer
/** The felt lies on a second floor, so the front board doesn't hide the things on it. */
const FELT = -42
/** The things in the drawer. */
const BELL = { x: -118, z: 92, radius: 19, size: 0.77 }
const CAP = { x: -66 }
/** The slide: a dark block with a sloped plate at its front. */
const SLIDE = { ...DESK.slide, width: DESK.slide.right - DESK.slide.left, height: 13.6, plate: 15, slope: 0.46 }
/** The profile of a brass bar of the slide as [z, y], from the lower front edge over the round top to the lower back edge. */
const BAR = [[5.6, 0], [5.6, 0.45], [5.2, 0.85], [4.1, 1.22], [2.8, 1.4], [1.5, 1.22], [0.4, 0.85], [0, 0.45], [0, 0]] as const
const PLATE = { depth: 1.2, bevel: 0.4, round: 1.6 }
/** How much the light turns over the plate. Rolled brass is never flat, and a flat one has one tone, as paper. */
const PLATE_BEND = 0.3
/** The three places of the knob: calm, as the device, and lively. */
export const NOTCHES = [2, 57, 112] as const
const LABEL = DESK.label
/** A long text gets a wider label, up to this width. */
const LABEL_WIDEST = 200
/** The drawer is so far out that the desk top isn't above the bell. */
const OUT = 0.9
/** The light of the desk comes from a lamp behind the reader. */
const LIGHT = { x: -210, y: 430, z: 560, power: 4.4, reach: 1300 }
/** The same lamp at the figures of the rooms: it is nearer to them, so they stand out from the room behind them. */
const NEAR_LIGHT = { x: -90, y: 300, z: 300, power: 5.2 }
/** The desk top keeps the light off the back of an open drawer. The shadow ends at its round front edge, and its own edge is soft. */
const ROOF = { edge: DESK.front - 2, slope: LIGHT.y / (LIGHT.z - DESK.front + 2), soft: 7, dark: 0.6 }
/** The outline of the knob of the slide as [distance to its axis, y]. */
const KNOB = [[3.6, 0], [2.2, 1.3], [2, 2.2], [4.8, 3.7], [6.1, 6.4], [5.4, 8.1], [3.6, 9.5], [1.6, 10.1]] as const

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
  /** The outline of a small thing in front of the paper, in millimeters from its upper left corner. */
  cover?: readonly (readonly [x: number, y: number])[]
}

export type PaperName = CardName | 'list'
type Project = (x: number, y: number, z: number) => { x: number; y: number; scale: number }

/** Something on the desk top that comes and goes, or that the reader walks to. The desk doesn't know what it is. */
export interface DeskGuest {
  /** It comes or goes, or it waits to do that. No card comes up then. */
  readonly holdsCards: boolean
  /** The reader leans over the desk to a thing on it, so the desk isn't at its usual place. @param usual the place of the desk top without that */
  lean?: (usual: Readonly<Vector3>) => Vector3 | null
  /** It is ready for a walk along the desk. */
  readonly canWalk: boolean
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
  /** The cord and the catch of the rail. */
  readonly rail: RailRun
  /** The engine sets it. The camera goes a small part of the walk. */
  onWalk: (x: number) => void = () => undefined
  private readonly guests = new Set<DeskGuest>()
  private nearLamp = 0
  private standing: DeskPlan['standing'] = [DESK.standing]
  /** Where the engine puts the desk top. */
  private readonly base = new Vector3()
  /** The back edge of the desk on the window, or `null` while the desk is below it. */
  edge: number | null = null
  /** Everything except the light: a scene with another number of lights would compile its materials again. */
  private readonly furniture = new Group()
  private readonly drawer = new Group()
  private readonly cap: Mesh
  private readonly capShade: Mesh
  private readonly capFoot: Mesh
  /** The shadow of the cap on the bell. */
  private readonly capOnBell: Mesh
  private readonly knob = new Group()
  private readonly list: Mesh
  private readonly light: PointLight
  private readonly drawerShade: Mesh
  /** The shadow of the desk top on the front of the drawer. It stays behind when the drawer comes out. */
  private drawerShadow = new Mesh()
  /** The shadow of the desk top on the printed card. Its edge goes up over the card when the drawer comes out into the light. */
  private readonly listShade = new Mesh(new PlaneGeometry(LIST.width - 0.8, 1, 1, 2))
  /** The same shadow on the felt. It stays below the desk top. */
  private readonly feltShade: Mesh
  private readonly paints = { ebonite: createEbonite(true), ink: createInk(), cork: createCork(), glass: createGlass() }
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
  private readonly cover = new Spring(0, 0.001, { duration: tokens['motion.travel'].duration * 1.5, bounce: 0 })
  private readonly notch = new Spring(NOTCHES[1], 0.02, tokens['motion.pull'])
  private readonly listeners = new Map<PaperName, (place: PaperPlace) => void>()

  constructor({ materials, motor }: DeskParts) {
    this.motor = motor
    this.materials = materials
    const wood = new SolidBuilder()
    const brass = new SolidBuilder()
    addDesk(wood)
    addThroat(brass)
    addRail(brass)
    const { furniture } = this
    furniture.add(new Mesh(withoutBack(fineGrain(wood.build())), materials.deskWood), new Mesh(brass.build(), materials.deskBrass), ...this.buildPen(materials))
    // The things on the desk top throw no shadow on the room, and a guest must not go through them.
    for (const mesh of furniture.children) mesh.userData[SOLID] = true
    this.rail = new RailRun(materials)
    furniture.add(new Mesh(buildTopShadow(), materials.footShade), this.rail.group)

    this.cards = new DeskCards(materials)
    furniture.add(this.cards.shades, ...CARDS.map((name) => this.cards.groups[name]))
    // The shadows of the inkwell and of the pen fall away from the light.
    furniture.add(flatShade(materials.footShade, -140, 0.2, 18, 92, 66, 0.4), flatShade(materials.shade, INK_PLACE.x + 0.6, 0.25, INK_PLACE.z - 0.6, 42, 42, INK_PLACE.turn), flatShade(materials.shade, INK_PLACE.x, 0.3, INK_PLACE.z, 38.5, 38.5, INK_PLACE.turn))
    furniture.add(flatShade(materials.footShade, PEN_X + 2, 0.2, 52, 138, 26, 0.5), flatShade(materials.footShade, PEN_X - 1, 0.25, 57, 122, 13, 0.5))
    this.drawerShade = new Mesh(new PlaneGeometry(DRAWER.width + 30, 420).translate(0, -210, 0), materials.shade)
    // It is only on the front below the drawer. The things in the drawer go through its plane, so it must not be before them.
    this.drawerShade.position.set(4, DRAWER.bottom + 1, FRONT + 5)
    furniture.add(this.drawerShade)

    this.cap = new Mesh(feltCap(), materials.deskFelt)
    this.cap.add(new Mesh(capSeam(), materials.deskFelt), new Mesh(capFibers(), materials.deskFelt))
    this.cap.scale.setScalar(BELL.size)
    this.capShade = flatShade(materials.footShade, CAP.x, FELT + 0.3, BELL.z - 3, 62, 56)
    this.capFoot = new Mesh(roundShade(20, 6), materials.footShade)
    this.capFoot.position.set(CAP.x, FELT + 0.35, BELL.z - 1.6)
    this.capOnBell = new Mesh(bellSkin(), materials.footShade)
    this.capOnBell.position.set(BELL.x, FELT, BELL.z)
    this.capOnBell.scale.setScalar(BELL.size)
    this.list = new Mesh(roundedSheet(LIST), materials.deskCard)
    this.listShade.material = materials.footShade
    this.listShade.position.z = LIST.thickness / 2 + 0.06
    this.list.add(this.listShade)
    const [inner, lit] = [DRAWER.width / 2 - 7, ROOF.edge + FELT / ROOF.slope]
    this.feltShade = new Mesh(fades([{ dark: [[inner, FELT + 0.25, lit - 14], [-inner, FELT + 0.25, lit - 14]], clear: [[inner, FELT + 0.25, lit + 14], [-inner, FELT + 0.25, lit + 14]] }, { dark: [[inner, FELT + 0.25, DRAWER.back], [-inner, FELT + 0.25, DRAWER.back]], clear: [[inner, FELT + 0.25, lit - 14], [-inner, FELT + 0.25, lit - 14]] }]), materials.footShade)
    const picture = this.feltShade.geometry.getAttribute('uv')
    for (let index = 4; index < 8; index++) picture.setY(index, 0.5)
    furniture.add(this.feltShade)
    this.buildDrawer(materials)

    this.light = new PointLight(tokens['color.light'], 0, LIGHT.reach, 2)
    this.light.position.set(LIGHT.x, LIGHT.y, LIGHT.z)
    this.group.add(furniture, this.light)
    furniture.visible = false
    this.apply()
  }

  /** A bottle of ink at the left of the card, and a pen at the right. */
  private buildPen(materials: SharedMaterials): Mesh[] {
    const { ebonite, ink, cork, glass } = this.paints
    const brass = new SolidBuilder()
    const pen = penPose()
    brass.add(turned(FERRULE), pen)
    addNib(brass, pen)
    const holder = new SolidBuilder()
    holder.add(turned(PEN), pen)
    return [new Mesh(brass.build(), materials.deskBrass), new Mesh(holder.build(), ebonite), new Mesh(buildInk().applyMatrix4(INKWELL), ink), new Mesh(buildCork().applyMatrix4(INKWELL), cork), new Mesh(buildGlass().applyMatrix4(INKWELL), glass)]
  }

  private buildDrawer(materials: SharedMaterials) {
    const { drawer } = this
    const wood = new SolidBuilder()
    const brass = new SolidBuilder()
    const { width, top, bottom, back } = DRAWER
    const left = -width / 2
    wood.block({ x: left, y: bottom, z: APRON.z + 2, width, height: top - bottom, depth: 12, bevel: 1.6, grain: 'x', seed: 851 })
    addField(wood, left + 9, bottom + 5, FRONT, width - 18, top - bottom - 10, 853)
    for (const x of [left + 2, -left - 6]) wood.block({ x, y: bottom + 1, z: back, width: 4, height: 29, depth: APRON.z + 3 - back, bevel: 0.8, grain: 'z', seed: 857, tint: 0.95 })
    wood.block({ x: left + 5, y: bottom + 1, z: back, width: width - 10, height: 29, depth: 4, bevel: 0.8, grain: 'x', seed: 859, tint: 0.9 })
    wood.block({ x: left + 5, y: bottom + 1, z: back, width: width - 10, height: 2.6, depth: APRON.z + 3 - back, bevel: 0.4, grain: 'x', seed: 861, tint: 0.85 })
    const face = FRONT + 4
    addKnob(brass, 0, bottom + 12, face, 4.2)
    const felt = buildFeltSheet({ x: left + 6, y: FELT, z: back + 4, width: width - 12, depth: APRON.z - back - 4 })

    // The bell of the desk.
    const dark = new SolidBuilder()
    const metal = new SolidBuilder()
    const place = at(BELL.x, FELT, BELL.z).multiply(new Matrix4().makeScale(BELL.size, BELL.size, BELL.size))
    addSmallBell(dark, metal, place)
    this.cap.position.z = BELL.z

    // The slide with three notches, and its plate.
    const { left: from, width: long, height, z } = SLIDE
    dark.block({ x: from - 3, y: FELT, z: z - 13, width: long + 6, height, depth: 20, bevel: 1.2, grain: 'x', seed: 21 })
    dark.block({ x: from - 3, y: FELT, z: z + 6, width: long + 6, height: height * 0.45, depth: 5, bevel: 0.8, grain: 'x', seed: 25 })
    const rail = FELT + height - 0.4
    // The bars have a round top. A flat one would show only the dark ceiling.
    for (const back of [z - 11, z + 0.4]) {
      const bar = BAR.map(([depth, y]) => [back + depth, rail + y] as const)
      metal.molding(bar, from, from + long, 22)
      for (const [x, side] of [[from, -1], [from + long, 1]] as const) metal.cap(bar, x, side, 23)
    }
    for (const x of [from + 4, from + long - 4]) for (const side of [-8.2, 3.2]) addScrewOnTop(metal, x, rail + 1.4, z + side)
    for (const x of NOTCHES) for (const side of [-11, 0.4]) dark.block({ x: x - 0.6, y: rail + 0.6, z: z + side, width: 1.2, height: 1, depth: 5.6, bevel: 0.1, grain: 'z', seed: 24 })
    const plate = new SolidBuilder()
    plate.plate({ x: -long / 2 - 2, y: 0, z: 0, width: long + 4, height: SLIDE.plate, ...PLATE, crown: 0.02 })
    metal.add(plate.build(), this.platePose)
    for (const x of [from + 1, from + long - 1]) addScrewOn(metal, this.platePose, x - from - long / 2, SLIDE.plate / 2)
    const knob = new SolidBuilder()
    knob.add(turned([[3.6, 0], [3.8, 0.4], [3.4, 0.9], [2.2, 1.3], [2, 2.2], [2.6, 3], [4.8, 3.7], [5.9, 4.9], [6.1, 6.4], [5.4, 8.1], [3.6, 9.5], [1.6, 10.1], [0, 10.2]]), SEAM_BEHIND)
    this.knob.add(new Mesh(knob.build(), materials.deskBrass))
    this.knob.position.set(NOTCHES[1], rail + 0.6, z - 2.6)

    const { list } = this
    list.rotation.set(-LIST.lean, 0, LIST.roll)
    list.position.set(LIST.x, LIST.bottom + (LIST.height / 2) * Math.cos(LIST.lean) + 0.8, LIST.z - (LIST.height / 2) * Math.sin(LIST.lean))
    this.buildStand(wood)
    this.drawerShadow = new Mesh(buildDrawerShadow(), materials.footShade)
    this.drawerShadow.position.set(0, SHADOW.start, SHADOW.drawer)
    this.inside.add(new Mesh(felt, materials.keyFelt), new Mesh(dark.build(), this.paints.ebonite), new Mesh(metal.build(), materials.deskBrass), this.cap, this.knob, list)
    this.inside.add(this.capShade, this.capFoot, this.capOnBell, flatShade(materials.footShade, BELL.x, FELT + 0.3, BELL.z - 3, 58, 54), flatShade(materials.shade, from + long / 2, FELT + 0.3, z - 8, long + 16, 44), flatShade(materials.shade, LIST.x, FELT + 0.3, LIST.z - 1, LIST.width + 6, 14))
    drawer.add(new Mesh(fineGrain(wood.build()), materials.deskWood), new Mesh(brass.build(), materials.deskBrass), this.drawerShadow, this.inside)
    this.furniture.add(drawer)
  }

  /** The stand of the printed card: a leaning board behind the card, a lip in front of it, and two ends that join them. The card is narrower than the stand. */
  private buildStand(wood: SolidBuilder) {
    const { x, z, width, height, thickness, lean } = LIST
    const half = width / 2 + 3
    const board = new SolidBuilder()
    board.block({ x: 0.4 - half, y: 0.9 - height / 2, z: -thickness / 2 - 2.8, width: 2 * half - 0.8, height: height - 5.4, depth: 2.6, bevel: 0.6, grain: 'x', seed: 865 })
    const back = board.build()
    const uv = back.getAttribute('uv')
    // `add` makes a picture 10 times longer and 5 times wider.
    for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * 10, uv.getY(index) * 5)
    wood.add(back, at(x, this.list.position.y, this.list.position.z).multiply(new Matrix4().makeRotationX(-lean)), 1, 865)
    wood.block({ x: x - half + 2.6, y: FELT, z: z + 1, width: 2 * half - 5.2, height: 3.4, depth: 3.6, bevel: 0.7, grain: 'x', seed: 867 })
    for (const end of [x - half, x + half - 2.6]) wood.block({ x: end, y: FELT, z: z - 4.4, width: 2.6, height: 4, depth: 9.2, bevel: 0.6, grain: 'z', seed: 869 })
  }

  /** The lower edge of the plate, which looks up to the reader. */
  private get platePose(): Matrix4 {
    return at(SLIDE.left + SLIDE.width / 2, FELT + 0.3, SLIDE.front - 0.4).multiply(new Matrix4().makeRotationX(-SLIDE.slope))
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.release()
    for (const mesh of this.printed) {
      mesh.geometry.dispose()
      mesh.removeFromParent()
    }
    const { deskLabel, deskPlate, deskBrass } = this.materials
    const text = t('desk.drawer.label')
    const wide = widthFor({ text, size: LABEL.text, font: 'font.typewriter' }, LABEL.width, LABEL_WIDEST)
    this.sheet = new TextSheet([{ width: wide, height: LABEL.height, text, size: LABEL.text, font: 'font.typewriter', lines: 1 }], density * 2)
    deskLabel.map = this.sheet.texture
    const label = new Mesh(createPaper(wide, LABEL.height, this.sheet.rectOf(0)), deskLabel)
    const frame = new SolidBuilder()
    addFrame(frame, -wide / 2 - 1.2, DRAWER.bottom + 21.4, FRONT + 3.9, wide + 2.4, LABEL.height + 2.4, 1.2)
    label.position.set(0, DRAWER.bottom + 22.6 + LABEL.height, FRONT + 4.5)
    const [width, height] = [SLIDE.width + 4 - 2 * PLATE.bevel, SLIDE.plate - 2 * PLATE.bevel]
    this.plate = engrave(NOTCHES.map((x, index) => ({ text: t(ENGRAVED[index] ?? 'desk.motion.device'), x: x - SLIDE.left + 2 - PLATE.bevel })), SLIDE.text, width, height, density * 2)
    deskPlate.map = this.plate.texture
    for (const material of [deskLabel, deskPlate]) material.needsUpdate = true
    const words = new Mesh(plateFace(width, height, PLATE.round - PLATE.bevel), deskPlate)
    words.applyMatrix4(this.platePose.multiply(at(0, SLIDE.plate / 2, PLATE.depth + 0.02)))
    const holder = new Mesh(frame.build(), deskBrass)
    this.printed = [label, words, holder]
    this.drawer.add(label, holder)
    this.inside.add(words)
  }

  /** Frees the pictures of the desk on the graphics card. Their canvases stay, so three.js uploads them again when the desk comes. */
  private release() {
    for (const picture of [this.sheet?.texture, this.plate?.texture, this.paints.cork.map]) picture?.dispose()
  }

  setPlan(plan: DeskPlan) {
    this.standing = plan.standing
    this.cards.setPlan(plan, window.innerHeight)
    this.apply()
  }

  /**
   * The place of the desk top in front of the camera. The walk moves the desk to the side.
   *
   * @param isAway the camera isn't at a usual place, so the desk isn't in front of it
   */
  place(x: number, y: number, z: number, isAway: boolean) {
    this.base.set(x, y, z)
    this.seat()
    const edge = this.project(x, y, z + DESK.back).y
    // The things on the desk top come into the view before its back edge.
    const isInView = !isAway && Math.min(edge, ...this.standing.map((thing) => this.project(x, y + thing.height, z + thing.z).y)) < window.innerHeight
    if (this.edge !== null && !isInView) this.release()
    this.edge = isInView ? edge : null
    // In the library view, nothing of the desk costs a draw call.
    this.furniture.visible = isInView
    // The light of the desk reaches only the desk. It is on before the first part of the desk comes into the view, so nothing on the desk starts gray.
    this.lightUp()
    this.report()
  }

  private seat() {
    const { x, y, z } = this.base
    const { position } = this.group
    position.set(x - this.walk.x, y, z)
    for (const guest of this.guests) {
      const place = guest.lean?.(position)
      if (place) position.copy(place)
    }
    this.group.updateMatrixWorld()
  }

  private lightUp() {
    const { x, y, z, power } = lampAt(this.lampShare)
    this.light.position.set(this.walk.x + x, y, z)
    this.light.intensity = this.edge === null ? 0 : power * (x ** 2 + y ** 2 + z ** 2)
  }

  /** The lamp comes nearer on the way to the figures, and also when the figures come to the card slot. */
  private get lampShare(): number {
    return Math.max(this.nearLamp, Math.min(1, Math.max(0, this.walk.x / FIGURE_PLACE.x)))
  }

  /** @param share from 0 to 1: the figures are in front of the reader */
  bringLamp(share: number) {
    this.nearLamp = share
  }

  /** The desk calls the guest from now on. Returns the function that ends it. */
  addGuest(guest: DeskGuest): () => void {
    this.guests.add(guest)
    if (this.edge !== null) this.start()
    return () => {
      this.guests.delete(guest)
      if (this.edge !== null) this.start()
    }
  }

  /** A guest has something to do. Nobody sees the desk below the window, so there it is done at once, and the room draws no frame for it. */
  wakeGuests() {
    if (this.edge !== null) this.start()
    else {
      for (const guest of this.guests) guest.step(0)
      for (const guest of this.guests) guest.show()
      if (this.isMoving) this.start()
    }
  }

  /** The thing on the rail is gone, see `RailRun.release`. */
  releaseRail() {
    this.rail.release(this.edge !== null)
    this.rail.apply()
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

  whenTurned(show: () => void) {
    this.cards.whenTurned(show)
    this.start()
  }

  dropCard(isPushed: boolean) {
    this.cards.drop(isPushed)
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

  /** Starts the motion again, for a change of the guest. */
  start() {
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const { cards, guests, walk } = this
    for (const guest of guests) guest.step(seconds)
    const { isFree } = this
    // The catch lets go first, and then the weight pulls. On a walk to the right, the thing on the rail stays beside the card.
    const isLetGo = this.rail.step(seconds, isFree && walk.wanted < 0)
    if (walk.step(seconds, isFree && (isLetGo || walk.x !== 0))) {
      this.onWalk(walk.x)
      // The label and the cork are at the card. A picture that is still in the view comes back with the next frame.
      if (!walk.isMoving && !walk.isHome) this.release()
    }
    // The slot must be in front of the reader before a card comes up.
    cards.isSlotTaken = !walk.isHome || [...guests].some((guest) => guest.holdsCards)
    cards.step(seconds)
    for (const spring of this.free()) spring.step(seconds)
    this.apply()
    this.report()
    this.onMove()
    this.motor.redraw()
    return this.isMoving
  }

  /** The springs that can move now. The other ones wait, because their part would go through another part. */
  private free(): Spring[] {
    const { slide, cover, notch } = this
    const free = [notch]
    const isCapInAir = cover.value > 0.001 && cover.value < 0.999
    if (slide.target === 1 || !isCapInAir) free.push(slide)
    // The cap goes higher than the desk top, so it moves only in front of the desk.
    if (slide.value > OUT) free.push(cover)
    else if (slide.value < 0.5) cover.jump(cover.target)
    return free
  }

  private apply() {
    this.seat()
    this.cards.apply()
    for (const guest of this.guests) guest.show()
    this.rail.apply()
    const slide = this.slide.value
    this.drawer.position.z = slide * DRAWER.travel
    const isShut = slide === 0
    // Nobody sees the plate of the slide in the shut drawer.
    if (isShut && this.inside.visible) this.plate?.texture.dispose()
    this.inside.visible = this.feltShade.visible = !isShut
    this.shadeList()
    this.drawerShade.visible = slide > 0.02
    this.drawerShade.scale.y = Math.max(0.01, slide)
    const covered = 1 - smooth(0, 0.16, slide)
    this.drawerShadow.visible = covered > 0
    this.drawerShadow.scale.y = Math.max(0.01, covered)
    const cover = this.cover.value
    const { cap } = this
    const pose = capPose(cover)
    cap.position.x = CAP.x + (BELL.x - CAP.x) * pose.way
    cap.position.y = FELT + pose.y
    this.shadeCap(pose.y)
    // The lamp is at the left. The dark edge goes away below the cap before the reader sees the felt there. The soft shadow stays.
    this.capFoot.position.x = cap.position.x + 1.8
    this.capFoot.scale.setScalar(Math.max(0.01, 1 - smooth(3, 12, pose.y)))
    this.knob.position.x = this.notch.value
    // The lamp is behind the reader, so it goes along the desk too.
    this.lightUp()
  }

  /** Moves the edge of the shadow of the desk top over the printed card. */
  private shadeList() {
    const { list, listShade } = this
    const edge = (list.position.z + this.drawer.position.z - ROOF.edge) * ROOF.slope - list.position.y
    const { soft, dark } = ROOF
    const [top, bottom] = [LIST.height / 2 - 0.5, 0.5 - LIST.height / 2]
    listShade.visible = edge - soft < top
    if (!listShade.visible) return
    const [position, uv] = [listShade.geometry.getAttribute('position'), listShade.geometry.getAttribute('uv')]
    const rows = [top, edge + soft, edge - soft].map((y) => Math.min(top, Math.max(bottom, y)))
    for (let index = 0; index < position.count; index++) {
      const y = rows[Math.floor(index / 2)] ?? bottom
      position.setY(index, y)
      uv.setXY(index, 0.5, 1 - (dark / 2) * (1 - Math.min(1, Math.max(0, (edge + soft - y) / (2 * soft)))))
    }
    position.needsUpdate = uv.needsUpdate = true
  }

  /** The shadow of the cap goes away from the lamp when the cap goes up. It falls on the felt and on the bell. The lamp is high, so it ends in front of the back of the drawer. */
  private shadeCap(lift: number) {
    const { cap, capShade, capOnBell } = this
    const high = Math.max(0, lift + 4)
    const [toLampX, toLampZ] = [LIGHT.x - cap.position.x, LIGHT.z - DRAWER.travel - BELL.z].map((way) => way / (LIGHT.y - FELT - high)) as [number, number]
    // With more distance, the edge of a shadow gets softer.
    capShade.position.x = cap.position.x - toLampX * high
    capShade.position.z = BELL.z - 3 - toLampZ * high
    capShade.scale.setScalar(1 + high / 90)
    shadeBell(capOnBell.geometry, lift / BELL.size + 1, Math.abs(cap.position.x - BELL.x) / BELL.size)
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
    // The front edge of the desk top hides the card and its words down to the same line, on the complete way of the drawer.
    const { x, y, z } = this.group.position
    const edge = this.project(x, y - TOP, z + DESK.front)
    const isShut = this.drawer.position.z === 0
    if (isShut) return { ...place, hiddenTop: LIST.height, hiddenBottom: 0 }
    const inList = (length: number) => Math.max(0, Math.min(LIST.height, length))
    // The front board and the slide stand in front of the card, and the words are hidden with it.
    const inDrawer = (dx: number, dy: number, dz: number) => this.project(x + dx, y + dy, z + dz + this.drawer.position.z)
    const rails = FELT + SLIDE.height + 1
    const upper = Math.min(...[[DRAWER.top, FRONT + 4], [DRAWER.top, APRON.z + 4], [rails, SLIDE.z - 9], [rails, SLIDE.z + 3]].map(([dy = 0, dz = 0]) => inDrawer(LIST.x, dy, dz).y))
    return { ...place, hiddenTop: inList((edge.y - top.y) / place.down[1]), hiddenBottom: inList((bottom.y - upper) / place.down[1]), ...this.knobBefore(place, inDrawer) }
  }

  /** The outline of the knob of the slide on the printed card, when the knob is in front of it. */
  private knobBefore({ x, y, right, down }: Pick<PaperPlace, 'x' | 'y' | 'right' | 'down'>, inDrawer: (x: number, y: number, z: number) => { x: number; y: number }): Pick<PaperPlace, 'cover'> {
    const { position } = this.knob
    const size = right[0] * down[1] - right[1] * down[0]
    const outline = [...KNOB.map(([r, h]) => [r, h] as const), ...[...KNOB].reverse().map(([r, h]) => [-r, h] as const)]
    const cover = outline.map(([r, h]) => {
      const point = inDrawer(position.x + r, position.y + h, position.z)
      const [dx, dy] = [point.x - x, point.y - y]
      return [LIST.width / 2 + (dx * down[1] - dy * down[0]) / size, LIST.height / 2 + (dy * right[0] - dx * right[1]) / size] as const
    })
    const isBefore = cover.some(([left, high]) => left > 0 && left < LIST.width && high > 0 && high < LIST.height)
    return isBefore ? { cover } : {}
  }

  private spot(x: number, y: number, z: number, width: number, height: number, depth: number, order: number): Hotspot {
    const low = new Vector3(x, y, z).add(this.group.position)
    return { order, box: new Box3(low, low.clone().add(new Vector3(width, height, depth))) }
  }

  /** The edge of the card, while the rest of it is in the slot. */
  get edgeSpot(): Hotspot {
    return this.spot(-CARD.width / 2, 0, -4, CARD.width, EDGE_MM, 8, 27)
  }

  /** The brass around the slot takes the card. */
  get slotSpot(): Hotspot {
    return this.spot(-SLOT.width - SLOT.rim, -4, -SLOT.depth - SLOT.rim, 2 * (SLOT.width + SLOT.rim), 7, 2 * (SLOT.depth + SLOT.rim), 22)
  }

  /** The front of the drawer. */
  get drawerSpot(): Hotspot {
    const { width, top, bottom } = DRAWER
    return this.spot(-width / 2, bottom, FRONT + this.drawer.position.z, width, top - bottom, 6, 23)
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

  /** No card is up, and the drawer is shut. */
  get isTopFree(): boolean {
    return this.cards.isAllGone && this.slide.value === 0
  }

  /** Nothing on the desk top or in front of it is in the way of the walk. */
  private get isFree(): boolean {
    return this.cards.isLow && this.slide.value === 0 && [...this.guests].every((guest) => guest.canWalk)
  }

  /** A walk that waits is no motion. What is in its way starts the desk again when it goes. */
  get isMoving(): boolean {
    return this.cards.isMoving || (this.walk.isMoving && this.isFree) || this.rail.isMoving || [...this.guests].some((guest) => guest.isMoving) || [this.slide, this.cover, this.notch].some((spring) => !spring.isAtRest)
  }

  /** For the tests: the solid parts that move. */
  get parts() {
    return { ...this.cards.groups, drawer: this.drawer, cap: this.cap, knob: this.knob }
  }

  dispose() {
    this.motor.stop(this.step)
    this.release()
    this.light.dispose()
    for (const paint of Object.values(this.paints)) paint.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** Its place counts from the middle of the view. @param share from 0 for the usual lamp of the desk to 1 for the nearer one at the figures */
export function lampAt(share: number): Omit<typeof LIGHT, 'reach'> {
  const at = (part: keyof typeof NEAR_LIGHT) => LIGHT[part] + (NEAR_LIGHT[part] - LIGHT[part]) * share
  return { x: at('x'), y: at('y'), z: at('z'), power: at('power') }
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

/** The pen lies on the desk top, a little turned. It is at the right of the place where a key board can stand, so nothing hides a part of it. */
const PEN_X = 252
function penPose(): Matrix4 {
  return at(PEN_X, 3.1, 58).multiply(new Matrix4().makeRotationY(0.5)).multiply(new Matrix4().makeRotationZ(Math.PI / 2 - 0.012))
}

/** The bottle of ink stands at the left of the card, and the reader sees two of its sides. */
const INK_PLACE = { x: -156, z: 34, turn: 0.42 } as const
const INKWELL = at(INK_PLACE.x, 0, INK_PLACE.z).multiply(new Matrix4().makeRotationY(INK_PLACE.turn))

/** The face of the engraved plate with its round corners. It covers all of the plate, so the picture of the words has no visible border. Its middle is the origin. */
function plateFace(width: number, height: number, round: number): BufferGeometry {
  const [x, y] = [width / 2, height / 2]
  const shape = new Shape()
  shape.absarc(x - round, y - round, round, 0, Math.PI / 2).absarc(round - x, y - round, round, Math.PI / 2, Math.PI)
  shape.absarc(round - x, round - y, round, Math.PI, Math.PI * 1.5).absarc(x - round, round - y, round, Math.PI * 1.5, Math.PI * 2)
  const geometry = new ShapeGeometry(shape, 6)
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
  const normal = geometry.getAttribute('normal')
  for (let index = 0; index < position.count; index++) {
    const [across, up] = [position.getX(index) / width, position.getY(index) / height]
    uv.setXY(index, across + 0.5, up + 0.5)
    const { x: nx, y: ny, z: nz } = crownNormal(across, up, PLATE_BEND)
    normal.setXYZ(index, nx, ny, nz)
  }
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(position.count).fill(1), 1))
  geometry.setAttribute('pictureRect', new BufferAttribute(new Float32Array(Array.from({ length: position.count }, () => [0, 0, 1, 1]).flat()), 4))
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
    const { cards, isDrawerOpen } = desk
    const state = isDrawerOpen ? 'tip' : desk.isCardEdge ? 'edge' : !desk.isCardUp ? 'gone' : desk.isSending ? 'sending' : 'up'
    body.setCards({ state, ...cards })
    body.setDrawer(isDrawerOpen)
    body.setSwitches(!settings.isSoundOn, notchOf(settings.motion))
  },
  describe: (body, { desk, settings, settingsModel, announce }): RoomItem[] => {
    const { view, isDrawerOpen, isCardUp, isAtKeeper, isAtRooms, hasForm } = desk
    // In the library, the bell on the bookcase stands for the desk. The slot and the drawer aren't at the keeper's side and at the figures.
    if (view === 'library' || isAtKeeper || isAtRooms) return []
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
