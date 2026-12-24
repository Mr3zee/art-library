import { Box3, Group, InstancedMesh, Matrix4, Mesh, Scene, SphereGeometry, Vector3, type BufferGeometry } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine, RoomExtra } from '../Engine.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import { PatientCompiler } from '../materials/patience.ts'
import { roundedSheet } from '../objects/DeskCards.ts'
import { at } from '../objects/furniture.ts'
import type { Hotspot } from '../objects/RoomObject.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { Spring } from '../springs.ts'
import { BOLT, buildBolt, buildDoorBrass, buildDoorWood, buildHolder, buildRail, buildWheel, HANDLE, HANGERS, WHEEL, WHEEL_Y } from './doorParts.ts'
import { CARD, DOOR, NOTE, type DoorPlan } from './doorPlan.ts'
import type { PassageGoal, PassagePlace } from './passage.ts'

/** The place of the door on its way: 0 covers the window, 1 leaves only the edge, and 1.1 is out of the window. */
const EDGE = 1
const AWAY = 1.1
const STILL = 0.0004
/** The hand wants to go a little further than the stops at both ends, so the heavy door arrives there with a knock and doesn't creep. */
const OVER = 0.05
/** The card lies in the holder at this depth, in its own millimeters. */
const CARD_Z = 2.3
/** The note comes from the reader to the wood. */
const NOTE_Z = { rest: 1, way: 24 }
const PIN_RADIUS = 3.6
/** The rail is ahead of the door by at least this distance. */
const RAIL_AHEAD = 5
const TOUCH_PX = 44

export type DoorPaper = 'card' | 'note'

/** Where a paper of the door is on the window: its middle, the CSS pixels for one of its millimeters, and its angle. */
export interface DoorPaperPlace {
  x: number
  y: number
  scale: number
  angle: number
}

/**
 * The door between the own room and the room of a friend. It belongs to the place of the reader, as the front desk does: it is always at
 * the same distance from the camera, and in front of all other things.
 *
 * The door follows a hand that starts softly, so it is heavy. The rail comes first, and the wheels roll on it.
 */
export class SlidingDoor implements RoomExtra {
  readonly group = new Group()
  readonly kind = 'mover'
  private readonly engine: Engine
  private readonly leaf = new Group()
  private readonly rail = new Group()
  private readonly bolt = new Group()
  private readonly holder = new Group()
  private readonly card = new Group()
  private readonly note = new Group()
  private readonly wheels: InstancedMesh
  private readonly geometries: BufferGeometry[] = []
  private readonly hand = new Spring(AWAY, STILL, tokens['motion.door'])
  private readonly way = new Spring(AWAY, STILL, tokens['motion.door'])
  private readonly guide = new Spring(1, STILL, tokens['motion.door-fast'])
  private readonly shot = new Spring(0, 0.004, { ...tokens['motion.settle'], bounce: 0 })
  private readonly shake = new Spring(0, 0.004, { ...tokens['motion.swing'], duration: tokens['motion.shake'] / 1000 })
  private readonly pinned = new Spring(0, 0.002, { ...tokens['motion.paper'], bounce: 0 })
  private plan: DoorPlan | null = null
  private goal: PassageGoal = { kind: 'away' }
  private reported: PassagePlace = 'away'
  private wantsBolt = false
  /** The hand of the reader pulls the door by this part of its way. */
  private pulled: number | null = null
  private isReady = false
  private readonly listeners = new Map<DoorPaper, (place: DoorPaperPlace) => void>()
  private readonly matrix = new Matrix4()
  private onPlace: (place: PassagePlace) => void = () => undefined

  constructor(engine: Engine) {
    this.engine = engine
    const { door } = engine.materials
    const mesh = (geometry: BufferGeometry, material: (typeof door)[keyof typeof door], parent: Group) => {
      this.geometries.push(geometry)
      const made = new Mesh(geometry, material)
      made.castShadow = true
      made.renderOrder = DRAW_ORDER.door
      parent.add(made)
      return made
    }
    mesh(buildDoorWood(), door.wood, this.leaf)
    mesh(buildDoorBrass(), door.brass, this.leaf)
    mesh(buildBolt(), door.brass, this.bolt)
    mesh(buildRail(), door.brass, this.rail)
    mesh(buildHolder(), door.brass, this.holder)
    mesh(roundedSheet(CARD), door.paper, this.card)
    mesh(roundedSheet(NOTE), door.paper, this.note)
    const pin = new SolidBuilder()
    pin.add(new SphereGeometry(PIN_RADIUS, 24, 14), at(0, NOTE.height / 2 - 8, 1.6))
    mesh(pin.build(), door.brass, this.note)
    const wheel = buildWheel()
    this.geometries.push(wheel)
    this.wheels = new InstancedMesh(wheel, door.brass, HANGERS.length)
    this.wheels.castShadow = true
    this.wheels.frustumCulled = false
    this.wheels.renderOrder = DRAW_ORDER.door
    this.card.position.z = CARD_Z
    this.holder.add(this.card, this.note)
    this.leaf.add(this.wheels, this.bolt, this.holder)
    this.group.add(this.leaf, this.rail)
    this.group.visible = false
    this.note.visible = false
  }

  /** Compiles the shaders of the door while the room is still. A compile during the first motion would stop it. */
  async prepare() {
    const { renderer, rig } = this.engine
    const scene = this.group.parent?.parent
    if (!(scene instanceof Scene)) return
    this.group.visible = true
    this.place()
    const compiler = new PatientCompiler(renderer)
    this.group.traverse((object) => {
      if (object instanceof Mesh) compiler.add(object, rig.camera, { scene })
    })
    this.group.visible = this.isInView
    await compiler.finish(() => undefined)
    this.isReady = true
    this.start()
  }

  setPlan(plan: DoorPlan) {
    this.plan = plan
    this.place()
    this.engine.motor.redraw()
  }

  /** @param isInstant the door is new, and the visit has begun already */
  goTo(goal: PassageGoal, isFast: boolean, isInstant = false) {
    this.goal = goal
    this.pulled = null
    const token = tokens[isFast ? 'motion.door-fast' : 'motion.door']
    this.hand.configure(token)
    this.way.configure(token)
    if (isInstant) for (const each of [this.hand, this.way]) each.jump(this.target)
    this.start()
  }

  private get target(): number {
    const { goal } = this
    if (goal.kind === 'ajar') return goal.share * EDGE
    return { away: AWAY, shut: 0, open: EDGE }[goal.kind]
  }

  /** The bolt goes into the wall while nobody opens. */
  setBolt(isShot: boolean) {
    if (this.wantsBolt === isShot) return
    this.wantsBolt = isShot
    this.start()
  }

  /** Somebody knocks, and the door is still shut. */
  rattle() {
    playSound('refusal')
    this.shake.push(24)
    this.start()
  }

  setNote(isThere: boolean) {
    if (this.pinned.target === Number(isThere)) return
    if (isThere) this.note.visible = true
    playSound('paper')
    this.pinned.aim(Number(isThere))
    this.start()
  }

  /** The hand pulls the edge to the left. @param distance in millimeters of the room, at the front of the bookcase */
  pull(distance: number) {
    const { plan } = this
    if (!plan) return
    const pixels = distance * (window.innerHeight / this.engine.rig.view.height)
    this.pulled = Math.max(0, -pixels / plan.unit / (plan.edge - plan.shut))
    this.start()
  }

  /** The hand lets the edge go. Returns `true` when it pulled far enough. */
  release(): boolean {
    const isFar = (this.pulled ?? 0) > PULLED
    this.pulled = null
    this.start()
    return isFar
  }

  listen(paper: DoorPaper, listener: (place: DoorPaperPlace) => void): () => void {
    this.listeners.set(paper, listener)
    this.place()
    return () => {
      if (this.listeners.get(paper) === listener) this.listeners.delete(paper)
    }
  }

  listenToPlace(onPlace: (place: PassagePlace) => void) {
    this.onPlace = onPlace
  }

  private start() {
    if (this.isReady) this.engine.motor.start(this.step)
  }

  private get isInView(): boolean {
    return this.way.value < AWAY || this.hand.value < AWAY || this.guide.value < 1
  }

  private readonly step = (seconds: number): boolean => {
    const { hand, way, guide, shot, shake, pinned, goal } = this
    const isShut = goal.kind === 'shut'
    // The bolt and the note are away before the door moves.
    const isLocked = !isShut && way.value === 0 && (shot.value > 0 || pinned.value > 0)
    if (!isShut) this.wantsBolt = false
    const before = hand.isAtRest && way.isAtRest
    const target = Math.max(0, this.target - (this.pulled ?? 0))
    const stop = this.pulled !== null || way.value === target ? null : target === 0 ? 0 : goal.kind === 'open' ? EDGE : null
    if (!isLocked) hand.aim(stop === null ? target : target + Math.sign(target - way.value) * OVER)
    if (before && hand.value !== hand.target) playSound('door')
    // The rail comes when the door wants to cover the window. It leaves after the door.
    guide.aim(isShut || way.value < EDGE - STILL ? 0 : 1)
    const wasShut = way.isAtRest && way.value === 0
    let isMoving = hand.step(seconds)
    way.aim(hand.value)
    const side = Math.sign(way.value - (stop ?? 0))
    isMoving = way.step(seconds) || isMoving
    // The wheels are at the stop of the rail.
    if (stop !== null && Math.sign(way.value - stop) !== side) for (const each of [hand, way]) each.jump(stop)
    if (!hand.isAtRest) isMoving = true
    const isStill = hand.isAtRest && way.value === hand.value && way.velocity === 0
    if (isStill && way.value === 0 && !wasShut) playSound('thud', { weight: 0.9 })
    const isAtWall = isStill && way.value === 0
    const wasShot = shot.target
    shot.aim(Number(this.wantsBolt && isAtWall))
    if (shot.target !== wasShot) playSound('ratchet')
    for (const each of [guide, shot, shake, pinned]) isMoving = each.step(seconds) || isMoving
    if (pinned.value === 0 && pinned.target === 0) this.note.visible = false
    this.group.visible = this.isInView
    this.place()
    this.report(isStill)
    return isMoving || isLocked
  }

  private report(isStill: boolean) {
    const { kind } = this.goal
    const place: PassagePlace = !isStill || this.pulled !== null || this.way.value !== this.target ? 'between' : kind === 'ajar' ? 'open' : kind
    if (place === this.reported) return
    this.reported = place
    this.onPlace(place)
  }

  /** The left edge of the door from the middle of the window, in millimeters. */
  private leftAt({ shut, edge, away }: DoorPlan, way: number): number {
    return way <= EDGE ? shut + (edge - shut) * way : edge + ((away - edge) * (way - EDGE)) / (AWAY - EDGE)
  }

  place() {
    const { plan, group, leaf, rail, bolt, holder, note, way, guide } = this
    if (!plan) return
    const { x, y, distance } = this.engine.rig.view
    group.position.set(x, y, distance - plan.distance)
    const left = this.leftAt(plan, way.value)
    leaf.position.set(left, 0, 0)
    // At rest, the rail ends at the edge of the door.
    const hidden = left
    rail.position.set(Math.min(hidden, plan.shut - RAIL_AHEAD + (plan.away - plan.shut) * guide.value), 0, 0)
    bolt.position.set(BOLT.x - BOLT.travel * this.shot.value + this.shake.value, BOLT.y, BOLT.z)
    const size = plan.cardUnit / plan.unit
    holder.position.set(plan.holder.x, plan.holder.y, 0)
    holder.scale.setScalar(size)
    // The note comes from below the window, in front of the card, and the pin holds it.
    const pin = Math.min(1, this.pinned.value)
    const below = -(window.innerHeight / 2 / plan.unit + plan.holder.y) / size - NOTE.height
    note.position.set(plan.note.x, below + (plan.note.y - below) * pin, NOTE_Z.rest + NOTE_Z.way * (1 - pin))
    note.rotation.z = NOTE_TILT + 0.1 * (1 - pin)
    const turn = -left / (WHEEL.radius - WHEEL.groove)
    HANGERS.forEach((hanger, index) => {
      this.wheels.setMatrixAt(index, this.matrix.makeRotationZ(turn).setPosition(hanger, WHEEL_Y, WHEEL.z + WHEEL.depth / 2))
    })
    this.wheels.instanceMatrix.needsUpdate = true
    this.tell('card', this.card.position, 0)
    this.tell('note', note.position, note.rotation.z)
  }

  /** Moves the words of a paper with it. @param place its middle in the holder */
  private tell(paper: DoorPaper, { x, y, z }: Vector3, angle: number) {
    const { plan } = this
    const listener = this.listeners.get(paper)
    if (!plan || !listener) return
    const size = plan.cardUnit / plan.unit
    const near = plan.distance / (plan.distance - z * size)
    const { innerWidth, innerHeight } = window
    listener({
      x: innerWidth / 2 + (this.leaf.position.x + plan.holder.x + x * size) * plan.unit * near,
      y: innerHeight / 2 - (plan.holder.y + y * size) * plan.unit * near,
      scale: plan.cardUnit * near,
      angle: -angle,
    })
  }

  /** The handle at the edge of the door. */
  get handle(): Hotspot | null {
    const { plan, group, leaf } = this
    if (!plan || !group.visible) return null
    const wide = TOUCH_PX / plan.unit
    const left = group.position.x + leaf.position.x
    const bottom = group.position.y + HANDLE.bottom
    return { order: 21, box: new Box3(new Vector3(left - 2, bottom - 6, group.position.z), new Vector3(left + wide, bottom + HANDLE.height + 6, group.position.z + HANDLE.z)) }
  }

  /** The complete visible edge of the door. */
  get edge(): Hotspot | null {
    const { plan, group, leaf } = this
    if (!plan || !group.visible) return null
    const left = group.position.x + leaf.position.x
    const half = DOOR.height / 2
    return { order: 20, box: new Box3(new Vector3(left, group.position.y - half, group.position.z - 1), new Vector3(left + DOOR.widest, group.position.y + half, group.position.z)) }
  }

  /** The gap between the left side of the window and the door. */
  get gap(): Hotspot | null {
    const { plan, group, leaf } = this
    if (!plan || !group.visible) return null
    const { x, y, z } = group.position
    const half = DOOR.height / 2
    const margin = 6
    return { order: 19, box: new Box3(new Vector3(x + plan.shut + margin, y - half + margin, z - 2), new Vector3(Math.max(x + plan.shut + margin, x + leaf.position.x - margin), y + half - margin, z - 1)) }
  }

  /** For the tests: the part of the way, from 0 for a shut door to 1. */
  get progress(): number {
    return this.way.value
  }

  dispose() {
    this.engine.motor.stop(this.step)
    for (const geometry of this.geometries) geometry.dispose()
    this.wheels.dispose()
  }
}

/** The part of its way after which the door goes home. */
const PULLED = 0.08
const NOTE_TILT = 0.012
