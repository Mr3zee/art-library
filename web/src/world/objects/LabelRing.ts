import { Box3, BoxGeometry, BufferAttribute, BufferGeometry, Group, MathUtils, Matrix4, Mesh, Vector3, type Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { SOLID } from '../solidMarks.ts'
import { HAND_Z, type Room } from '../room.ts'
import { BentPaper, finePaper } from '../papers/finePaper.ts'
import { tearAfter, tornPoint, RIP_FROM, RIP_TO, type Piece } from '../papers/tearing.ts'
import { seedOf } from '../papers/tearLine.ts'
import { Glide, SoftSpring, Spring, type Motor } from '../springs.ts'
import { BESIDE_MM, stopBeside } from './besideWheel.ts'
import { BODY_MIDDLE, buildBodyShade, buildCardShade, buildCase, buildCaseShade, buildCaseShadow, buildLeafShadow, CARD, CASE, CASE_DEPTH, CASE_END, tearAt, WINDOW, type Rect } from './caseForm.ts'
import { cardPose, casePose, comingFrom, labelPose, LOOSE, raiseOf, restOf, uncovered, type Pose } from './caseMoves.ts'
import { CRATE, crateFront } from './crateForm.ts'
import { joinGeometries } from './joinGeometries.ts'
import { labelPaper, labelSize, lowestInHand } from './labelForm.ts'
import { aboveCrate, shareAbove } from './overCrate.ts'
import { buildSheet, createPaper, PAPER_MM } from './paperSheet.ts'
import { buildPin } from './ringForm.ts'
import { freeBelow, hookOf, RING_HANG_MM, sparePin } from './ringPlace.ts'
import { planCases, RING_CASES, RING_LOW, RING_MIDDLE } from './ringPlan.ts'
import { defineObject, type Body, type BodyParts, type GrabPoint, type Hotspot } from './RoomObject.ts'
import type { SpareLabel } from './SpareLabel.ts'
import { buildHook, buildHookShadow, buildRing, buildRingShadow, buildTwine, twineLength } from './tagRing.ts'
import { tornPose } from './tornTag.ts'

/** The label goes to the side and down when it is in front of the crate and its tag, and back only this near to its place. */
const FREE_Z = CRATE.back + CRATE.depth + 6
/** The label goes in front of the wheel when it is this near to its depth there. */
const CLEAR_MM = 1
const NEAR_MM = 1
/**
 * The ring and each new case come from above the room, between the back of the crate and the things on the wall. So the things in the crate can have any height.
 * See `comingFrom`. In seconds, the time is the one of the complete way.
 */
const COMES = { above: 40, z: CRATE.back - 28, seconds: 1.2 }
/** A label comes out of its case in this time, or goes in, in seconds. The hand waits for it, so it is faster for the hand by `HAND_PACE`. */
const OUT_SECONDS = 1.15
const HAND_PACE = 1.5
/** The label in the hand is back when it is so near to its place in front of the case, in millimeters. Its way into the case takes the rest away. */
const BACK_MM = 3
/** The empty ring hangs still for this time before it leaves, in seconds. */
const EMPTY_SECONDS = 0.45
/** A torn case is behind the crate at this height below the hook. */
const GONE_MM = 300
/**
 * The papers on the ring lie on each other with less air than a light needs for a shadow: with `bias` and `normalBias` in `beams.ts`, that is 5 to 7 mm. So each
 * paper is so much nearer to the light in the picture of the shadows. It is less than the light needs, so no paper is in its own shadow. A paper that comes off the
 * wall has enough air, and it tilts, so it needs all of the bias itself: from `from` to `to` in front of the hook, the lift goes away.
 */
const SHADOW_LIFT = { mm: 3.9, from: 8, to: 16 } as const
/**
 * The soft shadow of the chosen case and of its card on the labels right behind them. It lies so far to the left and down, and behind the paper. It comes out from
 * behind the paper while the paper leaves the other ones, and at first it is by `hidden` smaller at each side.
 */
const CLOSE_SHADE = { x: -2.6, y: -3.4, behind: 0.4, hidden: 6 } as const
/** So far in front of the labels, a part that falls has no close shadow on them. */
const FREE_MM = 12
/** A shorter way of the hand is a click. */
const DRAG_MM = 9
/** One step of a case starts when the step before it is so near to its end. The reader sees no rest between them. */
const ALMOST = 0.03
const NOWHERE: Rect = [0, 0, 0, 0]
/**
 * One hand holds the upper end of the level case at its twine, and the other one pulls at the long part. The tear goes from the upper edge to the lower one, and
 * the long part turns down around the end of the tear by its weight.
 */
const PULLED: Piece = { length: CASE.width, wide: 90, opens: 0.17, bow: 7, pull: 5 }
/** The middle height of its tear, from the middle of the long part. */
const BODY_TOP = BODY_MIDDLE - CASE_END
/** A torn case bends, so it has no longer edge than this. */
const FINE = 8
/** The card with the question has another part of the paper than all labels. */
const CARD_SEED = 41

export interface OldLabel {
  id: string
  name: string
}

/** The spare label prints the names of the old ones. */
type SpareText = Pick<SpareLabel, 'onPrint' | 'setNames' | 'rectOf' | 'patch'>

/** The large part of a torn case while it falls. */
interface TornPart {
  label: OldLabel
  /** The time since the tear began. */
  seconds: number
  group: Group
  body: Mesh
  /** The two forms of the body bend: the one of the picture and the one of its shadow. */
  paper: BentPaper | null
  /** The place of the middle of the part when it came off. */
  from: Pose
  /** The card with the question was out of the case, and it falls with it. This is its place from the middle of the part. */
  card: Pose | null
}

/** A case on the ring. It keeps its place between the other ones as long as it is on the ring. */
interface RingCase {
  seed: number
  /** The case is on the ring, also without a label. */
  isHung: boolean
  /** The reader tore the case off, and its upper end is still on the ring. */
  isStub: boolean
  /** The line of its last tear. It comes from the ID of the label. */
  tornSeed: number
  /** The label in the case. */
  label: OldLabel | null
  /** A label is on its way to this case. */
  isExpected: boolean
  /** The way of a new case from above the room to the ring, see `comingFrom`. */
  comes: Glide
  /** The other cases keep their places until this new case goes between them. */
  isNew: boolean
  /** The label can start on its way to this case. */
  onReady: (() => void) | null
  onFree: (() => void) | null
  torn: TornPart | null
  /** Its place in the fan. */
  rest: Record<keyof Pose, Spring>
  /** The place of its loop on the wire of the ring. */
  on: Spring
  sway: Spring
  /** See `casePose`. */
  front: SoftSpring
  shown: SoftSpring
  /** See `labelPose`. */
  out: Glide
  mesh: Mesh
  strip: Mesh
  twine: Mesh
  /** What the meshes show now. */
  printed: string
  tied: string
}

/**
 * The form of a part before it has one. It has normals as all papers have: three.js compiles an own shader for a form without them, also when it is empty,
 * and nobody ever sees it.
 */
const nothingYet = () => new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(), 3)).setAttribute('normal', new BufferAttribute(new Float32Array(), 3))

/**
 * The labels of the removed shelves on a brass ring. The ring hangs on a hook in the wall, and it is there only while it has a label. Each label is in a case
 * with the form of a luggage tag. A label comes from its shelf, and the user can pull the newest one back to a shelf. From near, the case that the reader
 * chose swings up level, and a card with the question about it comes out of its open end.
 */
export class LabelRing implements Body {
  readonly group = new Group()
  private readonly box: Box3
  private readonly hook: Vector3
  /** See `freeBelow`. */
  private readonly free: number
  /** The upper edge of the room, from the hook. */
  private readonly top: number
  /** The ring with all its cases. The origin is the place where it rests on the hook. */
  private readonly onHook = new Group()
  private readonly swinging = new Group()
  private readonly swing = new Spring(0, 0.002, tokens['motion.swing'])
  /** From 0 for a ring above the room to 1 for a ring on its hook. */
  private readonly there = new Glide(0, COMES.seconds)
  private readonly x = new Spring(0, 0.1, tokens['motion.follow'])
  private readonly y = new Spring(0, 0.1, tokens['motion.follow'])
  private readonly z = new Spring(0, 0.1, { ...tokens['motion.settle'], bounce: 0 })
  private readonly materials: BodyParts['materials']
  private readonly motor: Motor
  /** From the first one to the last one. The ones on the ring are always before the other ones. */
  private cases: readonly RingCase[]
  /** The card with the question of the chosen case. Its front leaf turns around the fold. */
  private readonly card = new Group()
  private readonly leaf = new Group()
  /** See `CLOSE_SHADE`. Only one case is in front of the other ones at a time. */
  private readonly caseShade: Mesh
  private readonly caseShades = { whole: buildCaseShade(), torn: buildBodyShade() }
  private readonly cardShade: Mesh
  /** At rest, all brass is one drawing with the hook, and all cases are one with their twine. In a motion, each case has its own ones. */
  private readonly hookMesh: Mesh
  private readonly ringMesh: Mesh
  private readonly allBrass: Mesh
  private readonly allPapers: Mesh
  private isApart = true
  private labels: readonly OldLabel[] = []
  /** The reader is near the ring. */
  private isNear = false
  private chosenId: string | null = null
  /** The label that the hand gave to a shelf. */
  private takenId: string | null = null
  private hand: GrabPoint | null = null
  private readonly cart: Room['cart']
  /** The time that the ring is without a label, in seconds. */
  private emptySeconds = 0
  /** A label on its way to a shelf. The ring shows it until it is in front of the furniture, because the labels of the shelves have the light of the bookcase. */
  private leaving: (OldLabel & { place: Vector3 }) | null = null
  private readonly leavingPaper: Mesh
  private spare: SpareText | null = null
  private isFirst = true
  onMove: () => void = () => undefined
  /** The depth in front of the furniture between two places. The low counter counts only for a thing that is lower than its top. */
  clearAt: (left: number, right: number, bottom?: number) => number = () => 0
  /** The highest thing in the crate between two places. */
  topInCrate: (left: number, right: number) => number = () => -Infinity
  /** The label in the hand is so much higher over the crate than at its place, see `aboveCrate`. */
  private higher = 0
  /** The floor, from the hook. */
  private readonly floor: number
  private onPose: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.materials = materials
    this.motor = motor
    this.hook = hookOf(room)
    this.cart = room.cart
    const { box: { top }, z: front } = crateFront(room)
    this.free = freeBelow(room, { top, back: CRATE.back, front })
    this.top = room.height - this.hook.y
    this.floor = room.floor - this.hook.y
    const half = CASE.width * 1.5
    this.box = new Box3(this.hook.clone().add(new Vector3(-half, -RING_HANG_MM, -14)), this.hook.clone().add(new Vector3(half, RING_MIDDLE, 8)))
    const pin = sparePin(room).sub(this.hook)
    const hook = joinGeometries([buildHook(), buildPin('spareLabel').translate(pin.x, pin.y, pin.z)])
    const hookShadow = [...buildHookShadow(), new BoxGeometry(2, 2, 6).translate(pin.x, pin.y, pin.z - 3)]
    this.hookMesh = withOwnShadow(new Mesh(joinWithShadow([hook], hookShadow), materials.ringBrass))
    this.ringMesh = new Mesh(buildRing(), materials.ringBrass)
    this.allBrass = withOwnShadow(new Mesh(joinWithShadow([this.ringMesh.geometry, hook], [buildRingShadow(), ...hookShadow]), materials.ringBrass))
    this.allPapers = this.createPaper()
    this.leavingPaper = new Mesh(nothingYet(), materials.oldLabel)
    this.cases = Array.from({ length: RING_CASES }, (_, index) => this.createCase(index + 1))
    this.leaf.position.x = -CARD.wide / 2
    this.leaf.add(this.createPaper())
    this.card.add(this.createPaper(), this.leaf)
    this.swinging.add(this.ringMesh, this.allPapers, ...this.cases.flatMap(({ mesh, strip, twine }) => [mesh, strip, twine]), this.card)
    this.onHook.add(this.hookMesh, this.allBrass, this.swinging)
    this.onHook.position.copy(this.hook)
    this.group.add(this.onHook, this.leavingPaper)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    for (const mesh of [this.hookMesh, this.allBrass]) mesh.onBeforeRender = materials.lightBrass
    for (const { twine } of this.cases) {
      // The shadow of a thread is thinner than a point of the shadow picture.
      twine.castShadow = false
      twine.userData[SOLID] = true
    }
    this.caseShade = new Mesh(this.caseShades.whole, materials.shade)
    this.cardShade = new Mesh(buildCardShade(), materials.shade)
    this.swinging.add(this.caseShade, this.cardShade)
    this.hookMesh.name = 'the hook and the nail'
    this.allBrass.name = 'the ring, the hook, and the nail'
    this.leavingPaper.visible = false
    this.placeAll()
  }

  /** An empty paper. Its form comes from `printed`. */
  private createPaper(): Mesh {
    return withOwnShadow(new Mesh(printed(nothingYet(), nothingYet()), this.materials.oldLabel), this.hook.z)
  }

  private createCase(seed: number): RingCase {
    const still = { ...tokens['motion.settle'], bounce: 0 }
    const soft = (value: number) => new SoftSpring(value, 0.003, tokens['motion.tuck'], tokens['motion.near-take'])
    const createMesh = () => new Mesh(nothingYet(), this.materials.oldLabel)
    return {
      seed, isHung: false, isStub: false, tornSeed: 0, label: null, isExpected: false, isNew: false, comes: new Glide(1, COMES.seconds), onReady: null, onFree: null, torn: null, printed: '', tied: '',
      rest: { x: new Spring(0, 0.05, tokens['motion.settle']), y: new Spring(0, 0.05, tokens['motion.settle']), z: new Spring(0, 0.05, still), turn: new Spring(0, 0.002, still) },
      on: new Spring(0, 0.02, still),
      sway: new Spring(0, 0.002, tokens['motion.swing']),
      front: new SoftSpring(0, 0.004, still, tokens['motion.take'] / 2),
      shown: soft(0),
      out: new Glide(0, OUT_SECONDS),
      mesh: this.createPaper(), strip: createMesh(), twine: createMesh(),
    }
  }

  /** `null` while there is nothing to press. */
  get hotspot(): Hotspot | null {
    if (this.newest === null || this.isNear) return null
    return {
      order: 1,
      box: this.box,
      onHover: (isHovered) => {
        if (isHovered) this.touch(0.5)
      },
    }
  }

  private get hung(): readonly RingCase[] {
    return this.cases.filter(({ isHung }) => isHung)
  }

  /** The case with the newest label that is on the ring now. */
  private get newest(): RingCase | null {
    for (const { id } of this.labels) {
      const one = this.caseOf(id)
      if (one && !one.isExpected) return one
    }
    return null
  }

  private caseOf(id: string): RingCase | null {
    return this.cases.find(({ label }) => label?.id === id) ?? null
  }

  get frontId(): string | null {
    return this.newest?.label?.id ?? null
  }

  /** The IDs of the labels from the first case to the last one. */
  get order(): readonly string[] {
    return this.cases.flatMap(({ label }) => (label ? [label.id] : []))
  }

  /** The middle of a label in front of its case. */
  get place(): Vector3 {
    return this.hook.clone().add(new Vector3(LOOSE.x, LOOSE.y, LOOSE.z))
  }

  /** The hook, where the ring rests. */
  get middle(): Vector3 {
    return this.hook.clone()
  }

  /** The lowest place of all cases, from the hook, after the current motion. */
  get bottom(): number {
    return this.plan.bottom
  }

  /** The words for the reader follow the cases, see `OldLabels.tsx`. @returns ends it */
  watch(onPose: () => void): () => void {
    this.onPose = onPose
    onPose()
    return () => {
      if (this.onPose === onPose) this.onPose = () => undefined
    }
  }

  /** The case of this label swings up level, and its card with the question comes out. @param id `null` for no case */
  choose(id: string | null) {
    if (id === this.chosenId) return
    this.chosenId = id
    this.motor.start(this.step)
  }

  /** The middle of a label in its fan, from the hook, or of the open card of the chosen case. @param id `null` for the chosen one */
  middleOf(id: string | null): { x: number; y: number } {
    const chosen = this.chosenId === null ? null : this.caseOf(this.chosenId)
    const one = id === null || id === this.chosenId ? null : this.caseOf(id)
    if (one) return { x: one.rest.x.target, y: one.rest.y.target + WINDOW.y }
    const { x, y } = this.cases.find((each) => each === chosen)?.rest ?? this.cases[0]?.rest ?? { x: null, y: null }
    return cardPose({ ...NO_POSE, x: x?.target ?? 0, y: y?.target ?? 0 }, 1, 1)
  }

  private get plan() {
    return planCases(this.hung.length, this.free)
  }

  /**
   * @param labels the newest one first
   * @param spare it has the picture with the names
   * @param lastTornId the reader threw this label away
   */
  setLabels(labels: readonly OldLabel[], spare: SpareText, isNear: boolean, lastTornId: string | null) {
    // Each render of the room comes here, also when only the friends are new. The same labels draw no frame.
    if (keyOf(labels) === keyOf(this.labels) && this.spare === spare && this.isNear === isNear) return
    if (this.spare !== spare) {
      this.spare = spare
      spare.onPrint = () => {
        this.printAll()
        this.build()
      }
    }
    if (this.takenId !== null && labels.map(({ id }) => id).join() !== this.labels.map(({ id }) => id).join()) this.takenId = null
    this.labels = labels
    this.isNear = isNear
    for (const one of this.cases) {
      const { label } = one
      if (!label) continue
      const now = labels.find(({ id }) => id === label.id)
      if (now) one.label = now
      else if (label.id === lastTornId && !this.isFirst) this.tear(one, label)
      else this.empty(one)
    }
    // The oldest label is in the first case.
    for (const label of [...labels].reverse()) {
      if (this.caseOf(label.id) || label.id === this.takenId) continue
      const one = this.cases.find((each) => each.isExpected && !each.label) ?? this.freeCase
      if (!one) continue
      this.hangUp(one)
      one.label = label
    }
    this.setNames()
    this.printAll()
    this.build()
  }

  /** The case stays on the ring for the next label. */
  private empty(one: RingCase) {
    Object.assign(one, { label: null, onFree: null })
    // The server gives a label that is on its way its own ID, and this label still has to go in.
    if (!one.isExpected) one.out.jump(0)
  }

  /** An empty case on the ring, or a new one. If all others are in use, a new case takes the place of the upper end of a torn one. */
  private get freeCase(): RingCase | null {
    const free = this.cases.filter(({ label, isExpected, torn }) => !label && !isExpected && !torn)
    return free.find(({ isStub }) => !isStub) ?? free[0] ?? null
  }

  private setNames() {
    const all = [...this.labels, ...(this.leaving ? [this.leaving] : []), ...this.cases.flatMap(({ torn }) => (torn ? [torn.label] : []))]
    this.spare?.setNames([...new Set(all.map(({ name }) => name))].sort())
  }

  /**
   * A label will come to the ring.
   *
   * @param onReady the label can start: its case hangs on the ring. So only one thing moves at a time
   * @returns call it when the label is there
   */
  expect(onReady: () => void): () => void {
    const one = this.freeCase
    if (one) {
      one.isExpected = true
      one.out.jump(1)
      this.hangUp(one)
    }
    if (one && !this.isOnRing(one)) one.onReady = onReady
    else onReady()
    this.build()
    return () => {
      if (!one) return
      one.isExpected = false
      one.onReady = null
      if (!one.label) one.out.jump(0)
      this.build()
    }
  }

  /** A new case comes with the ring. If the ring is there already, the case comes down alone and hangs itself on it. The ring never leaves the wall for it. */
  private hangUp(one: RingCase) {
    if (one.isHung && !one.isStub) return
    const isRingThere = !this.isFirst && (this.there.value > 0 || this.there.target === 1)
    // The upper end of a torn case goes up first, see `aimWay`.
    if (one.isStub && isRingThere) return
    Object.assign(one, { isHung: true, isStub: false, isNew: isRingThere })
    one.comes.jump(isRingThere ? 0 : 1)
    one.front.jump(one.isExpected || isRingThere ? 1 : 0)
    this.aimRest()
    settleRest(one)
  }

  private isOnRing({ isHung, isStub, comes }: RingCase): boolean {
    return isHung && !isStub && comes.value === 1 && this.there.isAtRest && this.there.value === 1
  }

  /** No other case is in front of the other ones, or on its way there. A new case above the room is in nobody's way. */
  private isFrontFree(one: RingCase): boolean {
    return this.cases.every((other) => other === one || (other.comes.value === 0 && other.comes.target === 0) || (other.front.value < ALMOST && other.front.target === 0 && other.comes.isAtRest))
  }

  /** The way of a case between the ring and the place above the room. */
  private aimWay(one: RingCase) {
    const { comes, isStub, isHung, label, isExpected, torn } = one
    if (!isHung || this.there.value < 1) return
    if (isStub && (label !== null || isExpected) && torn === null) {
      comes.aim(0)
      if (comes.value > 0) return
      Object.assign(one, { isStub: false, isNew: true })
      one.sway.jump(0)
      one.front.jump(1)
      this.aimRest()
      settleRest(one)
    }
    if (comes.value > 0 || this.isFrontFree(one)) comes.aim(1)
  }

  /** The label comes out of its case. @param onFree it is in front of the case now */
  takeOut(id: string, onFree: () => void) {
    const one = this.caseOf(id)
    if (!one) {
      onFree()
      return
    }
    one.onFree = onFree
    this.motor.start(this.step)
  }

  /** The tear goes through the case and through its label. */
  private tear(one: RingCase, label: OldLabel) {
    const pose = this.poseOf(one)
    const body = this.createPaper()
    const inner = new Group().add(body)
    inner.rotation.z = pose.turn
    const group = new Group().add(inner)
    group.traverse((object) => {
      object.castShadow = object.receiveShadow = true
    })
    this.swinging.add(group)
    const from = along(pose, BODY_MIDDLE)
    let card: Pose | null = null
    if (one.shown.value > 0) {
      const { x, y, z, turn } = cardPose(this.restNow(one), one.front.value, one.shown.value)
      card = { x: x - from.x, y: y - from.y, z: z - from.z, turn }
      group.add(this.card)
    }
    Object.assign(one, { label: null, onFree: null, isStub: true, tornSeed: seedOf(label.id), torn: { label, seconds: 0, group, body, paper: null, from, card } })
    this.placeTorn(one)
    this.motor.start(this.step)
  }

  /** The reader hung no label up again, and nothing falls anymore. */
  get isEmpty(): boolean {
    return this.labels.length === 0 && !this.isBusy
  }

  private get isBusy(): boolean {
    return this.cases.some(({ torn, isExpected }) => torn !== null || isExpected)
  }

  /** The ring isn't in the room, or it is on its way out of it. */
  get isGone(): boolean {
    return this.there.target === 0 && this.there.isAtRest
  }

  /** The reader comes near, so the papers get the light of a paper in the hand. @param share from 0 at the usual place to 1 near the ring */
  light(share: number) {
    this.materials.oldLabel.near.value = share
  }

  private rectOf(name: string): Rect {
    return this.spare?.rectOf(name) ?? NOWHERE
  }

  private get colors() {
    const middleOf = ([left, low, width, height]: Rect): Rect => [left + width / 2, low + height / 2, 0, 0]
    return { card: middleOf(this.spare?.patch('color') ?? NOWHERE), blank: middleOf(this.spare?.patch('paper') ?? NOWHERE) }
  }

  /** New geometry for all papers, because the picture with the names is a new one. */
  private printAll() {
    const { oldLabel, spareLabel } = this.materials
    if (oldLabel.map !== spareLabel.map) Object.assign(oldLabel, { map: spareLabel.map, needsUpdate: true })
    for (const one of this.cases) {
      one.printed = one.tied = ''
      if (!one.torn) continue
      const { torn: { body, label, card }, seed, tornSeed: tear } = one
      const [seen, shadow] = [buildCase(labelPaper(), this.colors, seed, { label: this.rectOf(label.name), hasCard: card === null, part: 'body', tear }), buildCaseShadow(tear, 'body')]
      replace(body, printed(finePaper(seen, FINE).translate(0, -BODY_MIDDLE, 0), finePaper(shadow, FINE).translate(0, -BODY_MIDDLE, 0)))
      for (const part of [seen, shadow]) part.dispose()
      one.torn.paper = new BentPaper(body.geometry)
    }
    // The two leaves lie on each other in the case, with the words between them.
    const { blank } = this.colors
    const [back, front] = [this.card.children[0], this.leaf.children[0]]
    const leaf = (seed: number) => buildSheet({ width: CARD.wide, height: CARD.long, thickness: PAPER_MM.slip, seed, rect: blank }).translate(0, -CARD.long / 2, 0)
    if (back instanceof Mesh) replace(back as Mesh, printed(leaf(CARD_SEED).translate(-CARD.wide / 2, 0, 0), buildLeafShadow(-CARD.wide / 2)))
    if (front instanceof Mesh) replace(front as Mesh, printed(leaf(CARD_SEED + 1).translate(-CARD.wide, 0, 0), buildLeafShadow(-CARD.wide)))
    // The joined papers are old.
    this.isApart = true
  }

  /** Builds the case again when a thing goes in or comes out. */
  private printCase(one: RingCase) {
    const { label, isExpected, isStub, shown, out, seed } = one
    if (!this.spare) return
    const isIn = label !== null && !isExpected && out.value === 0
    const hasCard = shown.value === 0
    const key = isStub ? 'stub' : [isIn ? label.name : null, hasCard].join('|')
    if (key !== one.printed) {
      one.printed = key
      // The words of a label are never at its end, so the part in the stub is blank.
      const filling = isStub ? { label: this.colors.blank, hasCard: false, part: 'stub' as const, tear: one.tornSeed } : { label: isIn ? this.rectOf(label.name) : null, hasCard }
      replace(one.mesh, printed(buildCase(labelPaper(), this.colors, seed, filling), buildCaseShadow(one.tornSeed, isStub ? 'stub' : 'whole')))
    }
    const rect = label && !isIn && !isExpected ? this.rectOf(label.name) : null
    one.strip.visible = rect !== null
    if (!rect || one.strip.name === rect.join()) return
    one.strip.name = rect.join()
    const { width, height } = labelPaper()
    replace(one.strip, createPaper(width, height, rect, { thickness: PAPER_MM.slip }).translate(0, height / 2, 0))
  }

  private aimRest() {
    const { hung } = this
    const settled = hung.filter(({ isNew }) => !isNew)
    const plans = { new: this.plan.places, settled: planCases(settled.length, this.free).places }
    for (const [index, one] of hung.entries()) {
      const place = one.isNew ? plans.new[index] : plans.settled[settled.indexOf(one)]
      if (!place) continue
      for (const [name, value] of Object.entries(restOf(place))) one.rest[name as keyof Pose].aim(value as number)
      one.on.aim(place.on)
    }
  }

  private build() {
    this.there.aim(this.labels.length > 0 || this.isBusy ? 1 : this.there.target)
    this.aimRest()
    // The ring that was there before the reader came doesn't come while the reader looks.
    if (this.isFirst && this.there.target === 1) {
      this.there.jump(1)
      this.cases.forEach(settleRest)
    }
    if (this.spare) this.isFirst = false
    this.showLeaving()
    this.placeAll()
    this.motor.start(this.step)
  }

  /** The ring is above the room. It leaves its stubs and its empty cases there. */
  private renew() {
    this.emptySeconds = 0
    for (const one of this.cases) {
      Object.assign(one, { isStub: false, isHung: false, isNew: false })
      for (const [spring, value] of [[one.sway, 0], [one.shown, 0], [one.front, 0], [one.comes, 1]] as const) spring.jump(value)
    }
    this.printAll()
    this.build()
    this.cases.forEach(settleRest)
  }

  /** Something moves one case alone. */
  private get mustPart(): boolean {
    return this.hand !== null || [this.x, this.y, this.z].some((spring) => !spring.isAtRest) || this.cases.some((one) => one.torn !== null || one.onFree !== null || one.isExpected || one.comes.value !== 1 || one.out.value !== 0 || springsOf(one).some((spring) => !spring.isAtRest))
  }

  private poseOf(one: RingCase): Pose {
    const pose = casePose(this.restNow(one), one.front.value, one.shown.value)
    const { y, z } = this.offOf(one.comes.value, this.plan.bottom)
    return { ...pose, y: pose.y + raiseOf(one.out.value, labelPaper().width, this.floor) + y, z: pose.z + z }
  }

  /** The place in its fan, with the swing of the case. */
  private restNow({ rest, sway, front }: RingCase): Pose {
    // A case swings around the lowest place of the ring.
    const swing = sway.value * (1 - MathUtils.clamp(front.value, 0, 1))
    const [sin, cos, long] = [Math.sin(swing), Math.cos(swing), rest.y.value - RING_LOW]
    return { x: rest.x.value * cos - long * sin, y: RING_LOW + rest.x.value * sin + long * cos, z: rest.z.value, turn: rest.turn.value + swing }
  }

  /** The way from above the room to the hook. @param value from 0 to 1 @param lowest the lower end of the thing at its place. It is above the room at the start */
  private offOf(value: number, lowest: number): { y: number; z: number } {
    const { above, front, lift } = comingFrom(value)
    return { y: (this.top + COMES.above - lowest) * above + lift, z: (COMES.z - this.hook.z) * front }
  }

  private placeAll() {
    const { swinging, there, card } = this
    const isHanging = there.isAtRest && there.value === 1 && this.swing.isAtRest
    swinging.visible = there.value > 0 || this.cases.some(({ label, out }) => label !== null && out.value === 1)
    const { y, z } = this.offOf(there.value, this.plan.bottom)
    swinging.position.set(0, y, z)
    // The ring turns around the wire of the hook.
    swinging.rotation.z = this.swing.value * 0.4
    const isApart = this.mustPart
    const owner = this.cases.find(({ shown, isStub }) => shown.value > 0 && !isStub) ?? null
    for (const one of this.hung) this.placeCase(one)
    for (const one of this.cases) {
      if (one.isHung || !one.label) continue
      this.printCase(one)
      if (one.strip.visible) this.placeStrip(one, LOOSE)
    }
    if (owner) this.placeCard(owner)
    card.visible = owner !== null || this.cases.some(({ torn }) => torn?.card)
    // Without the picture of the names, no case has a form yet.
    if (this.spare && isApart !== this.isApart) this.join(isApart)
    const isWhole = !this.isApart && isHanging
    this.hookMesh.visible = !isWhole
    this.allBrass.visible = isWhole
    this.ringMesh.visible = !isWhole
    this.allPapers.visible = !this.isApart
    for (const { mesh, twine, strip, isHung, comes } of this.cases) {
      // A new case that waits above the room isn't there yet.
      mesh.visible = twine.visible = this.isApart && isHung && comes.value > 0
      strip.visible &&= this.isApart
    }
    this.placeShades()
    card.visible &&= this.isApart
    this.onPose()
  }

  private placeCase(one: RingCase) {
    const { mesh, twine, strip, out, torn, comes, rest } = one
    const on = one.on.value
    this.printCase(one)
    const pose = this.poseOf(one)
    mesh.position.set(pose.x, pose.y, pose.z)
    mesh.rotation.z = pose.turn
    const long = twineLength(on, { x: rest.x.value, y: rest.y.value, z: 0, turn: 0 })
    const tied = [on, pose.x, pose.y, pose.z, pose.turn * 20, long, comes.value].map((value) => Math.round(value * 50)).join()
    if (tied !== one.tied && this.spare) {
      one.tied = tied
      replace(twine, buildTwine(on, pose, long, this.spare.patch('strands') ?? NOWHERE, comes.value === 1 ? null : this.offOf(comes.value, this.plan.bottom)))
    }
    if (torn) this.placeTorn(one)
    if (!strip.visible) return
    this.placeStrip(one, labelPose(pose, out.value, labelPaper().width))
  }

  private placeStrip(one: RingCase, { x, y, z, turn }: Pose) {
    const { strip, out } = one
    // A label that came before its case waits at its place in the room.
    const { x: aside, y: high, z: near } = this.swinging.position
    const waits = out.value === 1 ? 1 : 0
    // The label from the hand goes in before it is exactly at its place, so nobody sees it wait.
    const held = one === this.newest ? 1 : 0
    strip.position.set(x - aside * waits + this.x.value * held, y - high * waits + (this.y.value + this.over) * held, z - near * waits + this.z.value * held)
    strip.rotation.z = turn
  }

  /** The soft shadows go with the case in front and with its card, also while they fall. */
  private placeShades() {
    const { caseShade, cardShade, card, swinging } = this
    const torn = this.cases.find((one) => one.torn)?.torn ?? null
    const one = torn ? null : (this.cases.find(({ front, isHung, isStub }) => isHung && !isStub && front.value > 0) ?? null)
    caseShade.visible = torn !== null || one !== null
    caseShade.geometry = this.caseShades[torn ? 'torn' : 'whole']
    // A part that falls comes off the labels behind it, and its shadow close to it goes behind it.
    const close = torn ? 1 - MathUtils.smoothstep(torn.group.position.z - torn.from.z, 0, FREE_MM) : 1
    if (torn) {
      const { group: { position: { x, y, z }, rotation }, body } = torn
      layShade(caseShade, { x, y, z, turn: rotation.z + (body.parent?.rotation.z ?? 0) }, CASE_DEPTH, close)
    } else if (one) layShade(caseShade, this.poseOf(one), CASE_DEPTH, MathUtils.smoothstep(one.front.value, 0.3, 1) * (1 - comingFrom(one.comes.value).lift / comingFrom(0).lift))
    cardShade.visible = card.visible
    if (!card.visible) return
    const place = matrixIn(swinging, card)
    const [{ x, y, z }, turn] = [new Vector3(CARD.wide / 2, 0, 0).applyMatrix4(place), Math.atan2(place.elements[1], place.elements[0])]
    const shown = torn ? 1 : Math.max(0, ...this.cases.map(({ shown }) => shown.value))
    layShade(cardShade, { x, y, z, turn }, PAPER_MM.slip, close * MathUtils.smoothstep(shown, 0.3, 0.6))
    // The front leaf makes the card wider when it goes over the fold.
    cardShade.scale.x *= (1 + Math.max(0, Math.cos(this.leaf.rotation.y))) / 2
  }

  private placeCard(owner: RingCase) {
    const { x, y, z, turn, open } = cardPose(this.restNow(owner), owner.front.value, owner.shown.value)
    if (this.card.parent !== this.swinging) this.swinging.add(this.card)
    this.card.position.set(x, y, z)
    this.card.rotation.z = turn
    this.openCard(open)
  }

  private openCard(open: number) {
    this.leaf.rotation.y = Math.PI * (1 - open)
  }

  private placeTorn({ torn, seed, tornSeed }: RingCase) {
    if (!torn) return
    const { from, group, card, seconds, paper } = torn
    const fall = tornPose(seconds, seed % 2 === 0 ? 1 : -1)
    group.position.set(from.x + fall.x, from.y + fall.y, from.z + fall.z)
    group.rotation.set(fall.tilt, 0, fall.angle, 'ZXY')
    const tear = tearAfter(seconds)
    const half = CASE.width / 2
    paper?.update((x, y) => {
      const edge = tearAt(tornSeed, x) - BODY_MIDDLE
      const { away, along, near } = tornPoint(PULLED, tear, edge - y, half - x, BODY_TOP - y)
      return { x: half - along, y: edge - away, z: near }
    })
    if (!card) return
    // The card goes with the long part of the case. The hand shuts it before the tear starts.
    const [end, angle] = [new Vector3(half - tear.tip * CASE.width, tearAt(tornSeed, half - tear.tip * CASE.width) - BODY_MIDDLE, 0).applyAxisAngle(FORWARD, from.turn), -PULLED.opens * tear.tip]
    this.card.position.set(card.x, card.y, card.z).sub(end).applyAxisAngle(FORWARD, angle).add(end)
    this.card.rotation.z = card.turn + angle
    this.openCard(Math.max(0, 1 - seconds / RIP_FROM))
  }

  /** Makes one drawing of all cases with their twine. */
  private join(isApart: boolean) {
    this.isApart = isApart
    if (isApart) return
    const papers = this.hung.map(({ mesh }) => mesh)
    if (this.card.visible) this.card.traverse((object) => { if (object instanceof Mesh) papers.push(object as Mesh) })
    const placed = (geometry: BufferGeometry, object: Object3D) => geometry.clone().applyMatrix4(matrixIn(this.swinging, object))
    const twines = this.hung.map(({ twine }) => placed(twine.geometry, twine))
    // Each paper keeps its shadow when it stops, so nothing changes in that moment.
    const [seen, shadows] = [papers.map((mesh) => placed(formsOf(mesh).seen, mesh)), papers.map((mesh) => placed(formsOf(mesh).shadow, mesh))]
    replace(this.allPapers, joinWithShadow([...seen, ...twines], shadows))
    for (const part of [...twines, ...seen, ...shadows]) part.dispose()
  }

  touch(strength = 1) {
    this.swing.push(strength * 0.9)
    this.motor.start(this.step, true)
  }

  /** One case swings under the pointer. */
  touchTag(id: string) {
    this.caseOf(id)?.sway.push(0.35)
    this.motor.start(this.step, true)
  }

  /** The newest label is in the hand, or not yet back in front of its case. */
  private get isHeld(): boolean {
    return this.hand !== null || Math.hypot(this.x.value, this.y.value, this.z.value) > BACK_MM
  }

  /** The newest label is in the hand, or on its way back to its case. */
  get isInWay(): boolean {
    return this.hand !== null || [this.x, this.y, this.z].some(({ value }) => value !== 0)
  }

  /** The hand pulls the newest label out of its case. @param point on the plane of the bookcase front */
  drag(point: GrabPoint) {
    this.hand = { ...point, y: Math.max(point.y, lowestInHand(this.floor + this.hook.y)) }
    this.motor.start(this.step)
  }

  /** The label goes back to the ring. */
  release() {
    this.hand = null
    this.motor.start(this.step)
  }

  /** The corners of a label in the room now, or of the open card: left lower and right upper, as the reader reads it. `null` if it isn't there. @param id `null` for the card */
  boxOf(id: string | null): { low: Vector3; high: Vector3; angle: number } | null {
    this.group.updateWorldMatrix(true, true)
    const turned = Math.PI / 2
    const boxIn = (object: Object3D, [x, y]: readonly [number, number], [right, top]: readonly [number, number], angle: number) => ({ low: object.localToWorld(new Vector3(x, y, 0)), high: object.localToWorld(new Vector3(right, top, 0)), angle: object.rotation.z + angle + this.swinging.rotation.z })
    if (id === null) {
      if (!this.cases.some(({ shown, isStub, torn }) => torn?.card ?? (shown.value > 0 && !isStub))) return null
      return boxIn(this.card, [-1.5 * CARD.wide, CARD.long / 2], [CARD.wide / 2, -CARD.long / 2], -turned)
    }
    const one = this.caseOf(id)
    if (!one) return null
    const [half, tall] = [labelPaper().width / 2, labelPaper().height / 2]
    return one.out.value > 0 ? boxIn(one.strip, [-half, -tall], [half, tall], 0) : boxIn(one.mesh, [-tall, WINDOW.y + half], [tall, WINDOW.y - half], -turned)
  }

  /** The label that the card with the question is about, also while the card falls. */
  get askedId(): string | null {
    for (const { label, shown, torn } of this.cases) {
      if (torn?.card) return torn.label.id
      if (label && shown.value > 0) return label.id
    }
    return null
  }

  /** The part of the words that the front leaf of the card doesn't cover, from the first line. */
  get askedShare(): number {
    return uncovered(1 - this.leaf.rotation.y / Math.PI)
  }

  /** The corners of the parts that fall now. */
  get fallen(): readonly (readonly Vector3[])[] {
    this.group.updateWorldMatrix(true, true)
    const half = CASE.width / 2
    return this.cases.flatMap(({ torn, tornSeed }) => (torn ? [([[-half, CASE_END], [half, CASE_END], [half, tearAt(tornSeed, half)], [-half, tearAt(tornSeed, -half)]] as const).map(([x, y]) => torn.body.localToWorld(new Vector3(x, y - BODY_MIDDLE, 0)))] : []))
  }

  /** A label starts its way to a shelf. @param place where it is now */
  leave(id: string, place: Vector3) {
    const label = this.labels.find((each) => each.id === id)
    if (!label) return
    const one = this.caseOf(id)
    if (one) this.empty(one)
    this.leaving = { ...label, place }
    this.takenId = id
    this.build()
  }

  /** A label is on its way to a shelf. */
  get isGiven(): boolean {
    return this.leaving !== null
  }

  /** The label of `leave` is here now. @param place `null` when the shelf shows it from now on */
  moveLeaving(id: string, place: Vector3 | null) {
    if (this.leaving?.id !== id) return
    if (place) this.leaving.place = place
    else this.leaving = null
    this.showLeaving()
    this.onMove()
  }

  private showLeaving() {
    const { leaving, leavingPaper } = this
    leavingPaper.visible = leaving !== null
    if (!leaving) return
    leavingPaper.position.copy(leaving.place)
    const rect = this.rectOf(leaving.name)
    const key = [leaving.id, ...rect].join()
    if (leavingPaper.name === key) return
    leavingPaper.name = key
    const { width, height } = labelPaper()
    replace(leavingPaper, createPaper(width, height, rect, { thickness: PAPER_MM.slip }).translate(0, height / 2, 0))
  }

  /** Gives the newest label to a shelf. @returns its place in the room */
  take(): Vector3 {
    const place = this.place.add(new Vector3(this.x.value, this.y.value + this.over, this.z.value))
    this.hand = null
    for (const spring of [this.x, this.y, this.z]) spring.jump(0)
    return place
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = this.stepHand(seconds)
    for (const one of this.cases) this.aim(one)
    for (const one of this.cases) {
      const before = one.comes.value
      for (const spring of springsOf(one)) spring.step(seconds)
      this.arrive(one, before)
      isMoving = this.stepTorn(one, seconds) || isMoving
      if (one.onFree && one.out.isAtRest && one.out.value === 1) {
        const { onFree } = one
        one.onFree = null
        onFree()
      }
    }
    // The end of one step starts the next one.
    for (const one of this.cases) this.aim(one)
    isMoving = this.cases.some((one) => springsOf(one).some((spring) => !spring.isAtRest)) || isMoving
    const isEmptyNow = this.labels.length === 0 && !this.isBusy && this.there.target === 1 && this.leaving === null
    if (isEmptyNow) {
      this.emptySeconds += seconds
      isMoving = true
      if (this.emptySeconds > EMPTY_SECONDS && this.cases.every(({ front }) => front.value === 0)) this.there.aim(0)
    } else this.emptySeconds = 0
    for (const spring of [this.swing, this.there]) isMoving = spring.step(seconds) || isMoving
    if (this.there.target === 0 && this.there.isAtRest && this.there.value === 0 && this.hung.some(({ label, isExpected }) => !label && !isExpected)) this.renew()
    this.placeAll()
    this.onMove()
    return isMoving
  }

  /** The way of a label between the ring and the front of the crate. @returns how much higher it is at a depth than on the ring */
  wayOver(): (z: number) => number {
    const higher = this.higherNow
    return (z) => higher * shareAbove(z)
  }

  private get higherNow(): number {
    const { width, height } = labelSize()
    const { x, y } = this.place
    return aboveCrate(this.topInCrate(x - width / 2, x + width / 2), y - height / 2)
  }

  /** The height that the depth of the label in the hand adds now. */
  private get over(): number {
    return this.higher * shareAbove(this.place.z + this.z.value)
  }

  /** In front of the crate, the label takes a new height for its way back. Over the crate, the height stays the same. */
  private setHigher() {
    const isAtPlace = this.z.value === 0
    if (!isAtPlace && this.place.z + this.z.value < FREE_Z) return
    const { higherNow } = this
    if (!isAtPlace && higherNow !== this.higher) this.y.hold(this.y.value + this.higher - higherNow, this.y.velocity)
    this.higher = higherNow
  }

  private stepHand(seconds: number): boolean {
    const { hand, newest, place } = this
    if (!hand && [this.x, this.y, this.z].every(({ isAtRest, value }) => isAtRest && value === 0)) return false
    const isFree = newest?.out.value === 1
    this.setHigher()
    // The trays of a wheel stand far in front of the shelves. The label comes out to the reader beside them before it goes there.
    const { width, height } = labelSize()
    const half = width / 2
    const [from, to] = [place.x + this.x.value, hand && isFree ? hand.x : place.x]
    const [left, right] = [Math.min(from, to) - half - BESIDE_MM, Math.max(from, to) + half + BESIDE_MM]
    const low = Math.min(place.y + this.y.value + this.over, hand && isFree ? hand.y : place.y + this.over) - height / 2
    const depth = Math.max(HAND_Z, this.clearAt(left, right, low))
    const isBehind = place.z + this.z.value <= depth - CLEAR_MM
    const stop = isBehind ? stopBeside(this.cart, half, from, to) : null
    // The label comes out before it goes in front of the low counter from above or from the side. A wheel at the end of the way stands farther out than the counter.
    const [first, last] = stop === null ? [left, right] : [Math.min(from, stop) - half, Math.max(from, stop) + half]
    const counter = this.clearAt(first, last, low)
    const mustComeOut = place.z + this.z.value <= counter - CLEAR_MM && counter > Math.max(HAND_Z, this.clearAt(first, last))
    this.x.aim((stop ?? to) - place.x)
    this.y.aim(hand && isFree ? hand.y - place.y - this.higher : 0)
    const isAside = Math.hypot(this.x.value, this.y.value) > NEAR_MM
    this.z.aim((hand && isFree) || isAside ? depth - place.z : 0)
    const isInFront = this.z.value > FREE_Z - place.z && !mustComeOut
    // On its way back, the label also comes out first when the counter is between it and its case.
    const canGo = hand ? isInFront : !(mustComeOut && isAside)
    const isMoving = [this.z, ...(canGo ? [this.x, this.y] : [])].map((spring) => spring.step(seconds)).includes(true)
    // The hand is fast, and the label must not swing past the place where it waits.
    if (stop !== null && (place.x + this.x.value - stop) * (to - stop) > 0) this.x.hold(stop - place.x, 0)
    const lowest = lowestInHand(this.floor + this.hook.y) - place.y - this.over
    if (this.y.value < lowest) this.y.hold(lowest, 0)
    // The case still gives the label to the hand. After that, the room rests while the hand is still.
    return isMoving || (hand !== null && !isFree)
  }

  /** Where the case and its things go next. Only one case is in front of the other ones, and only one thing moves in it at a time. */
  private aim(one: RingCase) {
    this.aimWay(one)
    const { front, shown, out, label, isExpected, onFree, torn, isHung, isStub, comes } = one
    const isReady = this.isOnRing(one)
    const isInHand = one === this.newest && this.isHeld
    const mustLeave = label !== null && !isExpected && (isInHand || onFree !== null)
    const isChosen = label !== null && !isExpected && label.id === this.chosenId
    // The hand holds the case until the tear is through.
    const isHeld = torn !== null && torn.seconds < RIP_TO
    const isWanted = isHeld || (isHung && !isStub && comes.value < 1) || shown.value > ALMOST || (!isStub && (isExpected || mustLeave || isChosen || out.value > 0))
    front.aim(isWanted && (front.value > 0 || (isReady && this.isFrontFree(one))) ? 1 : 0)
    if (one.isNew && front.target === 0) {
      // It goes between the other ones now, and they make space for it.
      one.isNew = false
      this.aimRest()
    }
    out.pace = isInHand ? HAND_PACE : 1
    const isInFront = front.target === 1 && front.value > 1 - ALMOST
    const isCardFree = this.cases.every((other) => other === one || (!other.torn?.card && (other.isStub || other.shown.value === 0)))
    if (!isHeld) shown.aim(isChosen && !mustLeave && out.value === 0 && isInFront && isCardFree ? 1 : 0)
    if (label === null || isExpected) return
    if (mustLeave) {
      // The card is in the case and only its last millimeter is on the way, so nobody waits for it.
      if (isInFront && shown.value < ALMOST) out.aim(1)
    } else if (isReady && isInFront) out.aim(0)
  }

  /** A new case comes to the ring. The ring feels its weight, and then the label can start. */
  private arrive(one: RingCase, before: number) {
    if (before < 1 && one.comes.value === 1) this.swing.push(0.5)
    if (!one.onReady || !this.isOnRing(one)) return
    const { onReady } = one
    one.onReady = null
    onReady()
  }

  /** The part falls. @returns `true` while it does */
  private stepTorn(one: RingCase, seconds: number): boolean {
    const { torn, sway, seed } = one
    if (!torn) return false
    const wasHeld = torn.seconds < RIP_TO
    torn.seconds += seconds
    // The stub springs up when the paper lets it go.
    if (wasHeld && torn.seconds >= RIP_TO) sway.push(1.6 * (seed % 2 === 0 ? 1 : -1))
    if (torn.from.y + tornPose(torn.seconds, 1).y > -GONE_MM) return true
    if (torn.card) this.swinging.add(this.card)
    this.swinging.remove(torn.group)
    torn.body.geometry.dispose()
    one.torn = null
    this.setNames()
    this.build()
    return true
  }

  dispose() {
    this.motor.stop(this.step)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

const FORWARD = new Vector3(0, 0, 1)
const NO_POSE: Pose = { x: 0, y: 0, z: 0, turn: 0 }

/**
 * One geometry for the picture and for its shadow, see `withOwnShadow`. The shadow is soft, so simple forms are enough for it.
 *
 * @param seen the parts of the picture @param shadows the parts of the shadow
 */
function joinWithShadow(seen: readonly BufferGeometry[], shadows: readonly BufferGeometry[]): BufferGeometry {
  const whole = seen.length > 0 ? joinGeometries([...seen, ...shadows]) : nothingYet()
  const count = seen.reduce((sum, part) => sum + (part.getIndex() ?? part.getAttribute('position')).count, 0)
  whole.userData['shown'] = count
  // The collision check looks only at the parts of the picture.
  if (seen.length > 0) whole.userData['parts'] = joinGeometries(seen).userData['parts'] as unknown
  whole.setDrawRange(0, count)
  return whole
}

/**
 * The shadow of the mesh has its own part of a geometry of `joinWithShadow`.
 * @param wallZ where the papers hang. A mesh with it gets `SHADOW_LIFT`.
 */
function withOwnShadow(mesh: Mesh, wallZ?: number): Mesh {
  const shown = () => mesh.geometry.userData['shown'] as number
  mesh.onBeforeShadow = () => {
    mesh.geometry.setDrawRange(shown(), Infinity)
    if (wallZ === undefined) return
    const away = MathUtils.smoothstep(mesh.matrixWorld.elements[14] - wallZ, SHADOW_LIFT.from, SHADOW_LIFT.to)
    // The camera of the light looks along its own z axis. Each drawing computes this matrix again.
    mesh.modelViewMatrix.premultiply(LIFTS.makeTranslation(0, 0, SHADOW_LIFT.mm * (1 - away)))
  }
  mesh.onAfterShadow = () => { mesh.geometry.setDrawRange(0, shown()) }
  return mesh
}

const LIFTS = new Matrix4()

/** One paper with its shadow. It also keeps the two forms alone, for the one drawing of all papers. */
function printed(seen: BufferGeometry, shadow: BufferGeometry): BufferGeometry {
  const whole = joinWithShadow([seen], [shadow])
  whole.userData['forms'] = { seen, shadow }
  return whole
}

const formsOf = ({ geometry }: Mesh) => geometry.userData['forms'] as { seen: BufferGeometry; shadow: BufferGeometry }

/** @param share how far the shade is out from behind its paper */
function layShade(shade: Mesh, { x, y, z, turn }: Pose, depth: number, share: number) {
  shade.position.set(x + CLOSE_SHADE.x * share, y + CLOSE_SHADE.y * share, z - depth - CLOSE_SHADE.behind)
  shade.rotation.z = turn
  shade.visible &&= share > 0
  const small = 1 - share
  shade.scale.set(1 - (2 * CLOSE_SHADE.hidden * small) / CASE.width, 1 - (2 * CLOSE_SHADE.hidden * small) / CASE.height, 1)
}

const springsOf = ({ rest, on, sway, front, shown, out, comes }: RingCase): readonly Spring[] => [rest.x, rest.y, rest.z, rest.turn, on, sway, front, shown, out, comes]

function settleRest({ rest, on }: RingCase) {
  for (const spring of [...Object.values(rest), on]) spring.jump(spring.target)
}

/** A place on the middle line of a case, from its hole. */
const along = ({ x, y, z, turn }: Pose, way: number): Pose => ({ x: x - Math.sin(turn) * way, y: y + Math.cos(turn) * way, z, turn })

function replace(mesh: Mesh, geometry: BufferGeometry) {
  mesh.geometry.dispose()
  mesh.geometry = geometry
}

/** The place of an object in the space of one of its parents. */
function matrixIn(parent: Object3D, object: Object3D): Matrix4 {
  const matrix = new Matrix4()
  for (let each: Object3D | null = object; each && each !== parent; each = each.parent) {
    each.updateMatrix()
    matrix.premultiply(each.matrix)
  }
  return matrix
}

const keyOf = (labels: readonly OldLabel[]) => JSON.stringify(labels.map(({ id, name }) => [id, name]))

export const oldLabels = defineObject({
  isMover: true,
  create: (parts) => new LabelRing(parts),
  update: (body, { engine, oldLabels }) => {
    if (engine) body.setLabels([...oldLabels.view.things].reverse(), engine.objects.spareLabel, oldLabels.isInFront, oldLabels.view.lastTorn?.id ?? null)
  },
  describe: (body, { engine, oldLabels, isReady }) => {
    const { things } = oldLabels.view
    if (!isReady || things.length === 0) return []
    return [
      {
        role: 'button',
        name: 'old-labels',
        label: t('ring.spoken', { count: things.length }),
        hotspot: () => body?.hotspot ?? null,
        use: () => {
          playSound('label')
          body?.touch()
          oldLabels.open()
        },
        needsLongPress: true,
        grab: (start) => {
          const id = body?.frontId ?? null
          let isMoving = false
          return {
            move: (point) => {
              isMoving ||= Math.hypot(point.x - start.x, point.y - start.y) > DRAG_MM
              if (!isMoving) return
              body?.drag(point)
              engine?.markLanding(engine.shelfIndexAt(point.x, point.y))
            },
            end: ({ x, y }) => {
              engine?.markLanding(null)
              if (!isMoving) {
                oldLabels.open()
                return
              }
              const index = engine?.shelfIndexAt(x, y) ?? null
              if (body && id !== null && index !== null) {
                engine?.bringLabel(id, body.take())
                oldLabels.hangUp(id, index)
              } else body?.release()
            },
            cancel: () => {
              engine?.markLanding(null)
              body?.release()
            },
          }
        },
      },
    ]
  },
})
