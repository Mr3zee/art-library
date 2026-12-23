import { Box3, BufferAttribute, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Matrix4, Mesh, PlaneGeometry, PointLight, Shape, Vector3, type BufferGeometry, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { DESK, LOOK_DOWN, type DeskPlan } from '../deskPlan.ts'
import { Spring, type Motor } from '../springs.ts'
import { addFrame, addKnob, addScrew, at, facing, points } from './furniture.ts'
import { createPaper } from './PaperSigns.ts'
import { defineObject, type Body, type BodyParts, type GrabPoint, type Hotspot, type RoomItem } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet } from './TextSheet.ts'

/** The desk goes on beyond a very wide window. */
const SIDE = 1500
const TOP = 12
/** A half of the slot in the desk top, and the brass around it. */
const SLOT = { width: 103, depth: 1.7, rim: 7 }
const CARD = { ...DESK.card, thickness: 1, corner: 4 }
const LIST = { ...DESK.list, thickness: 0.8, corner: 1.5 }
/** The desk top starts so far from the reader that nothing of the room is behind it. */
const APRON = { z: 182, depth: 12, bottom: -64 }
const DRAWER = DESK.drawer
/** The felt lies on a second floor, so the front board doesn't hide the things on it. */
const FELT = -42
/** The things in the drawer. */
const BELL = { x: -118, z: 110, radius: 19, size: 0.85 }
const CAP = { x: -68, lift: 22 }
const RAIL = { left: -32, right: 74, z: 110 }
/** The three places of the knob: calm, as the device, and lively. */
export const NOTCHES = [-18, 20, 60] as const
const LABEL = { width: 118, height: 14 }
/** The card waits so far down while the server reads it. */
const HALF_WAY = 0.62
/** The card leaves the slot before it turns. */
const TURN_LIFT = 11
/** The drawer is so far out that the desk top isn't above the bell. */
const OUT = 0.9
const GRAIN = 2.1
const LIGHT = { x: -70, y: 330, z: 290, power: 4.2, reach: 1000 }

/** Where a paper of the desk is on the window. */
export interface PaperPlace {
  /** The middle of the paper in CSS pixels, and the pixels for one millimeter. */
  x: number
  y: number
  unit: number
  /** The turn of the card, in radians. */
  angle: number
  /** The hidden parts at the upper and at the lower edge, in millimeters. */
  hiddenTop: number
  hiddenBottom: number
}

export type PaperName = 'card' | 'list'
type Project = (x: number, y: number, z: number) => { x: number; y: number; scale: number }

/** The front desk with the reader's card, and its drawer with the switches of the room. */
export class DeskObject implements Body {
  readonly group = new Group()
  onMove: () => void = () => undefined
  /** The engine sets it. */
  project: Project = () => ({ x: 0, y: 0, scale: 1 })
  private readonly card = new Group()
  private readonly drawer = new Group()
  private readonly cap = new Group()
  private readonly knob = new Group()
  private readonly light: PointLight
  private readonly veil: Mesh
  private readonly shade: Mesh
  /** What the closed drawer hides. */
  private readonly inside = new Group()
  private readonly labelMaterial: MeshStandardMaterial
  private label: Mesh | null = null
  private sheet: TextSheet | null = null
  private readonly motor: Motor
  private readonly lift = new Spring(0, 0.0006, tokens['motion.paper'])
  /** 1: the whole card is in the slot, so it isn't in front of an open book. */
  private readonly tuck = new Spring(0, 0.001, tokens['motion.paper'])
  private readonly turn = new Spring(0, 0.0008, { duration: tokens['motion.turn'] / 1000, bounce: 0 })
  private readonly slide = new Spring(0, 0.0006, tokens['motion.travel'])
  /** 0: the felt cap is beside the bell, and 1: it is on the bell. */
  private readonly cover = new Spring(0, 0.001, { duration: tokens['motion.settle'].duration, bounce: 0 })
  private readonly notch = new Spring(NOTCHES[1], 0.02, tokens['motion.pull'])
  private readonly glow = new Spring(0, 0.004, { duration: tokens['motion.light'] / 1000, bounce: 0 })
  private dark = 0
  private plan: DeskPlan | null = null
  private readonly listeners = new Map<PaperName, (place: PaperPlace) => void>()
  private onFace: (() => void) | null = null
  private onDown: (() => void) | null = null

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.labelMaterial = materials.deskLabel
    this.group.position.x = room.width / 2
    const wood = new SolidBuilder()
    const brass = new SolidBuilder()
    const width = 2 * SIDE
    wood.block({ x: -SIDE, y: -TOP, z: DESK.back, width, height: TOP, depth: -DESK.back - SLOT.depth, bevel: 1.6, grain: 'x', seed: 811 })
    wood.block({ x: -SIDE, y: -TOP, z: SLOT.depth, width, height: TOP, depth: DESK.front - SLOT.depth, bevel: 2.4, grain: 'x', seed: 823 })
    // The slot is open. Beside it, a strip of brass closes the space between the two boards.
    for (const x of [-SIDE, SLOT.width]) brass.block({ x, y: -TOP, z: -SLOT.depth, width: SIDE - SLOT.width, height: TOP, depth: 2 * SLOT.depth, bevel: 0.3, grain: 'x', seed: 4 })
    for (const z of [-SLOT.depth - SLOT.rim, SLOT.depth]) brass.block({ x: -SLOT.width - 9, y: -0.2, z, width: 2 * SLOT.width + 18, height: 1.7, depth: SLOT.rim, bevel: 0.7, grain: 'x', seed: 9 })
    for (const x of [-1, 1]) for (const z of [-1, 1]) addScrewOnTop(brass, x * (SLOT.width + 4.5), 1.5, z * (SLOT.depth + SLOT.rim / 2))

    const beside = SIDE - DRAWER.width / 2 - 2
    const front = { z: APRON.z, depth: APRON.depth, bevel: 1.2, grain: 'x' } as const
    for (const [x, seed] of [[-SIDE, 831], [DRAWER.width / 2 + 2, 837]] as const) wood.block({ ...front, x, y: APRON.bottom, width: beside, height: -TOP - APRON.bottom, seed })
    wood.block({ ...front, x: -DRAWER.width / 2 - 2, y: APRON.bottom, width: DRAWER.width + 4, height: DRAWER.bottom - 1.4 - APRON.bottom, seed: 839 })

    this.addPen(brass)
    // The desk goes down to the floor.
    wood.block({ x: -SIDE, y: -460, z: APRON.z - 8, width, height: 460 + APRON.bottom, depth: APRON.depth, bevel: 1.2, grain: 'x', seed: 843, tint: 0.9 })
    this.group.add(new Mesh(fineGrain(wood.build()), materials.deskWood), new Mesh(brass.build(), materials.brass))
    this.group.add(this.penHolder(materials.rubber))

    const body = new Mesh(roundedSheet(CARD), materials.indexCard)
    body.position.y = CARD.height / 2
    this.shade = new Mesh(new PlaneGeometry(CARD.width + 26, 44).rotateX(-Math.PI / 2).translate(0, 0.15, -12), materials.shade)
    this.card.add(body)
    this.group.add(this.card, this.shade)
    this.buildDrawer(materials)

    this.light = new PointLight(tokens['color.light'], 0, LIGHT.reach, 2)
    this.light.position.set(LIGHT.x, LIGHT.y, LIGHT.z)
    this.group.add(this.light)
    this.veil = new Mesh(new PlaneGeometry(1, 1), materials.veil)
    this.veil.visible = false
    this.group.add(this.veil)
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
    dark.add(new LatheGeometry(points([[0, 0], [16, 0], [17, 1.4], [16.4, 10], [15, 15], [12, 17.6], [0, 17.6]]), 48), at(-156, 0, 34))
    dark.add(new LatheGeometry(points([[0, -50], [1.8, -49.6], [2.4, -46], [3, 10], [2.8, 43], [0, 43]]), 24), penPose())
    return new Mesh(dark.build(), material)
  }

  private buildDrawer(materials: BodyParts['materials']) {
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
    addFrame(brass, -LABEL.width / 2 - 1.2, bottom + 20, face, LABEL.width + 2.4, LABEL.height + 2.4, 1.4)
    addKnob(brass, 0, bottom + 11, face, 4.2)
    const felt = new SolidBuilder()
    felt.block({ x: left + 6, y: FELT - 1.1, z: LIST.z + 1, width: width - 12, height: 1, depth: APRON.z - LIST.z, bevel: 0.2, grain: 'x', seed: 5 })

    // The bell of the desk.
    const dark = new SolidBuilder()
    dark.add(new CylinderGeometry(BELL.radius + 1, BELL.radius + 1.6, 3, 48).scale(BELL.size, 1, BELL.size), at(BELL.x, FELT + 1.5, BELL.z))
    brass.add(new LatheGeometry(points([[BELL.radius, 4], [BELL.radius + 0.7, 4.8], [BELL.radius - 0.4, 6.6], [16.6, 11], [12.4, 15], [6.6, 17.4], [2.2, 18], [2, 20], [3, 21], [2.8, 22.6], [0, 23.2]]), 56).scale(BELL.size, BELL.size, BELL.size), at(BELL.x, FELT, BELL.z))
    // Its cap of felt.
    const cloth = new SolidBuilder()
    const outer = [[BELL.radius + 2.4, 0.2], [BELL.radius + 4.4, 1], [BELL.radius + 4.4, 3.4], [BELL.radius + 2.6, 4.4], [BELL.radius + 2.2, 8], [18.6, 15], [13.4, 20.6], [6, 23.8], [3.2, 24.2], [4.4, 25.8], [3.6, 27.6], [0, 28.2]] as const
    cloth.add(new LatheGeometry(points(outer), 48), at(0, 0, 0))
    cloth.add(new LatheGeometry(points([[BELL.radius + 1.6, 0.2], [BELL.radius + 1.6, 8], [17.8, 14.4], [0, 23.8]]).reverse(), 48), at(0, 0, 0))
    this.cap.add(new Mesh(cloth.build(), materials.padFelt))
    this.cap.scale.setScalar(BELL.size)
    this.cap.position.set(CAP.x, FELT, BELL.z)

    // The slide with three notches.
    const { left: from, right: to, z } = RAIL
    dark.block({ x: from - 5, y: FELT, z: z - 13, width: to - from + 10, height: 5, depth: 26, bevel: 1.2, grain: 'x', seed: 21 })
    brass.block({ x: from, y: FELT + 4.6, z: z - 9, width: to - from, height: 1.4, depth: 5.6, bevel: 0.4, grain: 'x', seed: 22 })
    brass.block({ x: from, y: FELT + 4.6, z: z + 3.4, width: to - from, height: 1.4, depth: 5.6, bevel: 0.4, grain: 'x', seed: 23 })
    for (const x of [from + 4, to - 4]) for (const side of [-6.2, 6.2]) addScrewOnTop(brass, x, FELT + 6, z + side)
    for (const x of NOTCHES) dark.block({ x: x - 0.6, y: FELT + 5.2, z: z - 9, width: 1.2, height: 1, depth: 5.6, bevel: 0.1, grain: 'z', seed: 24 })
    const knob = new SolidBuilder()
    knob.add(new LatheGeometry(points([[0, 0], [2.4, 0], [2.4, 3], [6.4, 4], [7, 6], [6.4, 9], [4.6, 11.6], [0, 12.6]]), 36), at(0, 0, 0))
    this.knob.add(new Mesh(knob.build(), materials.brass))
    this.knob.position.set(NOTCHES[1], FELT + 4.6, z)

    const list = new Mesh(roundedSheet(LIST), materials.indexCard)
    list.position.set(LIST.x, LIST.bottom + LIST.height / 2, LIST.z)
    this.inside.add(new Mesh(felt.build(), materials.padTin), new Mesh(dark.build(), materials.rubber), this.cap, this.knob, list)
    drawer.add(new Mesh(fineGrain(wood.build()), materials.deskWood), new Mesh(brass.build(), materials.brass), this.inside)
    this.group.add(drawer)
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.sheet?.texture.dispose()
    if (this.label) {
      this.drawer.remove(this.label)
      this.label.geometry.dispose()
    }
    this.sheet = new TextSheet([{ ...LABEL, text: 'Sounds & motion', size: 10.4, font: 'font.typewriter', lines: 1 }], density * 1.5)
    this.labelMaterial.map = this.sheet.texture
    this.labelMaterial.needsUpdate = true
    this.label = new Mesh(createPaper(LABEL.width, LABEL.height, this.sheet.rectOf(0)), this.labelMaterial)
    this.label.position.set(0, DRAWER.bottom + 21.2 + LABEL.height, APRON.z + 15.6)
    this.drawer.add(this.label)
  }

  setPlan(plan: DeskPlan) {
    this.plan = plan
    const { distance, above } = plan
    // The dark air of an open book covers the visible strip of the desk in the library view.
    const z = DESK.front + 8
    const top = above.library * (1 - (distance - z) / (distance - DESK.back))
    this.veil.position.set(0, top - 100, z)
    this.veil.scale.set(2 * SIDE, 200, 1)
    this.apply()
  }

  /** The place of the desk top in front of the camera. */
  place(y: number, z: number) {
    this.group.position.y = y
    this.group.position.z = z
    this.group.updateMatrixWorld()
    // In the library view, the drawer is below the window.
    this.drawer.visible = this.project(this.group.position.x, y - TOP, z + DESK.front).y < window.innerHeight
    this.report()
  }

  /** @param state the card is up, half in the slot, or down with only its name line above the desk */
  setCard(state: 'up' | 'sending' | 'down') {
    const target = { up: 1, sending: HALF_WAY, down: 0 }[state]
    if (this.lift.target === target) return
    playSound(target === 1 ? 'slide-out' : state === 'sending' ? 'paper' : 'label', { weight: 0.1 })
    this.lift.aim(target)
    this.start()
  }

  setTucked(isTucked: boolean) {
    if (this.tuck.target === Number(isTucked)) return
    this.tuck.aim(Number(isTucked))
    this.start()
  }

  /** The state at the start, before the room is visible. */
  jump() {
    for (const spring of [this.lift, this.tuck, this.turn, this.slide, this.cover, this.notch, this.glow]) spring.jump(spring.target)
    this.start()
  }

  /** @param onFace the other side of the card looks to the reader now */
  turnCard(onFace: () => void) {
    this.onFace?.()
    this.onFace = null
    if (this.lift.target === 0 || prefersReducedMotion()) {
      onFace()
      return
    }
    playSound('paper')
    this.onFace = onFace
    this.turn.jump(0)
    this.turn.aim(1)
    this.start()
  }

  /** Calls the listener when the card is down. */
  whenDown(listener: () => void) {
    this.onDown = listener
    if (this.lift.isAtRest && this.lift.target === 0) this.reachDown()
  }

  private reachDown() {
    const { onDown } = this
    this.onDown = null
    onDown?.()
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

  /** @param share the part of the light of the desk that is missing, while the room is dark at the start */
  setDark(share: number) {
    if (this.dark === share) return
    this.dark = share
    this.apply()
  }

  setVeiled(isVeiled: boolean) {
    this.veil.visible = isVeiled
  }

  private start() {
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    for (const spring of this.free()) spring.step(seconds)
    if (this.onFace && this.turn.value >= 0.5) {
      const { onFace } = this
      this.onFace = null
      onFace()
    }
    if (this.turn.isAtRest && this.turn.value === 1) this.turn.jump(0)
    // The card went down before it could turn.
    if (this.lift.target < 1 && this.lift.isAtRest && this.turn.target === 1 && this.turn.value === 0) {
      this.turn.jump(0)
      this.onFace?.()
      this.onFace = null
    }
    if (this.onDown && this.lift.target === 0 && this.lift.isAtRest) this.reachDown()
    this.apply()
    this.report()
    this.onMove()
    this.motor.redraw()
    return this.isMoving || !this.glow.isAtRest
  }

  /** The springs that can move now. The other ones wait, because their part would go through another part. */
  private free(): Spring[] {
    const { lift, tuck, turn, slide, cover, notch, glow } = this
    const free = [notch, glow]
    const isTurning = turn.value > 0 && turn.value < 1
    if (!isTurning) free.push(lift, tuck)
    // The card turns only when it can leave the slot.
    if (isTurning || (turn.target === 1 && lift.target === 1 && lift.value > 0.99 && tuck.value < 0.01)) free.push(turn)
    const isCapInAir = cover.value > 0.001 && cover.value < 0.999
    if (slide.target === 1 || !isCapInAir) free.push(slide)
    // The cap goes higher than the desk top, so it moves only in front of the desk.
    if (slide.value > OUT) free.push(cover)
    else if (slide.value < 0.5) cover.jump(cover.target)
    return free
  }

  private apply() {
    const turn = this.turn.value
    // Up out of the slot, around, and down again.
    const out = smooth(0, 0.22, turn) * (1 - smooth(0.78, 1, turn))
    const tip = this.plan?.tip ?? 40
    const low = tip - CARD.height
    this.card.position.y = low + (-DESK.inSlot - low) * this.lift.value - (tip + 1) * this.tuck.value + out * TURN_LIFT
    this.card.rotation.y = this.angle
    // In the library view, the edge of the desk hides it.
    this.shade.visible = this.lift.value > 0
    this.drawer.position.z = this.slide.value * DRAWER.travel
    this.inside.visible = this.slide.value > 0
    const cover = this.cover.value
    this.cap.position.x = CAP.x + (BELL.x - CAP.x) * smooth(0.2, 0.8, cover)
    this.cap.position.y = FELT + CAP.lift * smooth(0, 0.3, cover) * (1 - smooth(0.7, 1, cover)) + 1.8 * smooth(0.7, 1, cover)
    this.knob.position.x = this.notch.value
    const { x, y, z, power } = LIGHT
    this.light.intensity = power * Math.max(0, this.glow.value) * (1 - this.dark) * (x * x + y * y + z * z)
  }

  /** One side of the card looks like the other one, so the second half of the turn starts at -90 degrees. */
  private get angle(): number {
    const turn = smooth(0.2, 0.8, this.turn.value)
    return (turn < 0.5 ? turn : turn - 1) * Math.PI
  }

  listen(name: PaperName, listener: (place: PaperPlace) => void): () => void {
    this.listeners.set(name, listener)
    this.report()
    return () => {
      this.listeners.delete(name)
    }
  }

  private report() {
    for (const [name, listener] of this.listeners) listener(this.placeOf(name))
  }

  placeOf(name: PaperName): PaperPlace {
    const { x, y, z } = this.group.position
    if (name === 'card') {
      const bottom = this.card.position.y
      const place = this.project(x, y + bottom + CARD.height / 2, z + CARD.thickness / 2)
      return { ...place, unit: place.scale, angle: this.angle, hiddenTop: 0, hiddenBottom: Math.max(0, 1.6 - bottom) }
    }
    const depth = this.drawer.position.z + LIST.z + LIST.thickness / 2
    const place = this.project(x + LIST.x, y + LIST.bottom + LIST.height / 2, z + depth)
    // The desk top hides the card until the drawer is out.
    const edge = this.project(x, y - TOP, z + DESK.front)
    const top = place.y - (LIST.height / 2) * place.scale
    const hidden = depth > DESK.front ? 0 : LIST.height
    return { ...place, unit: place.scale, angle: 0, hiddenTop: Math.max(hidden, Math.min(LIST.height, (edge.y - top) / place.scale)), hiddenBottom: 0 }
  }

  private spot(x: number, y: number, z: number, width: number, height: number, depth: number, order: number): Hotspot {
    const low = new Vector3(x, y, z).add(this.group.position)
    return { order, box: new Box3(low, low.clone().add(new Vector3(width, height, depth))) }
  }

  /** The visible part of the card. */
  get cardSpot(): Hotspot {
    const bottom = Math.max(0, this.card.position.y)
    return this.spot(-CARD.width / 2, bottom, -2, CARD.width, this.card.position.y + CARD.height - bottom, 4, 21)
  }

  /** The brass around the slot takes the card. */
  get slotSpot(): Hotspot {
    return this.spot(-SLOT.width - 9, -2, -SLOT.depth - SLOT.rim, 2 * SLOT.width + 18, 5, 2 * (SLOT.depth + SLOT.rim), 22)
  }

  /** The front of the drawer. In the library view, the desk top stands for it. */
  drawerSpot(isInView: boolean): Hotspot {
    const { width, top, bottom } = DRAWER
    if (isInView) return this.spot(-width / 2, bottom, APRON.z + 12 + this.drawer.position.z, width, top - bottom, 6, 23)
    const reach = this.plan ? this.plan.distance * 0.24 : SIDE
    return this.spot(-reach, -4, DESK.back, 2 * reach, 4, -DESK.back * 1.4, 20)
  }

  get bellSpot(): Hotspot {
    const left = BELL.x - BELL.radius - 5
    const right = (this.cover.target === 1 ? BELL.x : CAP.x) + BELL.radius + 5
    return this.spotBelow(left, right, BELL.z, 22, 20)
  }

  get slideSpot(): Hotspot {
    return this.spotBelow(RAIL.left - 5, RAIL.right + 5, RAIL.z, 15, 13)
  }

  /** A thing in the drawer. The reader looks at it from above, so its front edge is lower on the window than its middle. */
  private spotBelow(left: number, right: number, z: number, height: number, radius: number): Hotspot {
    const low = radius * LOOK_DOWN
    return this.spot(left, FELT - low, this.drawer.position.z + z, right - left, height + low, 1, 24)
  }

  /** The nearest notch to a point of the window, from 0 to 1. */
  notchAt(x: number): number {
    const z = this.drawer.position.z + RAIL.z
    const distances = NOTCHES.map((notch) => Math.abs(this.project(this.group.position.x + notch, this.group.position.y + FELT + 10, this.group.position.z + z).x - x))
    return distances.indexOf(Math.min(...distances))
  }

  get isMoving(): boolean {
    return [this.lift, this.tuck, this.turn, this.slide, this.cover, this.notch].some((spring) => !spring.isAtRest)
  }

  /** For the tests: the boxes of the solid parts that move, in the space of the desk. */
  get parts() {
    return { card: this.card, drawer: this.drawer, cap: this.cap, knob: this.knob }
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.light.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

const smooth = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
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

/** A sheet of stiff paper with round corners. Its middle is at the origin. */
function roundedSheet({ width, height, thickness, corner }: { width: number; height: number; thickness: number; corner: number }): BufferGeometry {
  const [x, y] = [width / 2, height / 2]
  const shape = new Shape()
  shape.moveTo(-x + corner, -y)
  shape.lineTo(x - corner, -y).quadraticCurveTo(x, -y, x, -y + corner)
  shape.lineTo(x, y - corner).quadraticCurveTo(x, y, x - corner, y)
  shape.lineTo(-x + corner, y).quadraticCurveTo(-x, y, -x, y - corner)
  shape.lineTo(-x, -y + corner).quadraticCurveTo(-x, -y, -x + corner, -y)
  const geometry = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -thickness / 2)
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < position.count; index++) uv.setXY(index, position.getX(index) / 1300, position.getY(index) / 325)
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(position.count).fill(1), 1))
  return geometry
}

/** The desk is nearer than the bookcase, and its wood has the same grain on the window. */
function fineGrain(geometry: BufferGeometry): BufferGeometry {
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * GRAIN, uv.getY(index) * GRAIN)
  return geometry
}

const SPEEDS = ['REDUCED', 'SYSTEM', 'FULL'] as const
const SPEED_TEXTS = ['Calm: things move without a swing', 'As this device', 'Lively: everything swings']

/** The names of the items at the desk. The other ones wait while the reader is there. */
export const isDeskItem = (name: string) => name.startsWith('desk')

export const desk = defineObject({
  create: (parts) => new DeskObject(parts),
  update: (body, { desk, settings, isReady }) => {
    body.setCard(desk.isCardUp ? (desk.isSending ? 'sending' : 'up') : 'down')
    body.setTucked(desk.isBookOut)
    body.setDrawer(desk.isDrawerOpen)
    body.setSwitches(!settings.isSoundOn, notchOf(settings.motion))
    body.setLight(desk.view !== 'library' ? 1 : settings.isLampOn && isReady ? 0.62 : 0.3)
  },
  describe: (body, { desk, settings, settingsModel, announce }): RoomItem[] => {
    const { view, isDrawerOpen, isOut, isCardUp } = desk
    const isHere = view !== 'library'
    const spot = (find: (body: DeskObject) => Hotspot) => () => (body ? find(body) : null)
    const items: RoomItem[] = []
    if (!isOut) {
      items.push({
        role: 'button',
        name: 'desk-card',
        label: `Reader's card of ${desk.readerName}, at the front desk`,
        isExpanded: isCardUp,
        hotspot: spot((each) => each.cardSpot),
        use: isCardUp ? desk.leave : desk.raiseCard,
      })
    } else {
      items.push({ role: 'button', name: 'desk-slot', label: 'Slot of the desk: hand in the card', hotspot: () => (isDrawerOpen ? null : (body?.slotSpot ?? null)), use: desk.handIn })
    }
    items.push({
      role: 'button',
      name: 'desk-drawer',
      label: 'Drawer of the desk: sounds and motion',
      isExpanded: isDrawerOpen,
      hotspot: spot((each) => each.drawerSpot(isHere)),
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
      announce(SPEED_TEXTS[value] ?? '')
    }
    items.push(
      {
        role: 'switch',
        name: 'desk-bell',
        label: 'Sounds. The felt cap on the bell turns them off.',
        isOn: settings.isSoundOn,
        hotspot: spot((each) => each.bellSpot),
        use: desk.toggleSound,
      },
      {
        role: 'slider',
        name: 'desk-slide',
        label: 'Motion',
        value: notch,
        last: SPEEDS.length - 1,
        valueText: SPEED_TEXTS[notch] ?? '',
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
