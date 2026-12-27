import { Box3, BufferAttribute, BufferGeometry, Group, MathUtils, Matrix4, Mesh, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { behind } from '../room.ts'
import { SOLID } from '../solids.ts'
import { SoftSpring, Spring, type Motor } from '../springs.ts'
import { joinGeometries } from './joinGeometries.ts'
import { labelPaper } from './labelForm.ts'
import { createPaper, PAPER_MM } from './paperSheet.ts'
import { at, WALL_Z } from './parts.ts'
import { buildPin } from './ringForm.ts'
import { RING_HANG_MM, ringPlace, sparePin } from './ringPlace.ts'
import { planTags, QUESTION, RING, RING_LOW, RING_TAGS, type TagPlace } from './ringPlan.ts'
import { defineObject, type Body, type BodyParts, type GrabPoint, type Hotspot } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import type { SpareLabel } from './SpareLabel.ts'
import { addEyelet, bendStrip, BODY_MIDDLE, buildCard, buildSlits, buildStrip, buildStripRest, buildTornBody, LOOSE, QUESTION_TONE, STRIP_BOTTOM, STRIP_FRONT, TAG, tornOutline, type Rect } from './tagForm.ts'
import { buildHook, buildLoops, buildRing, loopPlace } from './tagRing.ts'
import { RIP_SECONDS, tornPose } from './tornTag.ts'

/** A label in the hand is in front of the books and of the crate. */
const HAND_Z = 82
/** The label goes to the side when it is this far in front of the furniture, and back only this near to its place. */
const FREE_Z = 60
const NEAR_MM = 1
/** The ring comes from above the room, in front of everything. Then it goes over the end of the hook, and drops into it. */
const COMES = { above: 40, over: 0.72, drops: 0.9, lift: 12 }
/** The empty ring hangs still for this time before it leaves, in seconds. */
const EMPTY_SECONDS = 0.35
/** A torn tag is behind the crate at this height below the hook. */
const GONE_MM = 300
/** A shorter way of the hand is a click. */
const DRAG_MM = 9
const NOWHERE: Rect = [0, 0, 0, 0]
/** The question tag has another part of the paper than all other ones. */
const QUESTION_SEED = 41

export interface OldLabel {
  id: string
  name: string
}

/** The spare label prints the names of the old ones. */
type SpareText = Pick<SpareLabel, 'onPrint' | 'setNames' | 'rectOf' | 'blankRect' | 'twineRect'>

/** A tag on the ring with its loop. It keeps its place between the other ones as long as it is on the ring. */
interface RingTag {
  index: number
  seed: number
  /** `stub`: the reader tore the tag off, and its upper end is still on the ring. */
  isStub: boolean
  /** The strip on the tag. */
  label: OldLabel | null
  /** A strip is on its way to this tag. */
  isExpected: boolean
  height: Spring
  sway: Spring
  /** From 0 for a strip in front of its slits to 1 for a strip in them. */
  tucked: SoftSpring
  onFree: (() => void) | null
  /** The part that falls, the time since the tear began, in seconds, and the place of the tag when the part came off. */
  torn: { label: OldLabel; seconds: number; body: Mesh; from: Vector3 } | null
  group: Group
  card: Mesh
  strip: Mesh
  eyelet: Mesh
}

/**
 * The form of a part before it has one. It has normals as all papers have: three.js compiles an own shader for a form without them, also when it is empty,
 * and nobody ever sees it.
 */
const nothingYet = () => new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(), 3)).setAttribute('normal', new BufferAttribute(new Float32Array(), 3))

/**
 * The labels of the removed shelves on a brass ring. The ring hangs on a hook in the wall, and it is there only while it has a label. It has ten tags, and
 * each tag can hold the strip of one label in its slits. A label comes from its shelf, and the user can pull the newest one back to a shelf. The tag at
 * the back has the words of the question that the reader sees from near.
 */
export class LabelRing implements Body {
  readonly group = new Group()
  private readonly box: Box3
  private readonly hook: Vector3
  /** The upper edge of the room, from the hook. */
  private readonly top: number
  /** The ring with all its tags. The origin is the place where it rests on the hook. */
  private readonly onHook = new Group()
  private readonly swinging = new Group()
  private readonly swing = new Spring(0, 0.002, tokens['motion.swing'])
  /** From 0 for a ring above the room to 1 for a ring on its hook. */
  private readonly there = new Spring(0, 0.002, { ...tokens['motion.settle'], bounce: 0 })
  private readonly x = new Spring(0, 0.1, tokens['motion.follow'])
  private readonly y = new Spring(0, 0.1, tokens['motion.follow'])
  private readonly z = new Spring(0, 0.1, { ...tokens['motion.settle'], bounce: 0 })
  private readonly materials: BodyParts['materials']
  private readonly motor: Motor
  private readonly tags: readonly RingTag[]
  private readonly question: { group: Group; card: Mesh; eyelet: Mesh; height: Spring }
  /** At rest, all brass is one drawing with the hook, and all papers are one with their strings. In a motion, each tag has its own ones. */
  private readonly hookMesh: Mesh
  private readonly ringMesh: Mesh
  private readonly allBrass: Mesh
  private readonly allPapers: Mesh
  private readonly twine: Mesh
  private strung = ''
  private isApart = true
  private labels: readonly OldLabel[] = []
  /** The reader is near the ring. */
  private isNear = false
  /** The label that the hand gave to a shelf. */
  private takenId: string | null = null
  private hand: GrabPoint | null = null
  /** The time that the ring is without a label, in seconds. */
  private emptySeconds = 0
  /** All tags have a label or are torn, so the ring goes up and comes back with new tags for the next label. */
  private isChanging = false
  /** A label on its way to a shelf. The ring shows it until it is in front of the furniture, because the labels of the shelves have the light of the bookcase. */
  private leaving: (OldLabel & { place: Vector3 }) | null = null
  private readonly leavingPaper: Mesh
  private spare: SpareText | null = null
  private isFirst = true
  onMove: () => void = () => undefined
  private onPose: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.materials = materials
    this.motor = motor
    const { x, y } = ringPlace(room)
    this.hook = behind(room, x, y, WALL_Z + RING.out)
    this.top = room.height - this.hook.y
    const half = TAG.width / 2 + 2
    this.box = new Box3(this.hook.clone().add(new Vector3(-half, -RING_HANG_MM, -14)), this.hook.clone().add(new Vector3(half, 7, 8)))
    const pin = sparePin(room).sub(this.hook)
    this.hookMesh = new Mesh(joinGeometries([buildHook(), buildPin('spareLabel').translate(pin.x, pin.y, pin.z)]), materials.ringBrass)
    this.ringMesh = new Mesh(buildRing(), materials.ringBrass)
    this.allBrass = new Mesh(nothingYet(), materials.ringBrass)
    this.allPapers = new Mesh(nothingYet(), materials.oldLabel)
    this.leavingPaper = new Mesh(nothingYet(), materials.oldLabel)
    this.twine = new Mesh(nothingYet(), materials.oldLabel)
    const start = planTags([])
    this.tags = Array.from({ length: RING_TAGS }, (_, index) => this.createTag(index))
    const question = { card: new Mesh(nothingYet(), materials.oldLabel), eyelet: this.createEyelet() }
    this.question = { ...question, group: new Group().add(question.card, question.eyelet), height: new Spring(start.question.y, 0.05, tokens['motion.settle']) }
    this.swinging.add(this.ringMesh, this.twine, this.allPapers, ...this.tags.map(({ group }) => group), this.question.group)
    this.onHook.add(this.hookMesh, this.allBrass, this.swinging)
    this.onHook.position.copy(this.hook)
    this.group.add(this.onHook, this.leavingPaper)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    for (const mesh of [this.hookMesh, this.allBrass]) mesh.onBeforeRender = materials.lightBrass
    // The shadow of a thread is thinner than a point of the shadow picture.
    this.twine.castShadow = false
    this.twine.userData[SOLID] = true
    this.leavingPaper.visible = false
    this.placeAll()
  }

  private createEyelet(): Mesh {
    const brass = new SolidBuilder()
    addEyelet(brass, 0, 0, 0)
    return new Mesh(brass.build(), this.materials.ringBrass)
  }

  private createTag(index: number): RingTag {
    const parts = { card: new Mesh(nothingYet(), this.materials.oldLabel), strip: new Mesh(nothingYet(), this.materials.oldLabel), eyelet: this.createEyelet() }
    return {
      ...parts, index, seed: index + 1, isStub: false, label: null, isExpected: false, torn: null, onFree: null,
      group: new Group().add(parts.card, parts.strip, parts.eyelet),
      height: new Spring(planTags([]).question.y, 0.05, tokens['motion.settle']),
      sway: new Spring(0, 0.002, tokens['motion.swing']),
      tucked: new SoftSpring(1, 0.004, tokens['motion.tuck'], tokens['motion.take']),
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

  /** The newest label that hangs on the ring now, at its tag. */
  private get newest(): RingTag | null {
    for (const { id } of this.labels) {
      const tag = this.tagOf(id)
      if (tag && !tag.isExpected) return tag
    }
    return null
  }

  private tagOf(id: string): RingTag | null {
    return this.tags.find(({ label }) => label?.id === id) ?? null
  }

  get frontId(): string | null {
    return this.newest?.label?.id ?? null
  }

  /** The IDs of the labels from the upper tag to the lowest one. */
  get order(): readonly string[] {
    return this.tags.flatMap(({ label }) => (label ? [label.id] : []))
  }

  /** The middle of the strip that comes next, in front of its slits. */
  get place(): Vector3 {
    return this.stripPlace(this.tags.find(({ isExpected }) => isExpected) ?? this.newest ?? this.tags[0] ?? null, 0)
  }

  /** The hook, where the ring rests. */
  get middle(): Vector3 {
    return this.hook.clone()
  }

  /** The lowest place of all tags, from the hook, after the current motion. */
  get bottom(): number {
    return this.plan.bottom
  }

  /** The words for the reader follow the tags, see `OldLabels.tsx`. @returns ends it */
  watch(onPose: () => void): () => void {
    this.onPose = onPose
    onPose()
    return () => {
      if (this.onPose === onPose) this.onPose = () => undefined
    }
  }

  /** The middle of the eyelet of a label, from the hook, after the current motion. */
  heightOf(id: string): number {
    return this.tagOf(id)?.height.target ?? this.bottom
  }

  private get plan() {
    // The hand holds a tag in its place until the tear is through.
    const isHeld = ({ torn }: RingTag) => torn !== null && torn.seconds < RIP_SECONDS
    return planTags(this.tags.map((tag) => (tag.label || tag.isExpected || isHeld(tag) ? 'label' : tag.isStub ? 'stub' : 'blank')))
  }

  private stripPlace(tag: RingTag | null, tucked: number): Vector3 {
    const { places } = this.plan
    const { x, y, z } = places[tag?.index ?? 0] ?? { x: 0, y: 0, z: 0 }
    const loose = 1 - tucked
    return this.hook.clone().add(new Vector3(x + LOOSE.x * loose, y + STRIP_BOTTOM + labelPaper().height / 2, z + STRIP_FRONT + LOOSE.z * loose))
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
        this.printTags()
        this.build()
      }
    }
    if (this.takenId !== null && labels.map(({ id }) => id).join() !== this.labels.map(({ id }) => id).join()) this.takenId = null
    this.labels = labels
    this.isNear = isNear
    for (const tag of this.tags) {
      const { label } = tag
      if (!label) continue
      const now = labels.find(({ id }) => id === label.id)
      if (now) tag.label = now
      else if (label.id === lastTornId && !this.isFirst) this.tear(tag, label)
      else tag.label = null
    }
    // The oldest label is on the first tag, and the newest one hangs lowest.
    for (const label of [...labels].reverse()) {
      if (this.tagOf(label.id) || label.id === this.takenId) continue
      const tag = this.tags.find((each) => each.isExpected && !each.label) ?? this.freeTag
      if (tag) tag.label = label
    }
    this.setNames()
    this.printTags()
    this.build()
  }

  private get freeTag(): RingTag | null {
    return this.tags.find(({ isStub, label, isExpected, torn }) => !isStub && !label && !isExpected && !torn) ?? null
  }

  private setNames() {
    const all = [...this.labels, ...(this.leaving ? [this.leaving] : []), ...this.tags.flatMap(({ torn }) => (torn ? [torn.label] : []))]
    this.spare?.setNames([...new Set(all.map(({ name }) => name))].sort())
  }

  /** A label starts its way to the ring. @returns call it when the label is there */
  expect(): () => void {
    if (!this.freeTag) this.isChanging = true
    const tag = this.freeTag ?? this.tags.find(({ isStub, torn }) => isStub && !torn) ?? null
    if (tag) {
      tag.isExpected = true
      tag.tucked.jump(0)
    }
    this.build()
    return () => {
      if (!tag) return
      tag.isExpected = false
      this.printTags()
      this.build()
    }
  }

  /** The strip comes out of its slits. @param onFree it is in front of them now */
  takeOut(id: string, onFree: () => void) {
    const tag = this.tagOf(id)
    if (!tag) {
      onFree()
      return
    }
    tag.onFree = onFree
    this.motor.start(this.step)
  }

  /** The tear goes through the card and through its strip. */
  private tear(tag: RingTag, label: OldLabel) {
    const body = new Mesh(nothingYet(), this.materials.oldLabel)
    body.castShadow = body.receiveShadow = true
    this.swinging.add(body)
    tag.label = null
    tag.isStub = true
    tag.torn = { label, seconds: 0, body, from: tag.group.position.clone() }
    this.motor.start(this.step)
  }

  /** The reader hung no label up again, and nothing falls anymore. */
  get isEmpty(): boolean {
    return this.labels.length === 0 && !this.isBusy
  }

  private get isBusy(): boolean {
    return this.tags.some(({ torn, isExpected }) => torn !== null || isExpected)
  }

  /** The ring isn't in the room, or it is on its way out of it. */
  get isGone(): boolean {
    return this.there.target === 0 && this.there.isAtRest
  }

  /** The reader comes near, so the papers get the light of a paper in the hand. @param share from 0 at the usual place to 1 near the ring */
  light(share: number) {
    this.materials.oldLabel.near.value = share
  }

  /** New geometry for all papers, because the picture with the names is a new one, or a tag has another strip. */
  private printTags() {
    const blank = this.spare?.blankRect ?? NOWHERE
    const strip = labelPaper()
    const { oldLabel, spareLabel } = this.materials
    if (oldLabel.map !== spareLabel.map) Object.assign(oldLabel, { map: spareLabel.map, needsUpdate: true })
    const set = (mesh: Mesh, geometry: BufferGeometry) => {
      mesh.geometry.dispose()
      mesh.geometry = geometry
    }
    for (const tag of this.tags) {
      const { seed, torn, label } = tag
      if (tag.isStub) {
        // A tag that waits for its next label has only its stub. The strip on the stub belongs to the last label.
        const rest = buildStripRest(strip, torn ? this.rectOf(torn.label.name) : (tag.card.userData['rest'] as Rect | undefined) ?? NOWHERE, blank, seed)
        if (torn) tag.card.userData['rest'] = this.rectOf(torn.label.name)
        set(tag.card, joined([buildCard(TAG, blank, seed, 'stub'), rest]))
      } else set(tag.card, joined([buildCard(TAG, blank, seed), buildSlits(strip, blank, seed)]))
      if (torn) set(torn.body, buildTornBody(strip, this.rectOf(torn.label.name), blank, seed))
      if (label && !tag.isExpected) set(tag.strip, buildStrip(strip, this.rectOf(label.name), blank, seed + 20))
      tag.strip.visible = label !== null && !tag.isExpected && !tag.isStub
      if (tag.strip.visible) bendStrip(tag.strip.geometry, tag.tucked.value, strip)
    }
    set(this.question.card, buildCard(QUESTION, blank, QUESTION_SEED, 'whole', QUESTION_TONE))
    this.strung = ''
    // The joined papers are old.
    this.isApart = true
  }

  private rectOf(name: string): Rect {
    return this.spare?.rectOf(name) ?? NOWHERE
  }

  private build() {
    this.there.aim(!this.isChanging && (this.labels.length > 0 || this.isBusy) ? 1 : this.there.target)
    const { places, question } = this.plan
    for (const tag of this.tags) tag.height.aim(places[tag.index]?.y ?? 0)
    this.question.height.aim(question.y)
    // The ring that was there before the reader came doesn't come while the reader looks.
    if (this.isFirst && this.there.target === 1) {
      this.there.jump(1)
      this.settleTags()
    }
    if (this.spare) this.isFirst = false
    this.showLeaving()
    this.placeAll()
    this.motor.start(this.step)
  }

  private settleTags() {
    for (const { height, tucked } of this.tags) {
      height.jump(height.target)
      tucked.jump(1)
    }
    this.question.height.jump(this.question.height.target)
  }

  /** The ring is above the room. The next one has ten whole tags. */
  private renew() {
    this.isChanging = false
    this.emptySeconds = 0
    for (const tag of this.tags) {
      tag.isStub = false
      tag.sway.jump(0)
    }
    this.printTags()
    this.build()
    this.settleHeights()
  }

  private settleHeights() {
    for (const { height } of this.tags) height.jump(height.target)
    this.question.height.jump(this.question.height.target)
  }

  /** Something moves one tag alone. */
  private get mustPart(): boolean {
    return this.hand !== null || [this.x, this.y, this.z, this.question.height].some((spring) => !spring.isAtRest) || this.tags.some(({ height, sway, tucked, torn, label, isExpected, onFree }) => !height.isAtRest || !sway.isAtRest || torn !== null || onFree !== null || (label !== null && !isExpected && !(tucked.isAtRest && tucked.value === 1)))
  }

  private placeAll() {
    const { swinging, there, question } = this
    const isOnHook = there.isAtRest && there.value === 1
    const isHanging = isOnHook && this.swing.isAtRest
    swinging.visible = there.value > 0.004
    // The lowest tag is above the room at the start.
    const above = (this.top + COMES.above - this.plan.bottom) * (1 - MathUtils.smoothstep(there.value, 0, COMES.over))
    const front = (HAND_Z - this.hook.z) * (1 - MathUtils.smoothstep(there.value, COMES.over, COMES.drops))
    swinging.position.set(0, above + COMES.lift * (1 - MathUtils.smoothstep(there.value, COMES.drops, 1)), front)
    // The ring turns around the wire of the hook.
    swinging.rotation.z = this.swing.value * 0.4
    const loops = [...this.tags.map((tag) => this.placeTag(tag, tag.group, tag.height.value, tag.sway.value)), this.placeTag({ index: this.tags.length }, question.group, question.height.value, 0)]
    this.tie(loops)
    const isApart = this.mustPart
    // Without the picture of the names, no tag has a form yet.
    if (this.spare && isApart !== this.isApart) this.join(isApart)
    const isWhole = !this.isApart && isHanging
    this.hookMesh.visible = !isWhole
    this.allBrass.visible = isWhole
    this.ringMesh.visible = !isWhole
    this.allPapers.visible = !this.isApart
    this.twine.visible = this.isApart
    for (const { group, card, strip, eyelet, label, isExpected, isStub } of this.tags) {
      group.visible = true
      card.visible = this.isApart
      strip.visible = this.isApart && label !== null && !isExpected && !isStub
      eyelet.visible = !isWhole
    }
    question.card.visible = this.isApart
    question.eyelet.visible = !isWhole
    this.onPose()
  }

  /** @returns the loop of the tag */
  private placeTag({ index }: { index: number }, group: Group, height: number, sway: number): { on: number; to: TagPlace } {
    const { places, question } = this.plan
    const { x, z } = places[index] ?? question
    // A tag swings around the lowest place of the ring.
    const [sin, cos, long] = [Math.sin(sway), Math.cos(sway), height - RING_LOW]
    const to = { x: x * cos - long * sin, y: RING_LOW + x * sin + long * cos, z }
    group.position.set(to.x, to.y, to.z)
    group.rotation.z = sway * 0.8
    return { on: loopPlace(index, RING_TAGS + 1), to }
  }

  private tie(loops: readonly { on: number; to: TagPlace }[]) {
    const key = JSON.stringify(loops, (_, value: unknown) => (typeof value === 'number' ? Math.round(value * 50) : value))
    if (key === this.strung) return
    this.strung = key
    this.twine.geometry.dispose()
    this.twine.geometry = this.dye(buildLoops(loops))
  }

  /** The strings have the material of the papers, and their color is a part of the picture. */
  private dye(strings: BufferGeometry): BufferGeometry {
    const [left, low, width, height] = this.spare?.twineRect ?? NOWHERE
    const { count } = strings.getAttribute('position')
    const each = (values: readonly number[]) => new BufferAttribute(new Float32Array(Array.from({ length: count }, () => values).flat()), values.length)
    strings.setAttribute('pictureRect', each([left + width / 2, low + height / 2, 0, 0]))
    strings.setAttribute('spread', each([1, 1]))
    return strings
  }

  /** Makes one drawing of all papers with their strings, and one of all brass. */
  private join(isApart: boolean) {
    this.isApart = isApart
    if (isApart) return
    const move = (mesh: Mesh, group: Group) => mesh.geometry.clone().applyMatrix4(new Matrix4().makeTranslation(group.position))
    const papers = [...this.tags.flatMap(({ card, strip, group, label, isExpected, isStub }) => [move(card, group), ...(label && !isExpected && !isStub ? [move(strip, group)] : [])]), move(this.question.card, this.question.group), this.twine.geometry.clone()]
    const brass = [...this.tags, this.question].map(({ eyelet, group }) => move(eyelet, group))
    for (const [mesh, parts] of [[this.allPapers, papers], [this.allBrass, [this.hookMesh.geometry, this.ringMesh.geometry, ...brass]]] as const) {
      mesh.geometry.dispose()
      mesh.geometry = joinGeometries(parts)
    }
    for (const geometry of [...papers, ...brass]) geometry.dispose()
  }

  touch(strength = 1) {
    this.swing.push(strength * 0.9)
    this.motor.start(this.step, true)
  }

  /** One tag swings under the pointer. */
  touchTag(id: string) {
    this.tagOf(id)?.sway.push(0.35)
    this.motor.start(this.step, true)
  }

  /** The hand pulls the strip of the newest label. @param point on the plane of the bookcase front */
  drag(point: GrabPoint) {
    this.hand = point
    this.motor.start(this.step)
  }

  /** The label goes back to the ring. */
  release() {
    this.hand = null
    this.motor.start(this.step)
  }

  /** The place of a label on the ring, in front of its slits. */
  placeOf(id: string): Vector3 {
    return this.stripPlace(this.tagOf(id), 0)
  }

  /** The corners of the strip of a label in the room now, or of the free part of the question tag: left lower and right upper. */
  boxOf(id: string | null): { low: Vector3; high: Vector3; angle: number } | null {
    const tag = id === null ? null : this.tagOf(id)
    if (id !== null && !tag) return null
    const group = tag?.group ?? this.question.group
    const strip = labelPaper()
    const [bottom, height, half] = tag ? [STRIP_BOTTOM, strip.height, strip.width / 2] : [TAG.eye - QUESTION.height, QUESTION.words, QUESTION.width / 2]
    this.group.updateWorldMatrix(true, true)
    const inRoom = (x: number, y: number) => group.localToWorld(new Vector3(x, y, tag ? STRIP_FRONT : 0))
    return { low: inRoom(-half, bottom), high: inRoom(half, bottom + height), angle: group.rotation.z + this.swinging.rotation.z }
  }

  /** The corners of the parts that fall now, for the words behind them. */
  get fallen(): readonly (readonly Vector3[])[] {
    this.group.updateWorldMatrix(true, true)
    return this.tags.flatMap(({ torn, seed }) => (torn ? [tornOutline(seed).map(([x, y]) => torn.body.localToWorld(new Vector3(x, y, (y / 16) ** 2)))] : []))
  }

  /** A label starts its way to a shelf. @param place where it is now */
  leave(id: string, place: Vector3) {
    const label = this.labels.find((each) => each.id === id)
    if (!label) return
    const tag = this.tagOf(id)
    if (tag) Object.assign(tag, { label: null, onFree: null })
    this.leaving = { ...label, place }
    this.takenId = id
    this.printTags()
    this.build()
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
    leavingPaper.geometry.dispose()
    leavingPaper.geometry = createPaper(width, height, rect, { thickness: PAPER_MM.slip }).translate(0, height / 2, 0)
  }

  /** Gives the newest label to a shelf. @returns its place in the room */
  take(): Vector3 {
    const place = this.stripPlace(this.newest, 0).add(new Vector3(this.x.value, this.y.value, this.z.value))
    this.hand = null
    for (const spring of [this.x, this.y, this.z]) spring.jump(0)
    return place
  }

  private readonly step = (seconds: number): boolean => {
    const isPulled = this.stepHand(seconds)
    let isMoving = isPulled
    for (const tag of this.tags) isMoving = this.stepTag(tag, seconds) || isMoving
    const isEmptyNow = this.labels.length === 0 && !this.isBusy && this.there.target === 1 && !this.isChanging
    if (isEmptyNow) {
      this.emptySeconds += seconds
      isMoving = true
      if (this.emptySeconds > EMPTY_SECONDS) this.there.aim(0)
    } else this.emptySeconds = 0
    if (this.isChanging && this.there.target === 1 && this.swing.isAtRest) this.there.aim(0)
    for (const spring of [this.swing, this.there, this.question.height]) isMoving = spring.step(seconds) || isMoving
    if (this.there.target === 0 && this.there.isAtRest && this.there.value === 0 && this.tags.some(({ isStub }) => isStub)) this.renew()
    this.placeAll()
    this.onMove()
    return isMoving
  }

  private stepHand(seconds: number): boolean {
    const { hand, newest } = this
    if (!hand && [this.x, this.y, this.z].every(({ isAtRest, value }) => isAtRest && value === 0)) return false
    const place = this.stripPlace(newest, 0)
    const isFree = (newest?.tucked.value ?? 0) < 0.02
    this.x.aim(hand && isFree ? hand.x - place.x : 0)
    this.y.aim(hand && isFree ? hand.y - place.y : 0)
    const isAside = Math.hypot(this.x.value, this.y.value) > NEAR_MM
    this.z.aim((hand && isFree) || isAside ? HAND_Z - place.z : 0)
    const isInFront = this.z.value > FREE_Z - place.z
    return [this.z, ...(isInFront || !hand ? [this.x, this.y] : [])].map((spring) => spring.step(seconds)).includes(true) || hand !== null
  }

  private stepTag(tag: RingTag, seconds: number): boolean {
    const { tucked, height, sway, strip, torn } = tag
    let isMoving = [height.step(seconds), sway.step(seconds)].includes(true)
    if (tag.label && !tag.isExpected) {
      const isInHand = tag === this.newest && (this.hand !== null || [this.x, this.y, this.z].some(({ value }) => value !== 0))
      // The strip waits in front of its tag until the ring is on the hook and the tag is at its height.
      const isReady = this.there.isAtRest && this.there.value === 1 && height.isAtRest
      const goal = isInHand || tag.onFree ? 0 : isReady ? 1 : tucked.target
      tucked.aim(goal)
      const isBending = tucked.step(seconds)
      if (isBending) bendStrip(strip.geometry, MathUtils.clamp(tucked.value, 0, 1), labelPaper())
      isMoving = isBending || isMoving
      // A strip that came before the ring waits at its place in the room.
      const { x, y, z } = this.swinging.position
      strip.position.set(...(isInHand ? [this.x.value, this.y.value, this.z.value] as const : isReady || tucked.value > 0 ? [0, 0, 0] as const : [-x, height.target - height.value - y, -z] as const))
      if (tag.onFree && tucked.isAtRest && tucked.value === 0) {
        const { onFree } = tag
        tag.onFree = null
        onFree()
      }
    }
    if (!torn) return isMoving
    const wasHeld = torn.seconds < RIP_SECONDS
    if (wasHeld) torn.from.copy(tag.group.position)
    torn.seconds += seconds
    const { x, y, z, angle, tilt, bend } = tornPose(torn.seconds, tag.index % 2 === 0 ? 1 : -1)
    const { from } = torn
    torn.body.position.set(from.x + x, from.y + BODY_MIDDLE + y, from.z + z)
    torn.body.rotation.set(tilt, 0, angle, 'ZXY')
    torn.body.scale.z = bend
    // The stub springs up when the paper lets it go, and the other tags take the free place.
    if (wasHeld && torn.seconds >= RIP_SECONDS) {
      sway.push(1.6 * (tag.index % 2 === 0 ? 1 : -1))
      this.build()
    }
    if (from.y + y > -GONE_MM) return true
    this.swinging.remove(torn.body)
    torn.body.geometry.dispose()
    tag.torn = null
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

function joined(parts: readonly BufferGeometry[]): BufferGeometry {
  const whole = joinGeometries(parts).applyMatrix4(at(0, 0, 0))
  for (const part of parts) part.dispose()
  return whole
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
