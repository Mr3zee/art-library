import { Box3, Group, Mesh, PlaneGeometry, Vector3, type BufferAttribute, type BufferGeometry, type InterleavedBufferAttribute } from 'three'
import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { t } from '../../texts/texts.ts'
import { Spring, type Motor } from '../springs.ts'
import { AJAR, bodyOf, faceReader, flapOf, openingOf, PAPER_TINT, styleOf } from './envelopeForm.ts'
import { planRack } from './FriendsRack.ts'
import { joinGeometries } from './joinGeometries.ts'
import { LiveForm, type Patch } from './LiveForm.ts'
import { at } from './parts.ts'
import { ENVELOPE } from './plans.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { GRAIN_TILE, SolidBuilder, type SolidPart } from './SolidBuilder.ts'

/** The letters stand one behind the other. Each one is a little further to the right, so its edge is visible. */
const STEP = { x: 1.45, z: 1.75 }
const FIRST_X = 3.6
/** No two letters stand at the same distance. */
const UNEVEN = 0.55
/** The rack holds so many letters. One more waits on the lip of the chute, and the others are above the window. */
export const IN_RACK = 8
/** How far a letter rocks when it lands, in radians. */
const ASKEW = 0.055
/** Above this height, a letter is free of the others in the rack. */
const FREE_MM = ENVELOPE.height + 8
const FALL = { duration: tokens['motion.arrival'] / 1000, bounce: 0 }
/** A letter slides down on the ribs of its chute and gets faster until it lands. The ribs and the air hold it a little. In millimeters and seconds. */
const GRAVITY = 1700
const FASTEST = 1500
/** Paper is soft, so it hops up from the brass only a little. It rocks from one corner to the other one, and pushes the others. */
const LANDING = { rebound: 0.14, least: 45, push: 0.0014, rock: 0.011 }
/** The shadow of a letter on the brass behind it. The real one is hidden, because the letter almost touches the sheet. The lamp is at the upper right of the rack. */
const SHADOW = { around: 5, x: -2.4, y: -3.6, z: -1.2 }
const RISE = { duration: tokens['motion.fade'] / 1000, bounce: 0 }
const SHIFT = { duration: tokens['motion.shelf'].duration / 2, bounce: 0 }
/** The next letter falls when the one before it is so far down. */
const NEXT_FALL_MM = 260

/** The size of the fibers, in the texture coordinates before `SolidBuilder.add`. */
const FIBERS = { along: 16, across: 8 }
/** `SolidBuilder` gives the block of this seed its own brightness. The flaps need the same one. */
const SEED_TINT = 0.93 + hash(21, 1, 5) * 0.14

export interface WaitingLetter {
  id: string
  /** The same text gives the same envelope, see `formOf`. */
  form: string
  /** The kind of `LetterView`. */
  kind: string
  /** The reader didn't open it yet. */
  isNew: boolean
}

interface Entry {
  id: string
  form: string
  isNew: boolean
  mesh: Mesh
  /** The shadow on the chute. In the rack, a letter has the shadow that is painted on the one before it. */
  shadow: Mesh
  /** The place in the row, 0 at the front. */
  slot: Spring
  /** The height above the tray. */
  lift: Spring
  askew: Spring
  /** How far its flap is open. The letter before it presses the flap flat. */
  open: number
  /** `rising`: on its way to the hand. `taken`: a paper in front of the reader shows it. `leaving`: it goes up the chute. */
  state: 'in' | 'rising' | 'taken' | 'leaving'
}

/** The envelopes in the rack beside the address book. All of them are one mesh while they stand still. */
export class Letters implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  private readonly motor: Motor
  private readonly shade
  private readonly material
  private readonly plan
  private readonly pile: Mesh
  /** The letters in the rack and the one in the hand, the front one first. */
  private entries: Entry[] = []
  private leaving: Entry[] = []
  private wanted: readonly WaitingLetter[] = []
  private onOut: (() => void) | null = null
  /** The way of the open letter to the reader, from 0 to 1. The room gets darker with it. */
  nearness = 0
  onMove: () => void = () => undefined
  /** The engine sets these. */
  canLeave: () => boolean = () => true
  /** Nothing moves, and no paper is open. So letters can come and go. */
  isCalm: () => boolean = () => true

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.material = materials.bellPaper
    this.shade = materials.shade
    this.plan = planRack(room)
    this.pile = this.add(new SolidBuilder().build())
    const { letters, floor } = this.plan
    this.hotspot = { order: 1, box: new Box3(new Vector3(letters.left - 1, floor - 3, letters.back - 2), new Vector3(letters.right + 1, floor + ENVELOPE.height + 5, letters.front + 2)) }
  }

  private add(geometry: BufferGeometry): Mesh {
    const mesh = new Mesh(geometry, this.material)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.visible = false
    this.group.add(mesh)
    return mesh
  }

  /** For the tests. */
  get standing(): { id: string; slot: number; lift: number; isNew: boolean; state: Entry['state'] }[] {
    return [...this.entries, ...this.leaving].map(({ id, slot, lift, isNew, state }) => ({ id, slot: slot.value, lift: lift.value, isNew, state }))
  }

  /** @param letters all letters, the front one first, see `orderLetters` */
  setLetters(letters: readonly WaitingLetter[]) {
    if (letters.length === this.wanted.length && letters.every(({ id, isNew }, index) => id === this.wanted[index]?.id && isNew === this.wanted[index].isNew)) return
    this.wanted = letters
    this.settle()
  }

  /** Brings the rack to the last list. The engine calls it each time that the room comes to rest. */
  settle() {
    const { wanted, entries } = this
    const shown = wanted.slice(0, IN_RACK + 1)
    if (shown.length === entries.length && shown.every(({ id, isNew }, index) => entries[index]?.id === id && entries[index].isNew === isNew)) return
    if (!this.isCalm()) return
    const known = new Map(entries.map((entry) => [entry.id, entry]))
    const next = shown.map(({ id, form, isNew }, index) => {
      const entry = known.get(id) ?? this.create(id, form, index)
      known.delete(id)
      entry.isNew = isNew
      return entry
    })
    for (const entry of known.values()) {
      if (entry.state === 'taken') {
        remove(entry)
        continue
      }
      entry.state = 'leaving'
      this.leaving.push(entry)
    }
    this.entries = next
    this.start()
  }

  private create(id: string, form: string, index: number): Entry {
    const mesh = this.add(buildEnvelope(form))
    const { around } = SHADOW
    const shadow = new Mesh(new PlaneGeometry(ENVELOPE.width + 2 * around, ENVELOPE.height + 2 * around), this.shade)
    this.group.add(shadow)
    return { id, form, isNew: true, mesh, shadow, slot: new Spring(index, 0.004, SHIFT), lift: new Spring(this.plan.chute.top, 0.05, FALL), askew: new Spring(0, 0.004, tokens['motion.settle']), open: 0, state: 'in' }
  }

  private start() {
    this.pile.visible = false
    this.motor.start(this.step)
  }

  /** Nobody opened the letter yet. */
  isSealed(id: string): boolean {
    return this.entries.find((each) => each.id === id)?.isNew ?? true
  }

  /** The front letter comes up out of the rack. @param onOut a paper takes its place now, see `placeOf` */
  take(id: string, onOut: () => void) {
    const entry = this.entries.find((each) => each.id === id)
    if (!entry) {
      onOut()
      return
    }
    entry.state = 'rising'
    entry.lift.configure(RISE)
    this.onOut = onOut
    this.start()
  }

  /** @param nearness the way of the open letter to the reader, from 0 to 1 */
  bringNear(nearness: number) {
    this.nearness = nearness
  }

  /** The letter in the hand goes behind the others, and they come forward. The reader opened it, and the unopened ones are in front. @returns `false` when it isn't there */
  makeSpace(id: string): boolean {
    const entry = this.entries.find((each) => each.id === id)
    if (!entry) return false
    this.entries = [...this.entries.filter((each) => each !== entry), entry]
    const slot = this.entries.length - 1
    entry.slot.jump(slot)
    entry.lift.jump(Math.max(FREE_MM, this.plan.chute.lip))
    entry.lift.configure(FALL)
    entry.askew.jump(0)
    entry.isNew = false
    this.start()
    return true
  }

  /** The paper is at the place of `placeOf`, and the envelope of the rack takes over. */
  land(id: string) {
    const entry = this.entries.find((each) => each.id === id)
    if (!entry) return
    entry.state = 'in'
    this.start()
  }

  /** The middle of the envelope between the hand and the rack. */
  placeOf(id: string): Vector3 {
    const { letters, floor, rise } = this.plan
    const entry = this.entries.find((each) => each.id === id)
    const [slot, lift] = entry ? [entry.slot.value, entry.lift.value] : [0, rise]
    return new Vector3(letters.left + FIRST_X + slot * STEP.x + (entry ? shiftOf(entry.form) : 0) + ENVELOPE.width / 2, floor + lift + ENVELOPE.height / 2, this.depthOf(slot) + ENVELOPE.thickness)
  }

  private depthOf(slot: number) {
    return this.plan.letters.front - STEP.z * (slot + 1)
  }

  private readonly step = (seconds: number): boolean => {
    const { entries, leaving, plan } = this
    let isMoving = false
    /** A new letter came in front of it, and it has no place in the rack any more. */
    const mustClimb = ({ state, lift }: Entry, index: number) => state === 'in' && index >= IN_RACK && lift.value < plan.chute.lip && lift.velocity >= 0
    // A letter goes up between the others, so they wait until it is out.
    const isRowStill = leaving.some(({ lift }) => lift.value < FREE_MM) || entries.some((entry, index) => mustClimb(entry, index) && entry.lift.value < FREE_MM)
    /** The height of the letter before this one. */
    let before = 0
    entries.forEach((entry, index) => {
      const { slot, lift, askew, state } = entry
      if (state === 'taken') return
      if (!isRowStill) slot.aim(index)
      isMoving = slot.step(seconds) || isMoving
      const rest = index < IN_RACK ? 0 : plan.chute.lip
      if (state === 'rising') {
        askew.aim(0)
        if (this.canLeave()) lift.aim(plan.rise)
        isMoving = lift.step(seconds) || isMoving || lift.target !== plan.rise
      } else if (mustClimb(entry, index)) {
        askew.aim(0)
        lift.configure(FALL)
        lift.aim(rest)
        lift.step(seconds)
        isMoving = true
      } else {
        // The letters behind make space first.
        const [next] = entries.slice(index + 1, index + 2)
        const hasSpace = !next || next.slot.value - index > 0.9
        const canFall = Math.abs(slot.value - index) < 0.1 && hasSpace && before < NEXT_FALL_MM && leaving.length === 0 && !entries.some(mustClimb)
        if (canFall && (lift.value > rest || lift.velocity !== 0)) this.fall(entry, rest, seconds)
        isMoving ||= lift.value !== rest || lift.velocity !== 0
      }
      isMoving = askew.step(seconds) || isMoving
      before = lift.value
      this.place(entry)
    })
    for (const entry of leaving) {
      entry.askew.aim(0)
      entry.askew.step(seconds)
      entry.lift.configure(FALL)
      entry.lift.aim(plan.chute.top)
      entry.lift.step(seconds)
      this.place(entry)
    }
    this.leaving = leaving.filter((entry) => {
      if (!entry.lift.isAtRest) return true
      remove(entry)
      return false
    })
    isMoving ||= this.leaving.length > 0
    const out = entries.find(({ state, lift }) => state === 'rising' && lift.isAtRest && lift.value === plan.rise)
    if (out && this.onOut) {
      const { onOut } = this
      this.onOut = null
      out.state = 'taken'
      onOut()
    }
    this.show(isMoving)
    this.onMove()
    return isMoving
  }

  /** One frame of the fall. The letter lands with its speed, and the ones beside it feel it. */
  private fall({ lift, slot, askew }: Entry, rest: number, seconds: number) {
    // Behind the shutter, nobody sees a fall, and it would only make the reader wait.
    if (prefersReducedMotion() || this.motor.isHurried) {
      lift.jump(rest)
      return
    }
    const drag = Math.min(1, (lift.velocity / FASTEST) ** 2)
    const velocity = lift.velocity - GRAVITY * (lift.velocity < 0 ? 1 - drag : 1) * seconds
    // The way in this time, with the middle of the two speeds.
    const next = lift.value + (lift.velocity + velocity) * 0.5 * seconds
    if (next > rest) {
      lift.hold(next, velocity)
      return
    }
    for (const other of this.entries) if (other.state === 'in' && other.lift.value === 0 && other.slot !== slot) other.askew.push(velocity * LANDING.push)
    askew.push(-velocity * LANDING.rock * (slot.target % 2 === 0 ? 1 : -1))
    if (-velocity * LANDING.rebound < LANDING.least) lift.jump(rest)
    else lift.hold(rest + 0.01, -velocity * LANDING.rebound)
  }

  private place(entry: Entry) {
    const { form, mesh, shadow, slot, lift, askew, isNew } = entry
    // Only the front letter and one that is above the others have space for an open flap.
    const free = Math.max(1 - slot.value, (lift.value - FREE_MM / 2) / (FREE_MM / 2))
    const open = isNew ? 0 : Math.round(Math.min(1, Math.max(0, free)) * FLAP_STEPS) / FLAP_STEPS
    if (open !== entry.open) {
      entry.open = open
      mesh.geometry.dispose()
      mesh.geometry = buildEnvelope(form, open * AJAR)
    }
    const { letters, floor } = this.plan
    const turn = askew.value * ASKEW
    // It stands on its lower corner, which is the right one when it leans to the right.
    const up = Math.max(0, -Math.sin(turn)) * ENVELOPE.width
    mesh.position.set(letters.left + FIRST_X + slot.value * STEP.x + shiftOf(form), floor + lift.value + up, this.depthOf(slot.value))
    mesh.rotation.z = turn
    shadow.position.copy(mesh.position).add(SHADOW_PLACE)
  }

  /** While nothing moves, one mesh has all envelopes, so they cost one draw call and one more for their shadow. The one on the chute has a shadow of its own. */
  private show(isMoving: boolean) {
    const inRack = this.entries.filter(({ state }) => state !== 'taken')
    const isPile = !isMoving && inRack.length > 1
    for (const { mesh, shadow, state, lift } of [...this.entries, ...this.leaving]) {
      mesh.visible = !isPile && state !== 'taken'
      shadow.visible = state !== 'taken' && lift.value > this.plan.chute.lip - ENVELOPE.height
    }
    this.pile.visible = isPile
    if (!isPile) return
    this.pile.geometry.dispose()
    this.pile.geometry = mergeEnvelopes(inRack.map(({ mesh }) => mesh))
  }

  dispose() {
    this.motor.stop(this.step)
    for (const { mesh, shadow } of [...this.entries, ...this.leaving]) for (const each of [mesh, shadow]) each.geometry.dispose()
    this.pile.geometry.dispose()
  }
}

const SHADOW_PLACE = new Vector3(ENVELOPE.width / 2 + SHADOW.x, ENVELOPE.height / 2 + SHADOW.y, SHADOW.z)

/** A flap that is a little open changes its form in so many steps. */
const FLAP_STEPS = 24
/** How far a letter stands beside its place. */
const shiftOf = (form: string) => (styleOf(form).tint - 0.93) * (UNEVEN / 0.07)

function remove({ mesh, shadow }: Entry) {
  shadow.geometry.dispose()
  shadow.removeFromParent()
  mesh.geometry.dispose()
  mesh.removeFromParent()
}

/** The back of an envelope with its flaps. Its lower left back corner is the origin. */
function buildEnvelope(form: string, turn = 0): BufferGeometry {
  const { width, height, thickness } = ENVELOPE
  const style = styleOf(form)
  const state = { turn, stacked: 1 }
  const paper = new SolidBuilder()
  paper.block({ x: 0, y: 0, z: 0, width, height, depth: thickness, bevel: 0.4, grain: 'x', seed: 21, tint: PAPER_TINT.body * style.tint / SEED_TINT })
  const flap = flapOf(style, ENVELOPE, thickness, () => state)
  // The steps between the papers are low, and the brightness of the paper shows them. With normals of their own, one half of a seam is dark and the other isn't.
  if (turn === 0) addPapers(paper, [bodyOf(style, ENVELOPE, thickness, state), ...flap.slice(0, 1)], (normal) => { for (let point = 0; point < normal.count; point++) normal.setXYZ(point, 0, 0, 1) })
  else {
    addPapers(paper, [bodyOf(style, ENVELOPE, thickness, state), openingOf(style, ENVELOPE, thickness)], (normal) => { for (let point = 0; point < normal.count; point++) normal.setXYZ(point, 0, 0, 1) })
    // A flap that stands open is a piece of its own, because the space below it is free.
    addPapers(paper, flap, (normal) => { faceReader(normal, 0, normal.count, 0.5) })
  }
  return paper.build()
}

function addPapers(paper: SolidBuilder, patches: Patch[], light: (normal: BufferAttribute | InterleavedBufferAttribute) => void) {
  const flaps = new LiveForm(patches).geometry
  // The rows of a flap follow its edge, so a pattern along them would smear. The fibers of the paper lie flat over the whole envelope.
  const [uv, position] = [flaps.getAttribute('uv'), flaps.getAttribute('position')]
  for (let point = 0; point < uv.count; point++) uv.setXY(point, (position.getX(point) / GRAIN_TILE.length) * FIBERS.along, (position.getY(point) / GRAIN_TILE.width) * FIBERS.across)
  const tint = flaps.getAttribute('tint')
  light(flaps.getAttribute('normal'))
  let index = 0
  paper.add(flaps, at(0, 0, 0), () => tint.getX(index++), 22)
  flaps.dispose()
}

function mergeEnvelopes(meshes: readonly Mesh[]): BufferGeometry {
  const copies = meshes.map((mesh) => {
    mesh.updateMatrix()
    return mesh.geometry.clone().applyMatrix4(mesh.matrix)
  })
  const merged = joinGeometries(copies)
  let first = 0
  merged.userData['parts'] = copies.flatMap((copy) => {
    const parts = (copy.userData['parts'] as SolidPart[]).map(({ start, end }) => ({ start: start + first, end: end + first }))
    first += copy.getAttribute('position').count
    return parts
  })
  for (const copy of copies) copy.dispose()
  return merged
}

export const letters = defineObject({
  isMover: true,
  create: (parts) => new Letters(parts),
  update: (body, { letters }) => {
    body.setLetters(letters.waiting)
  },
  describe: (body, { letters }) =>
    letters.waiting.length === 0
      ? []
      : [
          {
            role: 'button',
            name: 'letters',
            label: t('friends.letters.spoken'),
            isExpanded: letters.isOpen,
            hotspot: () => body?.hotspot ?? null,
            use: letters.open,
          },
        ],
})
